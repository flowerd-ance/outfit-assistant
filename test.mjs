// 运行：node test.mjs       (Node 18+)
import { createRequire } from "module";
import assert from "assert";
const require = createRequire(import.meta.url);
const DATA = require("./data.js");
const E = require("./engine.js");

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log("PASS  " + name); }
  catch (e) { fail++; console.log("FAIL  " + name + "\n      " + e.message); }
}
function wx(over) {
  return Object.assign({
    city: "杭州", date: "2026-12-26", weekday: "周六", condition: "晴",
    tMin: 8, tMax: 13, tDeparture: 8, tReturn: 12,
    rain: false, storm: false, precipProb: 0,
    source: "Open-Meteo", fetchedAt: "08:10", manual: false, cached: false,
    departTime: "08:30", returnTime: "18:00"
  }, over || {});
}
function rec(purpose, weather) { return E.recommend({ purpose, weather: wx(weather) }); }
function ids(o) { return o ? o.items.map(i => i.id) : []; }

/* ---------- 0. 数据完整性 ---------- */
t("数据：36 件 = 35 已买/原有 + 1 待买", () => {
  assert.strictEqual(DATA.items.length, 36);
  assert.strictEqual(DATA.items.filter(i => i.status === "pending").length, 1);
  assert.strictEqual(DATA.items.find(i => i.id === "outer07").status, "pending");
});
t("数据：模板引用的单品都存在且非待买（isOutfitValid 全过）", () => {
  const byId = Object.fromEntries(DATA.items.map(i => [i.id, i]));
  for (const o of DATA.outfits) {
    for (const id of o.items) assert.ok(byId[id], o.id + " 引用了不存在的单品 " + id);
    assert.ok(E.isOutfitValid(o, DATA), o.id + " 违反禁区规则: " + o.items.join(","));
  }
});
t("数据：模板 id 唯一、items 无重复", () => {
  const seen = new Set();
  for (const o of DATA.outfits) {
    assert.ok(!seen.has(o.id), "重复模板 id " + o.id); seen.add(o.id);
    assert.strictEqual(new Set(o.items).size, o.items.length, o.id + " 有重复单品");
  }
});

/* ---------- 1. 20 条用例 ---------- */
const CASES = [
  ["#1 通勤 3–9°C 晴", "commute", { tMin: 3, tMax: 9 }, "D-K-01", "D-K-02"],
  ["#2 通勤 8–13°C 晴", "commute", { tMin: 8, tMax: 13 }, "D-S-01", "D-S-02"],
  ["#3 通勤 12–16°C 晴", "commute", { tMin: 12, tMax: 16 }, "D-C-01", "D-C-03"],
  ["#4 通勤 15–20°C 晴", "commute", { tMin: 15, tMax: 20 }, "D-W-01", "D-W-02"],
  ["#5 通勤 4–8°C 小雨", "commute", { tMin: 4, tMax: 8, rain: true, condition: "小雨", precipProb: 70 }, "R-K-01", "R-K-02"],
  ["#6 通勤 9–13°C 小雨", "commute", { tMin: 9, tMax: 13, rain: true, condition: "小雨", precipProb: 60 }, "R-S-01", "R-S-02"],
  ["#7 正式 10–15°C 晴", "formal", { tMin: 10, tMax: 15 }, "D-C-05", "D-S-08"],
  ["#8 正式 -2–4°C 晴", "formal", { tMin: -2, tMax: 4 }, "D-F-04", "D-F-05"],
  ["#9 约会 11–16°C 晴", "date", { tMin: 11, tMax: 16 }, "D-C-02", "D-C-03"],
  ["#10 休闲 7–12°C 晴", "casual", { tMin: 7, tMax: 12 }, "D-CS-01", "D-S-05"],
  ["#11 休闲 -1–5°C 晴", "casual", { tMin: -1, tMax: 5 }, "D-F-03", "D-F-01"],
  ["#12 通勤 3–8°C 大雨", "commute", { tMin: 3, tMax: 8, rain: true, storm: true, condition: "大雨", precipProb: 90 }, "R-K-01", "R-K-02"],
  ["#13 办事 2–7°C 阴", "errand", { tMin: 2, tMax: 7, condition: "阴" }, "D-K-01", "D-K-02"],
  ["#14 通勤 8–17°C 晴", "commute", { tMin: 8, tMax: 17 }, "D-S-01", "D-S-02"],
  ["#15 通勤 -3–2°C 雨夹雪", "commute", { tMin: -3, tMax: 2, rain: true, storm: true, condition: "雪" }, "R-F-01", "R-F-02"],
  ["#16 正式 4–8°C 小雨", "formal", { tMin: 4, tMax: 8, rain: true, condition: "小雨", precipProb: 60 }, "R-FK-01", "R-K-01"],
  ["#17 通勤 13–19°C 晴", "commute", { tMin: 13, tMax: 19 }, "D-C-01", "D-C-03"],
  ["#18 通勤 19–24°C 晴", "commute", { tMin: 19, tMax: 24 }, "D-W-01", "D-W-02"],
  ["#19 约会 5–8°C 晴", "date", { tMin: 5, tMax: 8 }, "D-K-02", "D-K-01"]
];
for (const [name, purpose, over, mainId, altId] of CASES) {
  t(name, () => {
    const r = rec(purpose, over);
    assert.strictEqual(r.main.id, mainId, "main=" + r.main.id);
    assert.strictEqual(r.alt && r.alt.id, altId, "alt=" + (r.alt && r.alt.id));
    assert.ok(r.main.items.length >= 3);
    assert.ok(r.weatherText && r.weatherText.indexOf("杭州") >= 0);
    assert.ok(r.weatherText.indexOf("降水概率") >= 0);
    assert.ok(r.weatherText.indexOf("Open-Meteo") >= 0);
    assert.ok(r.weatherText.indexOf("获取") >= 0);
  });
}
t("#20 手动天气仍能出主推+备选并标注“手动”", () => {
  const r = rec("commute", { tMin: 3, tMax: 9, source: "手动输入", manual: true, fetchedAt: "09:00" });
  assert.strictEqual(r.main.id, "D-K-01");
  assert.ok(r.alt && r.alt.id === "D-K-02");
  assert.ok(r.reasons.join(" ").includes("手动"));
  assert.ok(r.warnings.join(" ").includes("手动"));
  assert.ok(r.weatherText.includes("手动输入"));
});
t("#20b 缓存天气标注“上次缓存”", () => {
  const r = rec("commute", { tMin: 8, tMax: 13, source: "上次缓存", cached: true, fetchedAt: "08:10" });
  assert.ok(r.reasons.join(" ").includes("缓存"));
});

