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
    city: "杭州", date: "2026-12-29", weekday: "周二", condition: "晴",
    tMin: 8, tMax: 13, tDeparture: 8, tReturn: 12,
    rain: false, storm: false, precipProb: 0,
    source: "Open-Meteo", fetchedAt: "08:10", manual: false, cached: false,
    departTime: "08:30", returnTime: "18:00"
  }, over || {});
}
function rec(purpose, weather, extraOpts) {
  return E.recommend(Object.assign({ purpose, weather: wx(weather) }, extraOpts || {}));
}
function ids(o) { return o ? o.items.map(i => i.id) : []; }

/* ---------- 0. 数据完整性 ---------- */
t("数据：36 件 = 35 已买/原有 + 1 待买，版本为冬季 v0.7", () => {
  assert.strictEqual(DATA.meta.appVersion, "冬季 v0.7");
  assert.strictEqual(DATA.meta.weatherGatewayUrl, "./weather.json");
  assert.strictEqual(DATA.items.length, 36);
  assert.strictEqual(DATA.items.filter(i => i.status === "pending").length, 1);
  assert.strictEqual(DATA.items.find(i => i.id === "outer07").status, "pending");
  assert.ok(DATA.rotationSeed && DATA.rotationSeed.social);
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

/* ---------- 1. 核心场景用例 ---------- */
const CASES = [
  ["#1 通勤 3–9°C 晴（主推米白拉绒 + 异外层备选羽绒）", "commute", { tMin: 3, tMax: 9 }, "D-K-01", "D-K-07"],
  ["#2 通勤 8–13°C 晴（灰绿黑靴 + 异外层格纹）", "commute", { tMin: 8, tMax: 13 }, "D-S-01", "D-C-03"],
  ["#3 通勤 12–16°C 晴（轻熟通勤 + 复古教授异外层）", "commute", { tMin: 12, tMax: 16 }, "D-C-01", "D-C-03"],
  ["#4 通勤 15–20°C 晴（风衣主推 + 哈林顿异外层）", "commute", { tMin: 15, tMax: 20 }, "D-W-01", "D-W-03"],
  ["#5 通勤 4–8°C 小雨", "commute", { tMin: 4, tMax: 8, rain: true, condition: "小雨", precipProb: 70 }, "R-K-01", "R-K-02"],
  ["#6 通勤 9–13°C 小雨", "commute", { tMin: 9, tMax: 13, rain: true, condition: "小雨", precipProb: 60 }, "R-S-01", "R-S-02"],
  ["#7 半正式 10–15°C 晴（去泡泡纱领带 + 格纹单西）", "formal", { tMin: 10, tMax: 15 }, "D-C-05", "D-W-05"],
  ["#8 半正式 -2–4°C 晴", "formal", { tMin: -2, tMax: 4 }, "D-F-04", "D-F-05"],
  ["#9 约会 11–16°C 晴（皮夹克 + 格纹西装异外层）", "date", { tMin: 11, tMax: 16 }, "D-C-02", "D-C-03"],
  ["#10 休闲 7–12°C 晴（复古周末自动补打底 + 米白拉绒）", "casual", { tMin: 7, tMax: 12 }, "D-CS-01", "D-S-05"],
  ["#11 休闲 -1–5°C 晴（寒潮顶配 + 4层复古牛仔异外层）", "casual", { tMin: -1, tMax: 5 }, "D-F-03", "D-SK-02"],
  ["#12 通勤 3–8°C 大雨", "commute", { tMin: 3, tMax: 8, rain: true, storm: true, condition: "大雨", precipProb: 90 }, "R-K-01", "R-K-02"],
  ["#13 办事 2–7°C 阴", "errand", { tMin: 2, tMax: 7, condition: "阴" }, "D-K-01", "D-K-03"],
  ["#14 通勤 8–17°C 晴", "commute", { tMin: 8, tMax: 17 }, "D-S-01", "D-C-03"],
  ["#15 通勤 -3–2°C 雨夹雪", "commute", { tMin: -3, tMax: 2, rain: true, storm: true, condition: "雪" }, "R-F-01", "R-F-02"],
  ["#16 半正式 4–8°C 小雨", "formal", { tMin: 4, tMax: 8, rain: true, condition: "小雨", precipProb: 60 }, "R-FK-01", "R-K-01"],
  ["#17 通勤 13–19°C 晴", "commute", { tMin: 13, tMax: 19 }, "D-C-01", "D-C-03"],
  ["#18 通勤 19–24°C 晴", "commute", { tMin: 19, tMax: 24 }, "D-W-01", "D-W-03"],
  ["#19 约会 5–8°C 晴（4层大衣主推 + 异外层异下装备选）", "date", { tMin: 5, tMax: 8 }, "D-SK-01", "D-K-07"]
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
  assert.ok(r.alt && r.alt.id === "D-K-07");
  assert.ok(r.reasons.join(" ").includes("手动"));
  assert.ok(r.warnings.join(" ").includes("手动"));
  assert.ok(r.weatherText.includes("手动输入"));
});
t("#20b 缓存天气标注“上次缓存”", () => {
  const r = rec("commute", { tMin: 8, tMax: 13, source: "上次缓存", cached: true, fetchedAt: "08:10" });
  assert.ok(r.reasons.join(" ").includes("缓存"));
});

/* ---------- 2. 融合特性测试（v0.6 轮换/3套/补层 + v0.7 风寒/4层/不穿羽绒/换一套/禁区） ---------- */
t("约会/逛街 3 套分散：冷冬干冷固定给 3 套，且黑羽绒最多占 1 套", () => {
  const r = rec("date", { tMin: 4, tMax: 9 });
  assert.ok(r.main && r.alt && r.third, "应给满 3 套");
  const list = [r.main, r.alt, r.third];
  const downCount = list.filter(x => ids(x).includes("outer06")).length;
  assert.ok(downCount <= 1, "黑羽绒出现 " + downCount + " 次");
  const uniqueIds = new Set(list.map(x => x.id));
  assert.strictEqual(uniqueIds.size, 3);
});
t("轮换避重：约会传入上次实穿（outer03 + bottom07）→ 主推同时更换外套与下装", () => {
  const prev = { outfitId: "D-K-01", name: "冷冬通勤·米白拉绒", date: "2026-12-26", outer: "outer03", bottom: "bottom07" };
  const r = rec("date", { tMin: 4, tMax: 9 }, { previous: prev });
  assert.strictEqual(r.rotation.applied, true);
  assert.notStrictEqual(E.outerOf({ items: ids(r.main) }), prev.outer);
  assert.notStrictEqual(E.bottomOf({ items: ids(r.main) }), prev.bottom);
});
t("当日锁定与换一套兼容：lockedId 在 pickIndex=0 时锁住主推，点换一套（pickIndex=1）可切换", () => {
  const r0 = rec("date", { tMin: 4, tMax: 9 }, { lockedId: "D-K-06", pickIndex: 0 });
  assert.strictEqual(r0.main.id, "D-K-06");
  assert.strictEqual(r0.rotation.locked, true);
  const r1 = rec("date", { tMin: 4, tMax: 9 }, { lockedId: "D-K-06", pickIndex: 1 });
  assert.notStrictEqual(r1.main.id, "D-K-06");
  assert.ok(r1.alt && r1.third);
});
t("保暖自动补层：C 档无打底单穿模板在冷档自动补 base01/02", () => {
  const r = rec("date", { tMin: 11, tMax: 15 });
  assert.ok(r.main.layerPlan && r.main.layerPlan.inner >= 2);
  assert.ok(ids(r.main).includes("base01"));
});
t("步行风寒与 4 层抗风：7°C 晴天刮大风（体感 3°C）约会 → 自动切 4 层大衣 + 围巾内塞封门襟", () => {
  const r = rec("date", { tMin: 7, tMax: 12, tApparentMin: 3, windMax: 20, windy: true });
  assert.strictEqual(r.walkWindChill, true);
  assert.strictEqual(r.band, "K");
  assert.strictEqual(r.main.id, "D-SK-01");
  assert.ok(r.main.layerPlan.totalUpper >= 4);
  assert.ok(r.checklist.includes("围巾内塞封门襟"));
  assert.ok(r.main.items.find(i => i.id === "acc02").note.includes("塞进渔夫大衣门襟内侧"));
});
t("防风被分流：上班通勤 7°C 刮大风仍按干球 S 档，不按步行降档", () => {
  const r = rec("commute", { tMin: 7, tMax: 12, tApparentMin: 3, windMax: 20, windy: true });
  assert.strictEqual(r.walkWindChill, false);
  assert.strictEqual(r.band, "S");
});
t("不穿羽绒服开关：-2°C 寒潮约会关闭羽绒服 → 全部 3 套不含 outer06 且主推 4 层抗风大衣", () => {
  const r = rec("date", { tMin: -2, tMax: 4 }, { noDown: true });
  for (const o of [r.main, r.alt, r.third].filter(Boolean)) {
    assert.ok(!ids(o).includes("outer06"), o.id + " 不应含羽绒服");
  }
  assert.strictEqual(r.main.id, "D-SK-01");
  assert.ok(r.warnings.join(" ").includes("0°C 以下不穿羽绒服"));
});
t("差异化备选：通勤当存在不同外层候选时，备选外层优先不同于主推", () => {
  const r = rec("commute", { tMin: 3, tMax: 9 });
  assert.notStrictEqual(E.outerOf({ items: ids(r.main) }), E.outerOf({ items: ids(r.alt) }));
});

/* ---------- 3. 禁区与全覆盖 ---------- */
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
t("任何输出不含待买 outer07", () => {
  for (const purpose of DATA.purposes.map(p => p.id)) {
    for (const tmin of [-3, 3, 8, 12, 16]) {
      for (const rain of [false, true]) {
        const r = rec(purpose, { tMin: tmin, tMax: tmin + 5, rain, precipProb: rain ? 80 : 0, storm: false });
        assert.ok(r.main && r.alt, purpose + " " + tmin + " rain=" + rain + " 缺 main/alt");
        for (const o of [r.main, r.alt, r.third].filter(Boolean)) {
          assert.ok(!ids(o).includes("outer07"), "出现待买件");
        }
      }
    }
  }
});
t("新旧全部禁区：无 acc01 / 无 top14+bottom07 / 鞋04 不配 06/08/11 / 外套08 不配红围巾摇粒绒红卫衣 / 冲锋衣不配西裤", () => {
  for (const o of DATA.outfits) {
    assert.ok(!o.items.includes("acc01"), o.id + " 仍含 acc01");
    assert.ok(!(o.items.includes("top14") && o.items.includes("bottom07")), o.id + " 暖棕顺色冲突");
    if (o.items.includes("shoe04")) {
      assert.ok(!o.items.includes("bottom06") && !o.items.includes("bottom08") && !o.items.includes("bottom11"), o.id);
    }
    if (o.items.includes("outer08")) {
      assert.ok(!o.items.includes("acc02") && !o.items.includes("top12") && !o.items.includes("top04"), o.id);
    }
    if (o.items.includes("outer04")) {
      assert.ok(!o.items.includes("acc01") && !o.items.includes("bottom06") && !o.items.includes("bottom08"), o.id);
    }
  }
});
t("覆盖：每个 目的×档位×晴雨 都有主推和不同集合的备选", () => {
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

/* ---------- 4. 天气时间窗与输出形状 ---------- */
function syntheticHourly(mut) {
  const h = { time: [], temperature_2m: [], apparent_temperature: [], wind_speed_10m: [], precipitation_probability: [], precipitation: [], weather_code: [] };
  for (let day = 0; day < 2; day++) {
    for (let hr = 0; hr < 24; hr++) {
      const d = new Date(Date.UTC(2026, 11, 29 + day, hr, 0));
      h.time.push(d.toISOString().slice(0, 13) + ":00");
      h.temperature_2m.push(hr);
      h.apparent_temperature.push(hr - 1);
      h.wind_speed_10m.push(8);
      h.precipitation_probability.push(0);
      h.precipitation.push(0);
      h.weather_code.push(0);
    }
  }
  if (mut) mut(h);
  return h;
}
t("时间窗：08:30–18:00 统计气温、风速、体感与有风判定正确", () => {
  const h = syntheticHourly(x => { x.wind_speed_10m[12] = 18; x.apparent_temperature[8] = 4; });
  const s = E.computeWindowStats(h, "2026-12-29T08:30", "2026-12-29T18:00");
  assert.strictEqual(s.tMin, 8); assert.strictEqual(s.tMax, 18);
  assert.strictEqual(s.tApparentMin, 4); assert.strictEqual(s.windMax, 18); assert.strictEqual(s.windy, true);
  assert.strictEqual(s.tDeparture, 8); assert.strictEqual(s.tReturn, 18);
  assert.strictEqual(s.rain, false); assert.strictEqual(s.storm, false);
});
t("时间窗：降水概率≥50 / 累计降水≥0.3 / 单小时≥2.5 / 跨夜窗口", () => {
  const h1 = syntheticHourly(x => { x.precipitation_probability[12] = 60; x.weather_code[12] = 61; });
  const s1 = E.computeWindowStats(h1, "2026-12-29T08:30", "2026-12-29T18:00");
  assert.strictEqual(s1.rain, true); assert.strictEqual(s1.condition, "小雨"); assert.strictEqual(s1.precipProb, 60);

  const h2 = syntheticHourly(x => { x.precipitation[12] = 3; });
  const s2 = E.computeWindowStats(h2, "2026-12-29T08:30", "2026-12-29T18:00");
  assert.strictEqual(s2.rain, true); assert.strictEqual(s2.storm, true);

  const s3 = E.computeWindowStats(syntheticHourly(), "2026-12-29T22:00", "2026-12-29T02:00");
  assert.strictEqual(s3.tDeparture, 22); assert.strictEqual(s3.tReturn, 2);

  assert.strictEqual(E.computeWindowStats(syntheticHourly(), "2027-01-05T08:00", "2027-01-05T18:00"), null);
});
t("输出形状：weatherText 含体感/风速，items 顺序 外层……袜子在鞋前", () => {
  const r = rec("commute", { tMin: 3, tMax: 9, tApparentMin: 1, windMax: 16 });
  assert.ok(r.weatherText.includes("体感 1°C") && r.weatherText.includes("最大风 16km/h"));
  const layers = r.main.items.map(i => i.layer);
  assert.strictEqual(layers[0], "外层");
  const iSock = layers.indexOf("袜子"), iShoe = layers.indexOf("鞋");
  assert.ok(iSock >= 0 && iShoe >= 0 && iSock < iShoe, layers.join(","));
  for (const it of r.main.items) assert.ok(it.name && it.layer && it.note, "item 字段缺");
});

console.log("\n合计：" + pass + " 通过, " + fail + " 失败");
process.exit(fail ? 1 : 0);
