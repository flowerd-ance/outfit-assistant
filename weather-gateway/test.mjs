import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import {
  buildQWeatherJwt, clearMemoryCache, handleWeatherRequest, normalizeQWeather
} from "./core.mjs";

const require = createRequire(import.meta.url);
const E = require("../engine.js");
const pair = crypto.generateKeyPairSync("ed25519");
const privatePem = pair.privateKey.export({ type: "pkcs8", format: "pem" });
const QWEATHER_ENV = {
  QWEATHER_API_HOST: "demo.qweatherapi.com",
  QWEATHER_KEY_ID: "KEY123",
  QWEATHER_DEVELOPER_ID: "Q12345ABCD",
  QWEATHER_PROJECT_ID: "PROJECT123",
  QWEATHER_PRIVATE_KEY: privatePem,
  CACHE_DISABLED: "1"
};
const NOW = Date.parse("2026-12-26T00:10:00Z");
const WINDOW = "date=2026-12-26&depart=08:30&return=10:00";

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log("PASS  " + name); }
  catch (e) { fail++; console.log("FAIL  " + name + "\n      " + e.message); }
}

function qweatherPayload(startLocalHour, count) {
  const firstUtcMs = Date.parse("2026-12-26T00:00:00Z") + (startLocalHour - 8) * 3600000;
  const texts = ["晴", "多云", "小雨", "中雨", "阴"];
  return {
    metadata: { tag: "test" },
    hours: Array.from({ length: count || 5 }, (_, i) => ({
      forecastTime: new Date(firstUtcMs + i * 3600000).toISOString().replace(".000Z", "Z"),
      condition: { text: texts[i % texts.length], code: "test" },
      temperature: { value: 8 + i * 0.5, unit: "°C" },
      feelsLike: { value: 5 + i * 0.5, unit: "°C" },
      wind: { speed: { value: 18 + i, unit: "km/h" } },
      precipitation: {
        amount: { value: 0.1, unit: "mm" },
        probability: 0.31,
        type: "rain"
      }
    }))
  };
}

function openMeteoPayload() {
  const time = [];
  const temperature = [];
  for (let i = 0; i < 96; i++) {
    time.push(new Date(Date.parse("2026-12-26T00:00:00+08:00") + i * 3600000).toISOString().slice(0, 16));
    temperature.push(7 + (i % 6));
  }
  return {
    hourly: {
      time,
      temperature_2m: temperature,
      apparent_temperature: temperature.map((t) => t - 2),
      wind_speed_10m: time.map(() => 16),
      precipitation_probability: time.map(() => 10),
      precipitation: time.map(() => 0),
      weather_code: time.map(() => 0)
    }
  };
}

function request(query) {
  return new Request("https://gateway.test/weather?lat=30.2741&lon=120.1551&" + (query == null ? WINDOW : query), {
    headers: { Origin: "https://example.github.io" }
  });
}

await t("和风 JWT：字段、时间与 Ed25519 签名符合官方规范", async () => {
  const token = await buildQWeatherJwt(QWEATHER_ENV, NOW / 1000);
  const parts = token.split(".");
  assert.equal(parts.length, 3);
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  assert.deepEqual(header, { alg: "EdDSA", kid: "KEY123" });
  assert.deepEqual(payload, { iss: "Q12345ABCD", sub: "PROJECT123", iat: NOW / 1000 - 30, exp: NOW / 1000 + 870 });
  const ok = crypto.verify(null, Buffer.from(parts[0] + "." + parts[1]), pair.publicKey, Buffer.from(parts[2], "base64url"));
  assert.equal(ok, true);
});

await t("和风数据归一化：UTC→上海时间、温度/体感/风速、降水概率、天气码、逐小时顺序", () => {
  const out = normalizeQWeather(qweatherPayload(8, 5));
  assert.equal(out.source, "qweather");
  assert.equal(out.hourly.time[0], "2026-12-26T08:00");
  assert.deepEqual(out.hourly.temperature_2m.slice(0, 3), [8, 8.5, 9]);
  assert.deepEqual(out.hourly.apparent_temperature.slice(0, 3), [5, 5.5, 6]);
  assert.deepEqual(out.hourly.wind_speed_10m.slice(0, 3), [18, 19, 20]);
  assert.deepEqual(out.hourly.precipitation_probability.slice(0, 3), [31, 31, 31]);
  assert.deepEqual(out.hourly.weather_code.slice(0, 4), [0, 2, 61, 63]);
});

await t("主通道：和风覆盖时间窗时直接返回，并带来源归因", async () => {
  clearMemoryCache();
  let calls = 0;
  const fetchMock = async (url) => {
    calls++;
    assert.match(url, /demo\.qweatherapi\.com\/weather\/v1\/hourly\/30\.27\/120\.16/);
    return new Response(JSON.stringify(qweatherPayload(8, 5)), { status: 200 });
  };
  const res = await handleWeatherRequest(request(), QWEATHER_ENV, { fetch: fetchMock, now: () => NOW });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.source, "qweather");
  assert.equal(body.sourceLabel, "和风天气");
  assert.match(body.attribution, /qweather/);
  assert.equal(calls, 1);
  const stats = E.computeWindowStats(body.hourly, "2026-12-26T08:30", "2026-12-26T10:00");
  assert.equal(stats.tDeparture, 8);
  assert.equal(stats.tReturn, 9);
  assert.equal(stats.rain, true);
});