/* ---------- 2. 逻辑细节 ---------- */
t("温差 ≥5°C 给出提示", () => {
  const r = rec("commute", { tMin: 8, tMax: 17 });
  assert.ok(r.reasons.join(" ").includes("温差"));
  assert.ok(r.warnings.join(" ").includes("温差"));
});
t("tMin≥18°C 提示超出冬季方案", () => {
  const r = rec("commute", { tMin: 19, tMax: 24 });
  assert.ok(r.reasons.join(" ").includes("超出冬季方案"));
});
t("暴雨标记 → 提示换鞋03/带伞", () => {
  const r = rec("commute", { tMin: 3, tMax: 8, rain: true, storm: true, precipProb: 95 });
  assert.ok(r.warnings.join(" ").includes("暴雨"));
  assert.ok(r.checklist.includes("带伞"));
});
t("有雨 → checklist 必含带伞", () => {
  const r = rec("casual", { tMin: 9, tMax: 13, rain: true, precipProb: 70 });
  assert.ok(r.checklist.includes("带伞"));
});
t("任何输出不含待买 outer07", () => {
  for (const purpose of DATA.purposes.map(p => p.id)) {
    for (const tmin of [-3, 3, 8, 12, 16]) {
      for (const rain of [false, true]) {
        const r = rec(purpose, { tMin: tmin, tMax: tmin + 5, rain, precipProb: rain ? 80 : 0, storm: false });
        assert.ok(r.main && r.alt, purpose + " " + tmin + " rain=" + rain + " 缺 main/alt");
        for (const o of [r.main, r.alt]) {
          assert.ok(!ids(o).includes("outer07"), "出现待买件");
        }
      }
    }
  }
});
t("鞋04 禁区：不同现 下装06/08 或 top02+领带", () => {
  for (const o of DATA.outfits) {
    if (o.items.includes("shoe04")) {
      assert.ok(!o.items.includes("bottom06") && !o.items.includes("bottom08"), o.id);
      assert.ok(!(o.items.includes("top02") && o.items.includes("acc01")), o.id);
    }
  }
});
t("外套08 禁区：不同现 红格纹围巾/摇粒绒/红卫衣", () => {
  for (const o of DATA.outfits) {
    if (o.items.includes("outer08")) {
      assert.ok(!o.items.includes("acc02") && !o.items.includes("top12") && !o.items.includes("top04"), o.id);
    }
  }
});
t("冲锋衣禁区：不同现 领带/米白西裤/黑西裤", () => {
  for (const o of DATA.outfits) {
    if (o.items.includes("outer04")) {
      assert.ok(!o.items.includes("acc01") && !o.items.includes("bottom06") && !o.items.includes("bottom08"), o.id);
    }
  }
});
t("覆盖：每个 目的×档位×晴雨 都有主推和备选", () => {
  const tminByBand = { W: 15, C: 12, S: 8, K: 3, F: -2 };
  for (const p of DATA.purposes.map(x => x.id)) {
    for (const b of ["W", "C", "S", "K", "F"]) {
      for (const rain of [false, true]) {
        const r = rec(p, { tMin: tminByBand[b], tMax: tminByBand[b] + 5, rain, precipProb: rain ? 80 : 0, storm: false });
        assert.ok(r.main, p + "/" + b + "/rain=" + rain + " 无 main");
        assert.ok(r.alt, p + "/" + b + "/rain=" + rain + " 无 alt");
        assert.notDeepStrictEqual(ids(r.main).sort(), ids(r.alt).sort(), p + "/" + b + "/rain=" + rain + " main=alt");
      }
    }
  }
});
t("formal+rain：主推为正式雨天模板，备选为功能雨天模板", () => {
  const r = rec("formal", { tMin: 8, tMax: 12, rain: true, precipProb: 80 });
  assert.ok(/^R-F/.test(r.main.id));
  assert.ok(!/^R-F/.test(r.alt.id));
});

