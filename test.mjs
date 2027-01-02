// 运行：node test.mjs       (Node 18+)
import { createRequire } from "module";
import assert from "assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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
    city: "杭州", date: "2027-01-02", weekday: "周六", condition: "晴",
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

/* ---------- 0. 数据与静态资源完整性 ---------- */
t("数据：49 件全部在用（已删除待买外套07），版本为四季 v1.0", () => {
  assert.strictEqual(DATA.meta.appVersion, "四季 v1.0");
  assert.strictEqual(DATA.meta.season, "all");
  assert.strictEqual(DATA.meta.weatherGatewayUrl, "./weather.json");
  assert.strictEqual(DATA.items.length, 49);
  assert.strictEqual(DATA.items.filter(i => i.status === "pending").length, 0);
  assert.strictEqual(DATA.items.find(i => i.id === "outer07"), undefined);
  assert.ok(DATA.rotationSeed && DATA.rotationSeed.social);
  for (const it of DATA.items) {
    assert.ok(Array.isArray(it.seasons) && it.seasons.length > 0, it.id + " 缺少 seasons");
  }
});
t("静态资源：所有单品 img 与 sw.js 预缓存文件均存在于本地", () => {
  for (const it of DATA.items) {
    if (it.img) {
      const p = path.join(__dirname, it.img);
      assert.ok(fs.existsSync(p), "缺少缩略图: " + it.img);
    }
  }
  const swText = fs.readFileSync(path.join(__dirname, "sw.js"), "utf8");
  const matches = [...swText.matchAll(/"\.\/([^"]+)"/g)].map(m => m[1]).filter(Boolean);
  assert.ok(matches.length >= 45, "sw.js 预缓存条目异常偏少");
  for (const rel of matches) {
    assert.ok(fs.existsSync(path.join(__dirname, rel)), "sw.js 引用了不存在的资源: " + rel);
  }
});
t("数据：模板引用的单品都存在且非待买（全季节 isOutfitValid 全过）", () => {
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

/* ---------- 1. 冬季核心回归用例（完整保留 v0.7 全部基线） ---------- */
const WINTER_CASES = [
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
  ["#19 约会 5–8°C 晴（4层大衣主推 + 异外层异下装备选）", "date", { tMin: 5, tMax: 8 }, "D-SK-01", "D-K-07"]
];
for (const [name, purpose, over, mainId, altId] of WINTER_CASES) {
  t(name, () => {
    const r = rec(purpose, over);
    assert.strictEqual(r.main.id, mainId, "main=" + r.main.id);
    assert.strictEqual(r.alt && r.alt.id, altId, "alt=" + (r.alt && r.alt.id));
    assert.ok(r.main.items.length >= 3);
    assert.ok(r.weatherText && r.weatherText.includes("杭州") && r.weatherText.includes("降水概率") && r.weatherText.includes("Open-Meteo") && r.weatherText.includes("获取"));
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

/* ---------- 2. 春秋核心用例（A2 18–22°C + A1 22–26°C） ---------- */
t("春秋 A2：19–24°C 通勤晴 → 卡姆登风衣日常制服（D-A2-01）+ 异外层备选，不补保暖内衣", () => {
  const r = rec("commute", { tMin: 19, tMax: 24 });
  assert.strictEqual(r.band, "A2");
  assert.strictEqual(r.season, "spring_autumn");
  assert.strictEqual(r.main.id, "D-A2-01");
  assert.ok(!ids(r.main).includes("base01"), "春秋绝不自动加保暖内衣");
  assert.notStrictEqual(E.keyLayerOf({ items: ids(r.main) }), E.keyLayerOf({ items: ids(r.alt) }));
});
t("春秋 A2：19–24°C 正式晴 → 旗舰黑西裤 + 卡其泡泡纱领带回归（D-A2-05）", () => {
  const r = rec("formal", { tMin: 19, tMax: 24 });
  assert.strictEqual(r.band, "A2");
  assert.strictEqual(r.main.id, "D-A2-05");
  assert.ok(ids(r.main).includes("acc01"));
  assert.ok(ids(r.main).includes("bottom08"));
});
t("春秋 A2：18–23°C 雨天通勤 → 卡姆登风衣不防水，切冲锋衣敞开（R-A2-01）", () => {
  const r = rec("commute", { tMin: 18, tMax: 23, rain: true, condition: "小雨", precipProb: 75 });
  assert.strictEqual(r.band, "A2");
  assert.strictEqual(r.main.id, "R-A2-01");
  assert.ok(!ids(r.main).includes("outer01"));
});
t("春秋 A2：开启「不穿外套」→ 全部结果不含任何 outer*", () => {
  const r = rec("date", { tMin: 19, tMax: 24 }, { noOuter: true });
  assert.strictEqual(r.band, "A2");
  assert.ok(r.main && r.alt && r.third);
  for (const o of [r.main, r.alt, r.third]) {
    assert.strictEqual(E.outerOf({ items: ids(o) }), "", o.id + " 不应含外套");
  }
});
t("春秋大温差：15–26°C 晴 → 自动入 A2（早晚外套午间脱），不穿冬毛衫打底", () => {
  const r = rec("commute", { tMin: 15, tMax: 26 });
  assert.strictEqual(r.band, "A2");
  assert.ok(!ids(r.main).includes("base01"));
  assert.ok(r.reasons.join(" ").includes("温差"));
});
t("春秋 A1：23–27°C 通勤晴 → 宽松单层西柚衬衫主推（D-A1-02）+ 蓝条纹备选，丹宁改为敞开叠白T", () => {
  const r = rec("commute", { tMin: 23, tMax: 27 });
  assert.strictEqual(r.band, "A1");
  assert.strictEqual(r.main.id, "D-A1-02");
  assert.strictEqual(r.alt.id, "D-A1-04");
  assert.strictEqual(E.outerOf({ items: ids(r.main) }), "");
  assert.strictEqual(r.main.items[0].layer, "上装");
  const a1Denim = DATA.outfits.filter(o => o.bands.includes("A1") && o.items.includes("top01"));
  assert.ok(a1Denim.length >= 4);
  for (const o of a1Denim) {
    assert.ok(o.items.includes("top16"), o.id + " A1 丹宁应改为敞开叠穿白T");
  }
});
t("春秋 A1/A2/W 盘活沉睡单品：精简重复风衣牛仔，激活皮夹克/炭灰开衫/赤耳白牛仔/原胚苎麻", () => {
  const trenchJeansA2 = DATA.outfits.filter(o => o.bands.includes("A2") && o.items.includes("outer01") && o.items.includes("bottom04"));
  assert.ok(trenchJeansA2.length <= 2, "A2 风衣+深蓝牛仔应精简至 <=2 套，实际=" + trenchJeansA2.length);
  // W 档干爽约会/休闲激活黑皮夹克（D-W-08）与炭灰开衫（D-A2-14），3 套上装/下装完全分散
  const rWDate = rec("date", { tMin: 15, tMax: 19 });
  assert.strictEqual(rWDate.band, "W");
  assert.strictEqual(rWDate.alt.id, "D-W-08");
  assert.ok(ids(rWDate.alt).includes("outer05") && ids(rWDate.alt).includes("bottom05"));
  assert.strictEqual(rWDate.third.id, "D-A2-14");
  const rWCasual = rec("casual", { tMin: 15, tMax: 19 });
  assert.strictEqual(rWCasual.alt.id, "D-W-08");
  // A2 档炭灰开衫敞开叠白T（外穿开衫 + 内搭），且在通勤异外层备选与不穿外套模式可用
  const rA2Commute = rec("commute", { tMin: 19, tMax: 24 });
  assert.strictEqual(rA2Commute.alt.id, "D-A2-14");
  assert.strictEqual(rA2Commute.alt.items[0].layer, "外穿开衫");
  assert.strictEqual(rA2Commute.alt.items[1].layer, "内搭");
  // 赤耳白牛仔至少 2 套，盛夏原胚苎麻配藏青 D-H-17 已入库
  assert.ok(DATA.outfits.filter(o => o.items.includes("bottom05")).length >= 2);
  assert.ok(DATA.outfits.some(o => o.id === "D-H-17" && o.bands.includes("H") && o.items.includes("top06") && o.items.includes("bottom10")));
});
t("A1/M 正式减重：22–32°C 常规避开羊毛黑西裤+6寸重黑靴，空调房开关解锁重靴正式", () => {
  const rA1Dry = rec("formal", { tMin: 23, tMax: 27 });
  assert.strictEqual(rA1Dry.main.id, "D-A1-11");
  assert.ok(!ids(rA1Dry.main).includes("bottom08") && !ids(rA1Dry.main).includes("shoe03"));
  const rA1Rain = rec("formal", { tMin: 23, tMax: 27, rain: true, precipProb: 70 });
  assert.strictEqual(rA1Rain.main.id, "R-A1-06");
  assert.ok(!ids(rA1Rain.main).includes("bottom08") && !ids(rA1Rain.main).includes("shoe03"));
  const rMDryOff = rec("formal", { tMin: 27, tMax: 31 }, { acRoom: false });
  assert.strictEqual(rMDryOff.main.id, "D-M-01");
  assert.ok(!ids(rMDryOff.main).includes("shoe03"));
  const rMDryOn = rec("formal", { tMin: 27, tMax: 31 }, { acRoom: true });
  assert.strictEqual(rMDryOn.main.id, "D-M-10");
  const rMRainOff = rec("formal", { tMin: 27, tMax: 31, rain: true, precipProb: 70 }, { acRoom: false });
  assert.strictEqual(rMRainOff.main.id, "R-M-06");
  assert.ok(!ids(rMRainOff.main).includes("bottom08") && !ids(rMRainOff.main).includes("shoe03"));
  const rMRainOn = rec("formal", { tMin: 27, tMax: 31, rain: true, precipProb: 70 }, { acRoom: true });
  assert.strictEqual(rMRainOn.main.id, "R-M-05");
});
t("W 档去闷热：下装07 铁锈棕拉绒裤全部挪出 W 档，D-C-07 归位 C 档（10–14°C）", () => {
  const warmBands = new Set(["W", "A2", "A1", "M", "H"]);
  const bad = DATA.outfits.filter(o => o.items.includes("bottom07") && o.bands.some(b => warmBands.has(b)));
  assert.strictEqual(bad.length, 0, "14°C+ 不应出现铁锈棕拉绒裤: " + bad.map(x => x.id).join(","));
  const dc07 = DATA.outfits.find(o => o.id === "D-C-07");
  assert.ok(dc07 && dc07.bands.includes("C") && dc07.items.includes("bottom07"));
});
t("春秋 A1：23–27°C 雨天通勤 → 不穿闷热冲锋衣，单穿衬衫 + 快干鞋（R-A1-01）", () => {
  const r = rec("commute", { tMin: 23, tMax: 27, rain: true, condition: "小雨", precipProb: 70 });
  assert.strictEqual(r.band, "A1");
  assert.strictEqual(r.main.id, "R-A1-01");
  assert.ok(!ids(r.main).includes("outer04"));
});

/* ---------- 3. 夏季核心用例（M 26–32°C 初夏/夏末 + H 33°C+ 盛夏高温） ---------- */
t("初夏 M：27–31°C 通勤晴 → 初夏旗舰黑三醋酸 + 米白西裤（D-M-01）", () => {
  const r = rec("commute", { tMin: 27, tMax: 31 });
  assert.strictEqual(r.band, "M");
  assert.strictEqual(r.season, "summer");
  assert.strictEqual(r.main.id, "D-M-01");
  assert.notStrictEqual(E.keyLayerOf({ items: ids(r.main) }), E.keyLayerOf({ items: ids(r.alt) }));
});
t("初夏 M（26–29°C）：干爽约会/逛街晴 → 保留两层敞开王牌 D-M-03（外穿衬衫 + 白T）", () => {
  const rDate = rec("date", { tMin: 24, tMax: 29 });
  assert.strictEqual(rDate.band, "M");
  assert.ok(rDate.main && rDate.alt && rDate.third);
  const allIds = [rDate.main.id, rDate.alt.id, rDate.third.id];
  assert.ok(allIds.includes("D-M-03"), "26–29°C 约会应包含砖红敞开撞深蓝，实际=" + allIds.join(","));
  const twoLayer = [rDate.main, rDate.alt, rDate.third].find(x => x.id === "D-M-03");
  assert.strictEqual(twoLayer.items[0].layer, "外穿衬衫");
  const rCasual = rec("casual", { tMin: 24, tMax: 29 });
  assert.strictEqual(rCasual.main.id, "D-M-03");
});
t("初夏 M（30–32°C 偏闷）：最高 ≥30°C 时两层敞开与牛仔自动降权，主推及前 3 切单层薄料", () => {
  const rDate = rec("date", { tMin: 26, tMax: 31 });
  assert.strictEqual(rDate.band, "M");
  assert.ok(rDate.reasons.join(" ").includes("30°C+"));
  for (const o of [rDate.main, rDate.alt, rDate.third]) {
    assert.strictEqual(o.layers, 1, "30°C+ 偏闷前 3 套应优先单层，实际 " + o.id + " 为 " + o.layers + " 层");
  }
  const rCasual = rec("casual", { tMin: 27, tMax: 31 });
  assert.strictEqual(rCasual.main.layers, 1);
  assert.notStrictEqual(rCasual.main.id, "D-M-03");
});
t("酒红短裤未改短降权：needsTailor=true 时退出默认主推；改短（false）后恢复高分且取消改短提醒", () => {
  const rBefore = rec("casual", { tMin: 29, tMax: 36 });
  assert.ok(!ids(rBefore.main).includes("bottom12"), "改短前酒红短裤不应占默认主推，实际=" + rBefore.main.id);
  const cloned = Object.assign({}, DATA, {
    items: DATA.items.map(it => it.id === "bottom12" ? Object.assign({}, it, { needsTailor: false }) : it)
  });
  const rAfter = E.recommend({ purpose: "casual", weather: wx({ tMin: 29, tMax: 36 }), data: cloned });
  assert.ok([rAfter.main.id, rAfter.alt.id, rAfter.third.id].includes("D-H-05"), "改短后 D-H-05 应回升前 3");
  assert.ok(!rAfter.checklist.includes("确认酒红短裤已改短至膝上"));
});
t("盛夏 H：29–37°C 通勤晴 → 硬约束一律单层，主推盛夏旗舰黑三醋酸+原胚苎麻（D-H-01）", () => {
  const r = rec("commute", { tMin: 29, tMax: 37, tApparentMax: 41 });
  assert.strictEqual(r.band, "H");
  assert.strictEqual(r.season, "summer");
  assert.strictEqual(r.main.id, "D-H-01");
  assert.strictEqual(r.main.layers, 1);
  assert.ok(r.weatherText.includes("最高体感 41°C"));
  assert.ok(r.reasons.join(" ").includes("一律单层"));
});
t("盛夏高湿触发：28–32°C 但最高体感 36°C → 自动触发 H 档盛夏单层", () => {
  const r = rec("casual", { tMin: 28, tMax: 32, tApparentMax: 36 });
  assert.strictEqual(r.band, "H");
  assert.strictEqual(r.main.layers, 1);
});
t("盛夏 H：单层上装轮换避重（约会传入上次实穿 top07 + bottom10 → 同时更换上装与下装）", () => {
  const prev = { outfitId: "D-H-01", name: "盛夏旗舰", date: "2027-07-15", lead: "top07", outer: "", top: "top07", bottom: "bottom10" };
  const r = rec("date", { tMin: 29, tMax: 36 }, { previous: prev });
  assert.strictEqual(r.band, "H");
  assert.strictEqual(r.rotation.applied, true);
  assert.notStrictEqual(E.keyLayerOf({ items: ids(r.main) }), "top07");
  assert.notStrictEqual(E.bottomOf({ items: ids(r.main) }), "bottom10");
  assert.ok(r.main && r.alt && r.third);
});
t("盛夏 H：「不穿短裤」开关 → 逛街/约会 3 套全部排除 bottom09 与 bottom12", () => {
  const r = rec("casual", { tMin: 29, tMax: 36 }, { noShorts: true });
  assert.strictEqual(r.band, "H");
  assert.ok(r.main && r.alt && r.third);
  for (const o of [r.main, r.alt, r.third]) {
    assert.ok(!ids(o).includes("bottom09") && !ids(o).includes("bottom12"), o.id + " 不应含短裤");
  }
});
t("盛夏 H：「全程空调房」开关 → 正式默认不穿领带西裤，开启空调房解锁 D-H-16", () => {
  const rOff = rec("formal", { tMin: 29, tMax: 36 }, { acRoom: false });
  assert.notStrictEqual(rOff.main.id, "D-H-16");
  assert.ok(!ids(rOff.main).includes("acc01"));
  const rOn = rec("formal", { tMin: 29, tMax: 36 }, { acRoom: true });
  assert.strictEqual(rOn.main.id, "D-H-16");
  assert.ok(ids(rOn.main).includes("acc01") && ids(rOn.main).includes("bottom06"));
});
t("盛夏 H：大风 20km/h 不触发冬季步行风寒降档", () => {
  const r = rec("date", { tMin: 29, tMax: 36, windMax: 22, windy: true });
  assert.strictEqual(r.band, "H");
  assert.strictEqual(r.walkWindChill, false);
});
t("盛夏 H：30–35°C 小中雨通勤 → 优先哑光皮面鞋01防网面进湿（R-H-07）+ 鞋02快干备选（R-H-02）", () => {
  const r = rec("commute", { tMin: 30, tMax: 35, rain: true, storm: false, condition: "小雨", precipProb: 70 });
  assert.strictEqual(r.band, "H");
  assert.strictEqual(r.main.id, "R-H-07");
  assert.ok(ids(r.main).includes("shoe01"));
  assert.strictEqual(r.alt.id, "R-H-02");
  assert.ok(ids(r.alt).includes("shoe02"));
  assert.ok(r.checklist.includes("带伞"));
});
t("盛夏 H：30–35°C 雷阵雨通勤 → 暴雨自动切快干防滑鞋02（R-H-01）+ 带伞", () => {
  const r = rec("commute", { tMin: 30, tMax: 35, rain: true, storm: true, condition: "雷阵雨", precipProb: 85 });
  assert.strictEqual(r.band, "H");
  assert.strictEqual(r.main.id, "R-H-01");
  assert.ok(ids(r.main).includes("shoe02"));
  assert.ok(r.checklist.includes("带伞"));
});

/* ---------- 4. 冬季 v0.7 特色逻辑完整保留 ---------- */
t("约会/逛街 3 套分散：冷冬干冷固定给 3 套，且黑羽绒最多占 1 套", () => {
  const r = rec("date", { tMin: 4, tMax: 9 });
  assert.ok(r.main && r.alt && r.third, "应给满 3 套");
  const list = [r.main, r.alt, r.third];
  const downCount = list.filter(x => ids(x).includes("outer06")).length;
  assert.ok(downCount <= 1, "黑羽绒出现 " + downCount + " 次");
  assert.strictEqual(new Set(list.map(x => x.id)).size, 3);
});
t("轮换避重：冬季约会传入上次实穿（outer03 + bottom07）→ 主推同时更换外套与下装", () => {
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

/* ---------- 5. 全季节禁区与 9 档 × 5 目的 × 晴雨全覆盖 ---------- */
t("温差 ≥5°C 给出提示；暴雨标记提示带伞", () => {
  const r = rec("commute", { tMin: 8, tMax: 17 });
  assert.ok(r.reasons.join(" ").includes("温差"));
  assert.ok(r.warnings.join(" ").includes("温差"));
  const r2 = rec("commute", { tMin: 3, tMax: 8, rain: true, storm: true, precipProb: 95 });
  assert.ok(r2.warnings.join(" ").includes("暴雨"));
  assert.ok(r2.checklist.includes("带伞"));
});
t("全季节禁区校验：冬季/春秋/夏季 15 条硬禁区零违规", () => {
  const winterSet = new Set(["F", "K", "S", "C", "W"]);
  for (const o of DATA.outfits) {
    const it = o.items;
    assert.ok(!it.includes("outer07"), o.id + " 含待买外套07");
    if (it.includes("acc01")) {
      assert.ok(!o.bands.some(b => winterSet.has(b)), o.id + " 冬季档含泡泡纱领带");
      assert.ok(!it.includes("outer01") && !it.includes("outer04"), o.id + " 领带撞风衣/冲锋衣");
    }
    assert.ok(!(it.includes("top14") && it.includes("bottom07")), o.id + " 暖棕顺色冲突");
    if (it.includes("shoe04")) {
      assert.ok(!it.includes("bottom06") && !it.includes("bottom08") && !it.includes("bottom11"), o.id);
    }
    if (it.includes("outer08")) {
      assert.ok(!it.includes("acc02") && !it.includes("top12") && !it.includes("top04"), o.id);
    }
    if (it.includes("outer04")) {
      assert.ok(!it.includes("acc01") && !it.includes("bottom06") && !it.includes("bottom08") && !it.includes("bottom03"), o.id);
    }
    assert.ok(!(it.includes("outer02") && it.includes("bottom03")), o.id + " 哈林顿撞深绿束脚裤");
    if (it.includes("outer01")) {
      assert.ok(!it.includes("bottom01") && !it.includes("bottom02") && !it.includes("bottom06"), o.id + " 风衣撞下装");
    }
    if (it.includes("shoe03")) {
      assert.ok(!it.includes("bottom03") && !it.includes("bottom09") && !it.includes("bottom12") && !it.includes("bottom01") && !it.includes("bottom02"), o.id + " 黑靴撞短裤/束脚/夏薄裤");
    }
    if (it.includes("shoe02")) {
      assert.ok(!it.includes("bottom06") && !it.includes("bottom08"), o.id + " 越野鞋撞正式西裤");
    }
    assert.ok(!(it.includes("top09") && it.includes("bottom12")), o.id + " 砖红撞酒红");
    assert.ok(!(it.includes("top07") && it.includes("bottom12")), o.id + " 黑三醋酸撞酒红");
    if (it.includes("top10")) {
      assert.ok(!it.includes("bottom05") && !it.includes("bottom06") && !it.includes("bottom09") && !it.includes("bottom10"), o.id + " 棕白提花配浅裤");
    }
    if (o.bands.includes("H") && !o.acRoomOnly) {
      assert.strictEqual(E.upperLayerCount(o), 1, o.id + " 盛夏非单层");
      assert.ok(!it.includes("bottom04") && !it.includes("bottom05") && !it.includes("bottom06") && !it.includes("bottom08"), o.id + " 盛夏含中厚/牛仔裤");
    }
  }
});
t("全覆盖：5 目的 × 全部 9 档（F/K/S/C/W/A2/A1/M/H）× 晴雨（共 90 场景）全有主推和不同集合备选，永不含 outer07", () => {
  const weatherByBand = {
    F: { tMin: -2, tMax: 3 },
    K: { tMin: 3, tMax: 8 },
    S: { tMin: 8, tMax: 13 },
    C: { tMin: 12, tMax: 16 },
    W: { tMin: 15, tMax: 20 },
    A2: { tMin: 19, tMax: 24 },
    A1: { tMin: 23, tMax: 27 },
    M: { tMin: 27, tMax: 31 },
    H: { tMin: 29, tMax: 36 }
  };
  for (const p of DATA.purposes.map(x => x.id)) {
    for (const b of E.BANDS) {
      for (const rain of [false, true]) {
        const r = rec(p, Object.assign({}, weatherByBand[b], { rain, precipProb: rain ? 80 : 0, storm: false }));
        assert.strictEqual(r.band, b, p + "/" + b + " 实际定档=" + r.band);
        assert.ok(r.main, p + "/" + b + "/rain=" + rain + " 无 main");
        assert.ok(r.alt, p + "/" + b + "/rain=" + rain + " 无 alt");
        assert.notDeepStrictEqual(ids(r.main).sort(), ids(r.alt).sort(), p + "/" + b + "/rain=" + rain + " main=alt");
        for (const o of [r.main, r.alt, r.third].filter(Boolean)) {
          assert.ok(!ids(o).includes("outer07"), "出现待买件 outer07");
        }
      }
    }
  }
});
t("formal+rain：全季节正式雨天主推为正式模板，备选为不同集合的功能雨天模板", () => {
  for (const [b, tMin, tMax] of [["S", 8, 12], ["A2", 19, 23], ["A1", 23, 27], ["M", 27, 31], ["H", 29, 35]]) {
    const r = rec("formal", { tMin, tMax, rain: true, precipProb: 80 });
    assert.strictEqual(r.band, b);
    assert.ok(r.main && r.alt, b + " 缺主推/备选");
    assert.notDeepStrictEqual(ids(r.main).sort(), ids(r.alt).sort(), b + " formal+rain main=alt");
  }
});

/* ---------- 6. 天气时间窗与输出形状 ---------- */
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
t("输出形状：weatherText 含体感/风速，冬季 items 顺序外层在首、袜子在鞋前", () => {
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