await t("时间窗不完整：和风为主体，Open-Meteo 只补齐缺少的过去小时", async () => {
  clearMemoryCache();
  const urls = [];
  const fetchMock = async (url) => {
    urls.push(url);
    if (url.includes("qweatherapi.com")) return new Response(JSON.stringify(qweatherPayload(10, 4)), { status: 200 });
    return new Response(JSON.stringify(openMeteoPayload()), { status: 200 });
  };
  const res = await handleWeatherRequest(request(), QWEATHER_ENV, { fetch: fetchMock, now: () => NOW });
  const body = await res.json();
  assert.equal(body.source, "qweather");
  assert.equal(body.sourceLabel, "和风天气（Open-Meteo 补齐）");
  assert.deepEqual(body.contributors, ["qweather", "open-meteo"]);
  assert.equal(body.attempts[0].detail, "requested_window_not_covered");
  assert.equal(body.attempts[1].detail, "filled_missing_hours");
  assert.match(urls[1], /api\.open-meteo\.com/);
  assert.equal(body.hourly.time.includes("2026-12-26T08:00"), true);
  assert.equal(E.computeWindowStats(body.hourly, "2026-12-26T08:30", "2026-12-26T10:00").tMin, 8);
});

await t("故障回退：和风 503 后由 Open-Meteo 成功返回", async () => {
  clearMemoryCache();
  const fetchMock = async (url) => {
    if (url.includes("qweatherapi.com")) return new Response("upstream error", { status: 503 });
    return new Response(JSON.stringify(openMeteoPayload()), { status: 200 });
  };
  const res = await handleWeatherRequest(request(), QWEATHER_ENV, { fetch: fetchMock, now: () => NOW });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.source, "open-meteo");
  assert.equal(body.attempts[0].ok, false);
  assert.equal(body.attempts[1].ok, true);
});

await t("未配置和风：跳过主通道，直接使用 Open-Meteo", async () => {
  clearMemoryCache();
  let calls = 0;
  const fetchMock = async () => { calls++; return new Response(JSON.stringify(openMeteoPayload()), { status: 200 }); };
  const res = await handleWeatherRequest(request(), { CACHE_DISABLED: "1" }, { fetch: fetchMock, now: () => NOW });
  const body = await res.json();
  assert.equal(body.source, "open-meteo");
  assert.equal(body.attempts[0].detail, "not_configured");
  assert.equal(calls, 1);
});

await t("服务器缓存：新鲜期命中缓存，过期且全失败时返回上次成功数据", async () => {
  clearMemoryCache();
  let now = NOW;
  let online = true;
  let calls = 0;
  const env = { CACHE_DISABLED: "0" };
  const fetchMock = async () => {
    calls++;
    if (!online) throw new Error("offline");
    return new Response(JSON.stringify(openMeteoPayload()), { status: 200 });
  };
  const first = await (await handleWeatherRequest(request(), env, { fetch: fetchMock, now: () => now })).json();
  now += 2 * 60 * 1000;
  const fresh = await (await handleWeatherRequest(request(), env, { fetch: fetchMock, now: () => now })).json();
  assert.equal(fresh.gatewayCached, true);
  assert.equal(fresh.cached, false);
  assert.equal(calls, 1);
  now += 11 * 60 * 1000;
  online = false;
  const stale = await (await handleWeatherRequest(request(), env, { fetch: fetchMock, now: () => now })).json();
  assert.equal(stale.cached, true);
  assert.equal(stale.stale, true);
  assert.equal(stale.fetchedAtMs, first.fetchedAtMs);
});

await t("跨域与请求校验：允许来源、预检、拒绝未授权网页和非法坐标", async () => {
  clearMemoryCache();
  const env = Object.assign({}, QWEATHER_ENV, { ALLOWED_ORIGINS: "https://example.github.io" });
  const allowed = request();
  assert.equal(allowed.headers.get("Origin"), "https://example.github.io");
  const badReq = new Request("https://gateway.test/weather?lat=30&lon=120", { headers: { Origin: "https://evil.example" } });
  const bad = await handleWeatherRequest(badReq, env, { fetch: async () => { throw new Error("must not fetch"); }, now: () => NOW });
  assert.equal(bad.status, 403);
  const preflight = await handleWeatherRequest(new Request("https://gateway.test/weather", { method: "OPTIONS", headers: { Origin: "https://example.github.io" } }), env);
  assert.equal(preflight.status, 204);
  const invalid = await handleWeatherRequest(new Request("https://gateway.test/weather?lat=999&lon=120"), env);
  assert.equal(invalid.status, 400);
});

console.log("\n网关合计：" + pass + " 通过, " + fail + " 失败");
process.exit(fail ? 1 : 0);
