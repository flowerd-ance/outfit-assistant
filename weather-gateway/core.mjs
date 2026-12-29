const HOUR_MS = 60 * 60 * 1000;
const FRESH_TTL_SEC = 10 * 60;
const LAST_GOOD_TTL_SEC = 7 * 24 * 60 * 60;
const PROVIDER_TIMEOUT_MS = 4000;
const QWEATHER_ATTRIBUTION = "https://developer.qweather.com/attribution.html";
const OPEN_METEO_ATTRIBUTION = "https://open-meteo.com/";

const memoryCache = new Map();

export function clearMemoryCache() {
  memoryCache.clear();
}

function jsonResponse(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }, cors || {})
  });
}

function resolveCors(request, env) {
  const origin = request.headers.get("Origin");
  const configured = String(env.ALLOWED_ORIGINS || "*").split(",")
    .map(function (x) { return x.trim().replace(/\/$/, ""); })
    .filter(Boolean);
  const allowAll = configured.indexOf("*") >= 0;
  if (origin && !allowAll && configured.indexOf(origin.replace(/\/$/, "")) < 0) return null;
  return {
    "Access-Control-Allow-Origin": allowAll ? "*" : (origin || configured[0] || "*"),
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function number(value, fallback) {
  var n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round1(value) { return Math.round(value * 10) / 10; }

function base64url(input) {
  var bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  var binary = "";
  for (var i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToBytes(value) {
  var text = String(value || "").replace(/\\n/g, "\n").replace(/\r/g, "").trim();
  var body = text.replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  if (!body) throw new Error("QWeather private key is empty");
  var raw = atob(body);
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function buildQWeatherJwt(env, nowSeconds) {
  var iat = Math.floor(number(nowSeconds, Date.now() / 1000)) - 30;
  var ttl = Math.max(60, Math.min(86400, number(env.QWEATHER_TOKEN_TTL_SECONDS, 900)));
  var header = { alg: "EdDSA", kid: env.QWEATHER_KEY_ID };
  var payload = {
    iss: env.QWEATHER_DEVELOPER_ID,
    sub: env.QWEATHER_PROJECT_ID,
    iat: iat,
    exp: ttl + iat
  };
  var signingInput = base64url(JSON.stringify(header)) + "." + base64url(JSON.stringify(payload));
  var key = await crypto.subtle.importKey(
    "pkcs8", pemToBytes(env.QWEATHER_PRIVATE_KEY), { name: "Ed25519" }, false, ["sign"]
  );
  var signature = await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(signingInput));
  return signingInput + "." + base64url(signature);
}

export function weatherCodeFromText(text) {
  var s = String(text || "").toLowerCase();
  if (/暴雨|大雨|heavy rain|violent rain|rainstorm|thunderstorm|雷/.test(s)) return 95;
  if (/雨夹雪|冻雨|sleet|freezing rain/.test(s)) return 67;
  if (/中雨|moderate rain/.test(s)) return 63;
  if (/雨|阵雨|rain|shower|drizzle/.test(s)) return 61;
  if (/雪|snow/.test(s)) return 71;
  if (/雾|霾|fog|mist|haze/.test(s)) return 45;
  if (/阴|overcast/.test(s)) return 3;
  if (/多云|cloudy/.test(s)) return 2;
  if (/少云|晴间多云|partly/.test(s)) return 1;
  return 0;
}

function shanghaiHour(iso) {
  var s = String(iso || "");
  if (!/[zZ]|[+-]\d\d:\d\d$/.test(s)) s += "Z";
  var ms = Date.parse(s);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + 8 * HOUR_MS).toISOString().slice(0, 16);
}

export function normalizeQWeather(payload) {
  var hours = payload && Array.isArray(payload.hours) ? payload.hours : [];
  var rows = hours.map(function (h) {
    var time = shanghaiHour(h.forecastTime);
    var temp = number(h.temperature && h.temperature.value, NaN);
    if (!time || !Number.isFinite(temp)) return null;
    var precip = h.precipitation || {};
    var amount = number(precip.amount && precip.amount.value, 0);
    var probability = number(precip.probability, 0);
    if (probability >= 0 && probability <= 1) probability *= 100;
    var feelsRaw = h.feelsLike && typeof h.feelsLike === "object" ? h.feelsLike.value :
      (h.apparentTemperature && typeof h.apparentTemperature === "object" ? h.apparentTemperature.value : h.feelsLike);
    var feels = number(feelsRaw, NaN);
    var windObj = h.wind && h.wind.speed ? h.wind.speed : null;
    var windRaw = windObj && typeof windObj === "object" ? windObj.value : (h.windSpeed != null ? h.windSpeed : windObj);
    var wind = number(windRaw, NaN);
    if (Number.isFinite(wind) && windObj && windObj.unit && /m\/s/i.test(String(windObj.unit))) {
      wind = wind * 3.6;
    }
    return {
      time: time,
      temperature: round1(temp),
      apparent: Number.isFinite(feels) ? round1(feels) : null,
      windSpeed: Number.isFinite(wind) ? Math.max(0, round1(wind)) : null,
      probability: Math.max(0, Math.min(100, round1(probability))),
      precipitation: Math.max(0, round1(amount)),
      code: weatherCodeFromText(h.condition && h.condition.text)
    };
  }).filter(Boolean).sort(function (a, b) { return a.time.localeCompare(b.time); });
  var seen = {};
  rows = rows.filter(function (row) {
    if (seen[row.time]) return false;
    seen[row.time] = true;
    return true;
  });
  if (!rows.length) throw new Error("QWeather returned no usable hours");
  return {
    hourly: {
      time: rows.map(function (x) { return x.time; }),
      temperature_2m: rows.map(function (x) { return x.temperature; }),
      apparent_temperature: rows.map(function (x) { return x.apparent; }),
      wind_speed_10m: rows.map(function (x) { return x.windSpeed; }),
      precipitation_probability: rows.map(function (x) { return x.probability; }),
      precipitation: rows.map(function (x) { return x.precipitation; }),
      weather_code: rows.map(function (x) { return x.code; })
    },
    source: "qweather",
    sourceLabel: "和风天气",
    attribution: QWEATHER_ATTRIBUTION,
    sourceTimezone: "Asia/Shanghai"
  };
}

export function mergeMissingHours(primary, fill) {
  var rows = {};
  function add(source, overwrite) {
    var h = source.hourly;
    for (var i = 0; i < h.time.length; i++) {
      var t = h.time[i];
      var appVal = h.apparent_temperature && typeof h.apparent_temperature[i] === "number" ? h.apparent_temperature[i] : null;
      var windVal = h.wind_speed_10m && typeof h.wind_speed_10m[i] === "number" ? h.wind_speed_10m[i] : null;
      if (!overwrite && rows[t]) {
        if (rows[t].apparent_temperature == null && appVal != null) rows[t].apparent_temperature = appVal;
        if (rows[t].wind_speed_10m == null && windVal != null) rows[t].wind_speed_10m = windVal;
        continue;
      }
      rows[t] = {
        time: t,
        temperature_2m: h.temperature_2m[i],
        apparent_temperature: appVal,
        wind_speed_10m: windVal,
        precipitation_probability: h.precipitation_probability ? h.precipitation_probability[i] : 0,
        precipitation: h.precipitation ? h.precipitation[i] : 0,
        weather_code: h.weather_code ? h.weather_code[i] : 0
      };
    }
  }
  add(primary, true);
  add(fill, false);
  var list = Object.keys(rows).sort().map(function (time) { return rows[time]; });
  return {
    hourly: {
      time: list.map(function (x) { return x.time; }),
      temperature_2m: list.map(function (x) { return x.temperature_2m; }),
      apparent_temperature: list.map(function (x) { return x.apparent_temperature; }),
      wind_speed_10m: list.map(function (x) { return x.wind_speed_10m; }),
      precipitation_probability: list.map(function (x) { return x.precipitation_probability; }),
      precipitation: list.map(function (x) { return x.precipitation; }),
      weather_code: list.map(function (x) { return x.weather_code; })
    },
    source: "qweather",
    sourceLabel: "和风天气（Open-Meteo 补齐）",
    attribution: primary.attribution,
    secondaryAttribution: fill.attribution,
    contributors: ["qweather", "open-meteo"],
    sourceTimezone: "Asia/Shanghai"
  };
}

function parseWindow(params) {
  var date = String(params.get("date") || "");
  var depart = String(params.get("depart") || "");
  var ret = String(params.get("return") || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(depart) || !/^\d{2}:\d{2}$/.test(ret)) return null;
  var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  var tm = /^(\d{2}):(\d{2})$/.exec(depart);
  var rm = /^(\d{2}):(\d{2})$/.exec(ret);
  if (+tm[1] > 23 || +tm[2] > 59 || +rm[1] > 23 || +rm[2] > 59) return null;
  var start = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]) - 8 * HOUR_MS;
  var end = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +rm[1], +rm[2]) - 8 * HOUR_MS;
  if (end <= start) end += 24 * HOUR_MS;
  return { start: start, end: end };
}

function coversWindow(result, window) {
  if (!window) return true;
  var have = {};
  result.hourly.time.forEach(function (t) { have[t] = true; });
  var start = Math.floor(window.start / HOUR_MS) * HOUR_MS;
  var end = Math.floor(window.end / HOUR_MS) * HOUR_MS;
  for (var t = start; t <= end; t += HOUR_MS) {
    var key = new Date(t + 8 * HOUR_MS).toISOString().slice(0, 16);
    if (!have[key]) return false;
  }
  return true;
}

function qweatherConfigured(env) {
  return !!(env.QWEATHER_API_HOST && env.QWEATHER_KEY_ID && env.QWEATHER_DEVELOPER_ID &&
    env.QWEATHER_PROJECT_ID && env.QWEATHER_PRIVATE_KEY);
}

async function fetchWithTimeout(fetchFn, url, options, timeoutMs) {
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || PROVIDER_TIMEOUT_MS);
  try {
    return await fetchFn(url, Object.assign({}, options || {}, { signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchQWeather(env, latKey, lonKey, fetchFn, nowMs) {
  var host = String(env.QWEATHER_API_HOST).replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  var token = await buildQWeatherJwt(env, nowMs / 1000);
  var url = "https://" + host + "/weather/v1/hourly/" + latKey + "/" + lonKey +
    "?hours=120&lang=zh";
  var res = await fetchWithTimeout(fetchFn, url, {
    headers: { "Authorization": "Bearer " + token, "Accept": "application/json" }
  }, number(env.PROVIDER_TIMEOUT_MS, PROVIDER_TIMEOUT_MS));
  if (!res.ok) throw new Error("QWeather HTTP " + res.status);
  return normalizeQWeather(await res.json());
}

function openMeteoUrl(env, lat, lon) {
  var base = String(env.OPEN_METEO_BASE_URL || "https://api.open-meteo.com/v1/forecast").replace(/\/$/, "");
  return base + "?latitude=" + encodeURIComponent(lat) + "&longitude=" + encodeURIComponent(lon) +
    "&hourly=temperature_2m,apparent_temperature,wind_speed_10m,precipitation_probability,precipitation,weather_code&timezone=Asia%2FShanghai&forecast_days=4";
}

async function fetchOpenMeteo(env, lat, lon, fetchFn) {
  var res = await fetchWithTimeout(fetchFn, openMeteoUrl(env, lat, lon), {
    headers: { "Accept": "application/json" }
  }, number(env.PROVIDER_TIMEOUT_MS, PROVIDER_TIMEOUT_MS));
  if (!res.ok) throw new Error("Open-Meteo HTTP " + res.status);
  var json = await res.json();
  if (!json || !json.hourly || !Array.isArray(json.hourly.time) || !json.hourly.time.length) {
    throw new Error("Open-Meteo returned invalid data");
  }
  return {
    hourly: json.hourly,
    source: "open-meteo",
    sourceLabel: "Open-Meteo",
    attribution: OPEN_METEO_ATTRIBUTION,
    sourceTimezone: "Asia/Shanghai"
  };
}

function cacheApi(env) {
  if (env.CACHE_DISABLED === "1" || env.CACHE_DISABLED === "true") return null;
  if (globalThis.caches && globalThis.caches.default) return globalThis.caches.default;
  return { memory: true };
}

async function cacheRead(env, keyUrl, nowMs) {
  var cache = cacheApi(env);
  if (!cache) return null;
  try {
    if (cache.memory) {
      var item = memoryCache.get(keyUrl);
      if (!item || item.expiresAt <= nowMs) return null;
      return item.value;
    }
    var res = await cache.match(new Request(keyUrl));
    return res ? await res.json() : null;
  } catch (err) {
    return null;
  }
}

async function cacheWrite(env, keyUrl, value, ttlSeconds, nowMs) {
  var cache = cacheApi(env);
  if (!cache) return;
  try {
    if (cache.memory) {
      if (memoryCache.size >= 100 && !memoryCache.has(keyUrl)) {
        memoryCache.delete(memoryCache.keys().next().value);
      }
      memoryCache.set(keyUrl, { value: value, expiresAt: nowMs + ttlSeconds * 1000 });
      return;
    }
    await cache.put(new Request(keyUrl), new Response(JSON.stringify(value), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=" + ttlSeconds }
    }));
  } catch (err) {
    // Cache failure must never prevent a live weather response.
  }
}

function safeAttempt(name, startedAt, ok, detail, nowMs) {
  return { name: name, ok: !!ok, ms: Math.max(0, Math.round(nowMs - startedAt)), detail: detail || "" };
}

export async function handleWeatherRequest(request, env, deps) {
  env = env || {};
  deps = deps || {};
  var fetchFn = deps.fetch || globalThis.fetch;
  var nowFn = deps.now || Date.now;
  var nowMs = nowFn();
  var cors = resolveCors(request, env);
  if (!cors) return jsonResponse({ error: "origin_not_allowed" }, 403, { "Vary": "Origin" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET") return jsonResponse({ error: "method_not_allowed" }, 405, cors);

  var url = new URL(request.url);
  var lat = number(url.searchParams.get("lat"), NaN);
  var lon = number(url.searchParams.get("lon"), NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return jsonResponse({ error: "invalid_coordinates" }, 400, cors);
  }
  var latKey = lat.toFixed(2), lonKey = lon.toFixed(2);
  var window = parseWindow(url.searchParams);
  var windowKey = window ? ":" + Math.floor(window.start / HOUR_MS) + ":" + Math.floor(window.end / HOUR_MS) : "";
  var cacheBase = new URL("/__outfit_weather_cache/v1/" + latKey + "/" + lonKey + windowKey, url.origin).href;
  var freshKey = cacheBase + "/fresh";
  var lastKey = cacheBase + "/last-good";
  var fresh = await cacheRead(env, freshKey, nowMs);
  if (fresh) return jsonResponse(Object.assign({}, fresh, { cached: false, gatewayCached: true }), 200, cors);

  var attempts = [];
  var result = null;
  var incompleteQWeather = null;
  if (qweatherConfigured(env)) {
    var qStarted = nowMs;
    try {
      var qResult = await fetchQWeather(env, latKey, lonKey, fetchFn, nowMs);
      if (coversWindow(qResult, window)) {
        result = qResult;
        attempts.push(safeAttempt("qweather", qStarted, true, "", nowFn()));
      } else {
        incompleteQWeather = qResult;
        attempts.push(safeAttempt("qweather", qStarted, false, "requested_window_not_covered", nowFn()));
      }
    } catch (err) {
      var reason = err && err.name === "AbortError" ? "timeout" : (err && err.message ? err.message : "error");
      attempts.push(safeAttempt("qweather", qStarted, false, reason, nowFn()));
    }
  } else {
    attempts.push({ name: "qweather", ok: false, ms: 0, detail: "not_configured" });
  }

  if (!result) {
    var oStarted = nowFn();
    try {
      var openMeteo = await fetchOpenMeteo(env, lat, lon, fetchFn);
      if (incompleteQWeather) {
        result = mergeMissingHours(incompleteQWeather, openMeteo);
        attempts.push(safeAttempt("open-meteo", oStarted, true, "filled_missing_hours", nowFn()));
      } else {
        result = openMeteo;
        attempts.push(safeAttempt("open-meteo", oStarted, true, "", nowFn()));
      }
    } catch (err) {
      var oReason = err && err.name === "AbortError" ? "timeout" : (err && err.message ? err.message : "error");
      attempts.push(safeAttempt("open-meteo", oStarted, false, oReason, nowFn()));
    }
  }

  if (result) {
    var body = Object.assign({}, result, {
      schemaVersion: 1,
      fetchedAtMs: nowMs,
      cached: false,
      stale: false,
      gatewayCached: false,
      attempts: attempts
    });
    await cacheWrite(env, freshKey, body, FRESH_TTL_SEC, nowMs);
    await cacheWrite(env, lastKey, body, LAST_GOOD_TTL_SEC, nowMs);
    return jsonResponse(body, 200, cors);
  }

  var lastGood = await cacheRead(env, lastKey, nowMs);
  if (lastGood) {
    return jsonResponse(Object.assign({}, lastGood, {
      cached: true, stale: true, gatewayCached: true, servedAtMs: nowFn(), attempts: attempts
    }), 200, cors);
  }
  return jsonResponse({ error: "weather_unavailable", attempts: attempts }, 503, cors);
}