/* ---------- 3. 天气时间窗 ---------- */
function syntheticHourly(mut) {
  const h = { time: [], temperature_2m: [], precipitation_probability: [], precipitation: [], weather_code: [] };
  for (let day = 0; day < 2; day++) {
    for (let hr = 0; hr < 24; hr++) {
      const d = new Date(Date.UTC(2026, 11, 26 + day, hr, 0));
      h.time.push(d.toISOString().slice(0, 13) + ":00");
      h.temperature_2m.push(hr);           // 0..23 线性
      h.precipitation_probability.push(0);
      h.precipitation.push(0);
      h.weather_code.push(0);
    }
  }
  if (mut) mut(h);
  return h;
}
t("时间窗：08:30–18:00 取 08 点到 18 点；tMin/tMax/tDeparture/tReturn 正确", () => {
  const h = syntheticHourly();
  const s = E.computeWindowStats(h, "2026-12-26T08:30", "2026-12-26T18:00");
  assert.strictEqual(s.tMin, 8); assert.strictEqual(s.tMax, 18);
  assert.strictEqual(s.tDeparture, 8); assert.strictEqual(s.tReturn, 18);
  assert.strictEqual(s.rain, false); assert.strictEqual(s.storm, false);
  assert.strictEqual(s.condition, "晴");
});
t("时间窗：降水概率≥50 → rain；小雨码 → rain+小雨", () => {
  const h = syntheticHourly(x => { x.precipitation_probability[12] = 60; x.weather_code[12] = 61; });
  const s = E.computeWindowStats(h, "2026-12-26T08:30", "2026-12-26T18:00");
  assert.strictEqual(s.rain, true); assert.strictEqual(s.condition, "小雨"); assert.strictEqual(s.precipProb, 60);
});
t("时间窗：累计降水≥0.3 → rain；单小时≥2.5 → storm", () => {
  const h = syntheticHourly(x => { x.precipitation[12] = 3; });
  const s = E.computeWindowStats(h, "2026-12-26T08:30", "2026-12-26T18:00");
  assert.strictEqual(s.rain, true); assert.strictEqual(s.storm, true);
});
t("时间窗：无降水但天气码 61 → rain", () => {
  const h = syntheticHourly(x => { x.weather_code[10] = 61; });
  const s = E.computeWindowStats(h, "2026-12-26T08:30", "2026-12-26T18:00");
  assert.strictEqual(s.rain, true);
});
t("时间窗：回来 ≤ 出门 → 按次日（22:00–02:00）", () => {
  const h = syntheticHourly();
  const s = E.computeWindowStats(h, "2026-12-26T22:00", "2026-12-26T02:00");
  assert.ok(s, "应取到跨夜窗口");
  assert.strictEqual(s.tDeparture, 22); assert.strictEqual(s.tReturn, 2); // 次日 02:00 的气温 = 小时值 2
});
t("时间窗：范围外日期 → null", () => {
  const h = syntheticHourly();
  assert.strictEqual(E.computeWindowStats(h, "2027-01-05T08:00", "2027-01-05T18:00"), null);
});
t("weatherText 字段完整", () => {
  const r = rec("commute", { tMin: 3, tMax: 9, condition: "晴", precipProb: 0 });
  const s = r.weatherText;
  for (const k of ["杭州", "12月26日", "周六", "晴", "出门 08:30", "回来 18:00", "期间 3~9°C", "降水概率 0%", "Open-Meteo", "08:10 获取"]) {
    assert.ok(s.includes(k), "缺少 " + k + " → " + s);
  }
});

/* ---------- 4. 输出形状 ---------- */
t("输出形状：main.items 带 layer/note，顺序 外层……鞋……配饰；袜子排在鞋前", () => {
  const r = rec("commute", { tMin: 3, tMax: 9 });
  const layers = r.main.items.map(i => i.layer);
  assert.strictEqual(layers[0], "外层");
  const iSock = layers.indexOf("袜子"), iShoe = layers.indexOf("鞋");
  assert.ok(iSock >= 0 && iShoe >= 0 && iSock < iShoe, layers.join(","));
  for (const it of r.main.items) assert.ok(it.name && it.layer && it.note, "item 字段缺");
  assert.ok(r.main.items.find(i => i.id === "outer03").note.includes("扣上"));
});

console.log("\n合计：" + pass + " 通过, " + fail + " 失败");
process.exit(fail ? 1 : 0);
