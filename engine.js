/* ============================================================
 * 穿搭助手 · engine.js（四季 v1.0 推荐引擎，无 DOM 依赖，可在 Node 中直接测试）
 * 全覆盖：冬季(F/K/S/C/W) + 春秋(A2/A1) + 夏季(M/H)
 * 保留冬季 v0.7 全部特性（步行风寒/4层抗风/不穿羽绒服/防风被分流/3套分散/实穿轮换/换一套），
 * 新增春秋（卡姆登风衣主场/不穿外套/领带回归）与夏季（盛夏单层硬约束/高湿体感/空调房/不穿短裤）规则。
 * 依赖：data.js 提供 globalThis.DATA
 * ============================================================ */
(function (global) {
  "use strict";

  var BANDS = ["H", "M", "A1", "A2", "W", "C", "S", "K", "F"];
  var WINTER_BANDS = { F: 1, K: 1, S: 1, C: 1, W: 1 };
  var SPRING_AUTUMN_BANDS = { A2: 1, A1: 1 };
  var SUMMER_BANDS = { M: 1, H: 1 };
  var BAND_LABELS = {
    H: "33°C+ 盛夏高温",
    M: "26–32°C 初夏 / 夏末",
    A1: "22–26°C 温暖春秋",
    A2: "18–22°C 凉爽春秋",
    W: "14–18°C 深秋 / 暖冬",
    C: "10–14°C 干冷",
    S: "6–10°C 标准冬",
    K: "0–6°C 冷冬",
    F: "0°C 以下 寒潮"
  };
  var RAIN_CODES = { 51: 1, 53: 1, 55: 1, 56: 1, 57: 1, 61: 1, 63: 1, 65: 1, 66: 1, 67: 1, 71: 1, 73: 1, 75: 1, 77: 1, 80: 1, 81: 1, 82: 1, 85: 1, 86: 1, 95: 1, 96: 1, 99: 1 };
  var HEAVY_CODES = { 65: 1, 67: 1, 82: 1, 95: 1, 96: 1, 99: 1 };
  var LAYER = { "外套": "外层", "打底": "打底", "上装": "中层/内搭", "下装": "下装", "鞋": "鞋", "配饰": "配饰" };
  var ORDER = { "外层": 0, "外穿衬衫": 0, "外穿开衫": 0, "打底": 1, "中层/内搭": 2, "上装": 2, "内搭": 2, "下装": 3, "袜子": 4, "鞋": 5, "配饰": 6 };
  var ROTATION_PURPOSES = { date: 1, casual: 1 };
  var THERMAL_TOPS = ["base01", "base03"];
  var SHORTS_IDS = ["bottom09", "bottom12"];
  var THICK_BOTTOMS = ["bottom04", "bottom05", "bottom06", "bottom07", "bottom08", "bottom11"];
  var SUMMER_THIN_BOTTOMS = ["bottom01", "bottom02", "bottom09", "bottom10", "bottom12"];
  var LONG_SLEEVE_TOPS = ["top01", "top02", "top03", "top04", "top05", "top12", "top13", "top14", "top15"];

  function round1(x) { return Math.round(x * 10) / 10; }
  function fmtTemp(x) { return (Math.round(x * 10) / 10).toString().replace(/\.0$/, ""); }

  /* ---------- 温度档与季节 ---------- */
  function bandFromTemp(tMin) {
    if (tMin < 0) return "F";
    if (tMin < 6) return "K";
    if (tMin < 10) return "S";
    if (tMin < 14) return "C";
    if (tMin < 18) return "W";
    if (tMin < 22) return "A2";
    if (tMin < 26) return "A1";
    if (tMin < 30) return "M";
    return "H";
  }

  function bandFromWeather(w, effectiveTMin) {
    var tMin = w.tMin;
    var tMax = typeof w.tMax === "number" ? w.tMax : tMin;
    var tAppMax = typeof w.tApparentMax === "number" ? w.tApparentMax : null;
    // 盛夏高温（怕热易出汗硬约束）：最高 ≥ 33°C、最低 ≥ 30°C，或高湿体感 ≥ 35°C（且气温 ≥ 31°C）
    if (tMax >= 33 || tMin >= 30 || (tAppMax != null && tAppMax >= 35 && tMax >= 31)) return "H";
    // 初夏 / 夏末（26–32°C）
    if (tMin >= 26 || (tMax >= 29 && tMin >= 20)) return "M";
    // 温暖春秋（22–26°C，单穿衬衫无外套）
    if (tMin >= 22 || (tMax >= 26 && tMin >= 18)) return "A1";
    // 凉爽春秋（18–22°C，风衣主场；早晚 14–18°C 但午后 ≥ 25°C 的大温差春秋也进 A2）
    if (tMin >= 18 || (tMax >= 25 && tMin >= 14)) return "A2";
    // 冬季 / 深秋（< 18°C，沿用步行风寒修正后的 effectiveTMin）
    var eff = typeof effectiveTMin === "number" ? effectiveTMin : tMin;
    if (eff < 0) return "F";
    if (eff < 6) return "K";
    if (eff < 10) return "S";
    if (eff < 14) return "C";
    return "W";
  }

  function bandLabel(band) { return BAND_LABELS[band] || band; }

  function seasonOfBand(band) {
    if (SUMMER_BANDS[band]) return "summer";
    if (SPRING_AUTUMN_BANDS[band]) return "spring_autumn";
    return "winter";
  }

  function seasonLabelOfBand(band) {
    if (SUMMER_BANDS[band]) return "夏季";
    if (SPRING_AUTUMN_BANDS[band]) return "春秋";
    if (band === "W") return "深秋 / 暖冬";
    return "冬季";
  }

  /* ---------- 日期 / 时间工具 ---------- */
  function parseMin(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(s || ""));
    if (!m) return NaN;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000;
  }
  function weekdayOf(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ""));
    if (!m) return "";
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return "周" + "日一二三四五六".charAt(d.getUTCDay());
  }
  function monthDay(dateStr) {
    var m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(dateStr || ""));
    return m ? (+m[1]) + "月" + (+m[2]) + "日" : String(dateStr || "");
  }

  function pickCondition(codes) {
    if (!codes.length) return "晴";
    if (codes.some(function (c) { return c >= 95; })) return "雷阵雨";
    if (codes.some(function (c) { return c === 65; })) return "大雨";
    if (codes.some(function (c) { return c === 63; })) return "中雨";
    if (codes.some(function (c) { return c === 61; })) return "小雨";
    if (codes.some(function (c) { return c === 82; })) return "强阵雨";
    if (codes.some(function (c) { return c === 80 || c === 81; })) return "阵雨";
    if (codes.some(function (c) { return c === 66 || c === 67; })) return "冻雨";
    if (codes.some(function (c) { return (c >= 71 && c <= 77) || c === 85 || c === 86; })) return "雪";
    if (codes.some(function (c) { return c >= 51 && c <= 57; })) return "毛毛雨";
    if (codes.some(function (c) { return c === 45 || c === 48; })) return "雾";
    if (codes.some(function (c) { return c === 3; })) return "阴";
    if (codes.some(function (c) { return c === 2; })) return "多云";
    if (codes.some(function (c) { return c === 1; })) return "少云";
    return "晴";
  }

  /* ---------- 天气时间窗统计 ---------- */
  function computeWindowStats(hourly, startLocal, endLocal) {
    if (!hourly || !Array.isArray(hourly.time) || !hourly.time.length) return null;
    var start = parseMin(startLocal), endRaw = parseMin(endLocal);
    if (isNaN(start) || isNaN(endRaw)) return null;
    var end = endRaw;
    if (end <= start) end += 1440;
    var startFloor = Math.floor(start / 60) * 60;
    var endFloor = Math.floor(end / 60) * 60;
    var idx = [];
    for (var i = 0; i < hourly.time.length; i++) {
      var m = parseMin(hourly.time[i]);
      if (!isNaN(m) && m >= startFloor && m <= endFloor) idx.push(i);
    }
    if (!idx.length) return null;
    var temps = idx.map(function (i) { return hourly.temperature_2m ? hourly.temperature_2m[i] : null; })
                   .filter(function (v) { return typeof v === "number"; });
    if (!temps.length) return null;
    var pops = idx.map(function (i) { return hourly.precipitation_probability ? hourly.precipitation_probability[i] : null; })
                  .filter(function (v) { return typeof v === "number"; });
    var precs = idx.map(function (i) { var v = hourly.precipitation ? hourly.precipitation[i] : 0; return typeof v === "number" ? v : 0; });
    var codes = idx.map(function (i) { var v = hourly.weather_code ? hourly.weather_code[i] : 0; return typeof v === "number" ? v : 0; });
    var apparents = idx.map(function (i) { return hourly.apparent_temperature ? hourly.apparent_temperature[i] : null; })
                       .filter(function (v) { return typeof v === "number"; });
    var winds = idx.map(function (i) { return hourly.wind_speed_10m ? hourly.wind_speed_10m[i] : null; })
                   .filter(function (v) { return typeof v === "number"; });
    var tMin = Math.min.apply(null, temps), tMax = Math.max.apply(null, temps);
    var tApparentMin = apparents.length ? Math.min.apply(null, apparents) : null;
    var tApparentMax = apparents.length ? Math.max.apply(null, apparents) : null;
    var windMax = winds.length ? Math.max.apply(null, winds) : null;
    var departIdx = idx[0], best = Infinity;
    idx.forEach(function (i) { var d = Math.abs(parseMin(hourly.time[i]) - start); if (d < best) { best = d; departIdx = i; } });
    var returnIdx = idx[idx.length - 1]; best = Infinity;
    idx.forEach(function (i) { var d = Math.abs(parseMin(hourly.time[i]) - end); if (d < best) { best = d; returnIdx = i; } });
    var tDeparture = hourly.temperature_2m[departIdx];
    var tReturn = hourly.temperature_2m[returnIdx];
    var precipProb = pops.length ? Math.max.apply(null, pops) : 0;
    var sumPrecip = precs.reduce(function (a, b) { return a + b; }, 0);
    var anyRainCode = codes.some(function (c) { return !!RAIN_CODES[c]; });
    var rain = precipProb >= 50 || sumPrecip >= 0.3 || anyRainCode;
    var storm = Math.max.apply(null, precs.concat([0])) >= 2.5 || codes.some(function (c) { return !!HEAVY_CODES[c]; });
    var windy = (windMax != null && windMax >= 15) || (tApparentMin != null && (tMin - tApparentMin) >= 3);
    return {
      tMin: round1(tMin), tMax: round1(tMax),
      tApparentMin: tApparentMin != null ? round1(tApparentMin) : null,
      tApparentMax: tApparentMax != null ? round1(tApparentMax) : null,
      windMax: windMax != null ? round1(windMax) : null,
      windy: windy,
      tDeparture: round1(tDeparture), tReturn: round1(tReturn),
      rain: rain, storm: storm, precipProb: precipProb,
      condition: pickCondition(codes)
    };
  }

  /* ---------- 模板校验与基础工具（全季节禁区） ---------- */
  function has(items, id) { return items.indexOf(id) >= 0; }
  function hasAny(items, ids) { return ids.some(function (id) { return items.indexOf(id) >= 0; }); }

  function outerOf(o) {
    var it = (o.items || []).find(function (id) { return id.indexOf("outer") === 0; });
    return it || "";
  }
  function topOf(o) {
    var it = (o.items || []).find(function (id) { return id.indexOf("top") === 0; });
    return it || "";
  }
  function keyLayerOf(o) {
    return outerOf(o) || topOf(o);
  }
  function bottomOf(o) {
    var it = (o.items || []).find(function (id) { return id.indexOf("bottom") === 0; });
    return it || "";
  }
  function isBlackDown(o) { return outerOf(o) === "outer06"; }
  function hasShorts(o) { return hasAny(o.items || [], SHORTS_IDS); }
  function hasWindproofOuter(o) {
    var items = o.items || [];
    return has(items, "outer04") || has(items, "outer06");
  }
  function upperLayerCount(o) {
    if (typeof o.layers === "number") return o.layers;
    var items = o.items || [];
    var n = 0;
    for (var i = 0; i < items.length; i++) {
      var id = items[i];
      if (id.indexOf("outer") === 0 || id.indexOf("top") === 0 || id === "base01" || id === "base03") n++;
    }
    return n;
  }

  function isOutfitValid(o, data) {
    var items = o.items || [];
    var bands = o.bands || [];
    var byId = {};
    (data.items || []).forEach(function (it) { byId[it.id] = it; });
    for (var i = 0; i < items.length; i++) {
      var it = byId[items[i]];
      if (!it || it.status === "pending" || it.status === "retired") return false;
    }
    // 1. 鞋04（冬季加绒工装靴）：不配西裤/灰绿羊毛裤/领带/春夏薄裤短裤束脚裤
    if (has(items, "shoe04") && (
      hasAny(items, ["bottom06", "bottom08", "bottom11", "bottom01", "bottom02", "bottom03", "bottom09", "bottom10", "bottom12", "acc01"])
    )) return false;
    // 2. 卡其泡泡纱领带（acc01）：冬季档停用；不配风衣/冲锋衣/皮夹克/格纹西装/卫衣/休闲夏裤/短裤/越野鞋/工装靴
    if (has(items, "acc01")) {
      if (bands.some(function (b) { return !!WINTER_BANDS[b]; })) return false;
      if (hasAny(items, ["outer01", "outer04", "outer05", "outer08", "top04", "top05", "bottom01", "bottom02", "bottom07", "bottom09", "bottom12", "shoe02", "shoe04"])) return false;
    }
    // 3. 焦糖半高领与铁锈棕拉绒裤拆开穿（暖棕顺色发闷）
    if (has(items, "top14") && has(items, "bottom07")) return false;
    // 4. 外套08 不配红格纹围巾 / 摇粒绒 / 红卫衣
    if (has(items, "outer08") && hasAny(items, ["acc02", "top12", "top04"])) return false;
    // 5. 冲锋衣不配领带 / 西裤 / 深绿束脚裤
    if (has(items, "outer04") && hasAny(items, ["acc01", "bottom06", "bottom08", "bottom03"])) return false;
    // 6. 摇粒绒不配正式西裤
    if (has(items, "top12") && hasAny(items, ["bottom06", "bottom08"])) return false;
    // 7. 哈林顿夹克（橄榄绿）不配深绿束脚裤（撞色）
    if (has(items, "outer02") && has(items, "bottom03")) return false;
    // 8. 卡姆登风衣（浅卡其 280g）不配卡其/亚麻薄裤、不平米白西裤、不配短裤/薄九分裤
    if (has(items, "outer01") && hasAny(items, ["bottom01", "bottom02", "bottom06", "bottom09", "bottom10", "bottom12"])) return false;
    // 9. 冬季重外套（渔夫大衣/羽绒服）不配夏料薄裤/短裤
    if (hasAny(items, ["outer03", "outer06"]) && hasAny(items, SUMMER_THIN_BOTTOMS)) return false;
    // 10. 黑色固特异中帮靴不配深绿束脚裤（脚踝截断）、不配短裤（双重截断）、不配夏料薄长裤
    if (has(items, "shoe03") && hasAny(items, ["bottom03", "bottom09", "bottom12", "bottom01", "bottom02"])) return false;
    // 11. 越野徒步鞋不配压挺缝线西裤（正式度断层）
    if (has(items, "shoe02") && hasAny(items, ["bottom06", "bottom08"])) return false;
    // 12. 砖红亚麻衬衫不配酒红短裤（两红打架）
    if (has(items, "top09") && has(items, "bottom12")) return false;
    // 13. 黑色三醋酸衬衫不配酒红短裤（纯黑衬得酒红发脏）
    if (has(items, "top07") && has(items, "bottom12")) return false;
    // 14. 棕白提花衬衫（C区冷浅，视同米白）不配浅色下装
    if (has(items, "top10") && hasAny(items, ["bottom05", "bottom06", "bottom09", "bottom10"])) return false;
    // 15. 盛夏高温（H 档，非空调房专属）：硬约束一律单层、禁用中厚/冬料裤与冬靴冬配饰
    if (bands.indexOf("H") >= 0 && !o.acRoomOnly) {
      if (upperLayerCount(o) > 1 || !!outerOf(o)) return false;
      if (hasAny(items, THICK_BOTTOMS)) return false;
      if (hasAny(items, ["shoe03", "shoe04", "base01", "base02", "base03", "base04", "acc02", "acc04", "acc05", "acc06"])) return false;
    }
    return true;
  }

  function scoreOf(o, purpose, band) {
    if (!o || !purpose) return 0;
    var pbb = o.purposesByBand && o.purposesByBand[band];
    if (pbb && typeof pbb[purpose] === "number") return pbb[purpose];
    return (o.purposes && typeof o.purposes[purpose] === "number") ? o.purposes[purpose] : 0;
  }
  function sameItems(a, b) {
    var x = (a.items || []).slice().sort().join("|"), y = (b.items || []).slice().sort().join("|");
    return x === y;
  }

  /* ---------- 保暖层次（仅冬季 C/S/K/F 生效；W 及春秋/夏一律不补保暖打底） ---------- */
  function minInnerLayers(band, purpose, outerId) {
    if (!WINTER_BANDS[band] || band === "W") return 1;
    if (ROTATION_PURPOSES[purpose] && (band === "K" || band === "F")) {
      if (outerId === "outer06" || outerId === "outer04") return 2;
      return 3;
    }
    return 2;
  }

  function prepareCandidate(o, data, band, purpose) {
    var byId = {};
    (data.items || []).forEach(function (it) { byId[it.id] = it; });
    var copy = Object.assign({}, o, {
      items: (o.items || []).slice(),
      notes: Object.assign({}, o.notes || {}),
      tips: (o.tips || []).slice()
    });
    var outerId = outerOf(copy);
    var minimum = minInnerLayers(band, purpose, outerId);
    var inner = copy.items.filter(function (id) {
      var it = byId[id];
      return THERMAL_TOPS.indexOf(id) >= 0 || !!(it && it.category === "上装");
    });
    var added = [];
    if (WINTER_BANDS[band] && band !== "W") {
      if (inner.length < minimum && !hasAny(copy.items, THERMAL_TOPS) && !hasAny(copy.items, ["base01", "base02", "base03", "base04"])) {
        copy.items.push("base01", "base02");
        copy.notes.base01 = "贴身加穿薄保暖内衣上衣；领口不外露";
        copy.notes.base02 = "配套加穿保暖长裤；高腰宽腰头，坐下不勒";
        added.push("base01", "base02");
        inner.push("base01");
      } else if (inner.length < minimum && !hasAny(copy.items, THERMAL_TOPS)) {
        copy.items.push("base01");
        copy.notes.base01 = "贴身加穿薄保暖内衣上衣；领口不外露";
        added.push("base01");
        inner.push("base01");
      }
    }
    return {
      o: copy,
      order: data.outfits.indexOf(o),
      minimumInner: minimum,
      innerCount: inner.length,
      totalUpper: inner.length + (outerId ? 1 : 0),
      added: added,
      short: inner.length < minimum
    };
  }

  function prevLeadOf(previous) {
    if (!previous) return "";
    return previous.lead || previous.outer || previous.top || "";
  }
  function rotatedAwayFrom(x, previous) {
    if (!previous) return false;
    var pLead = prevLeadOf(previous);
    return keyLayerOf(x.o) !== pLead && bottomOf(x.o) !== previous.bottom;
  }
  function samePreparedItems(a, b) { return sameItems(a.o, b.o); }

  function layerTip(x) {
    if (!x) return "";
    if (x.added.length) {
      return "保暖补层：已自动加穿薄保暖内衣，外套内共 " + x.innerCount + " 层、上身合计 " + x.totalUpper + " 件。";
    }
    if (x.totalUpper >= 4) {
      return "4 层抗风结构：外套内 " + x.innerCount + " 层、上身合计 " + x.totalUpper + " 件；进商场脱外套依然体面不闷汗。";
    }
    return "";
  }

  function chooseAdditional(chosen, pool, previous, expectedWeather, enforcePrevious) {
    var list = pool.filter(function (x) {
      return !chosen.some(function (picked) { return samePreparedItems(x, picked); });
    });
    if (!list.length) return null;
    var uniquePairs = list.filter(function (x) {
      return !chosen.some(function (picked) {
        return keyLayerOf(x.o) === keyLayerOf(picked.o) && bottomOf(x.o) === bottomOf(picked.o);
      });
    });
    if (uniquePairs.length) list = uniquePairs;
    // 已经有一套黑羽绒时，其余两套优先换成其它外套
    if (chosen.some(function (x) { return isBlackDown(x.o); })) {
      var nonDown = list.filter(function (x) { return !isBlackDown(x.o); });
      if (nonDown.length) list = nonDown;
    }
    var exact = list.filter(function (x) { return x.o.weather === expectedWeather; });
    if (exact.length) list = exact;
    if (previous) {
      var pLead = prevLeadOf(previous);
      var notPreviousPair = list.filter(function (x) {
        return !(keyLayerOf(x.o) === pLead && bottomOf(x.o) === previous.bottom);
      });
      if (notPreviousPair.length) list = notPreviousPair;
      if (enforcePrevious) {
        var strictExact = list.filter(function (x) { return rotatedAwayFrom(x, previous) && x.o.weather === expectedWeather; });
        var strictAny = list.filter(function (x) { return rotatedAwayFrom(x, previous); });
        if (strictExact.length) list = strictExact;
        else if (strictAny.length) list = strictAny;
      }
    }
    function diversityRank(x) {
      var leadUses = chosen.filter(function (picked) { return keyLayerOf(picked.o) === keyLayerOf(x.o); }).length;
      var bottomUses = chosen.filter(function (picked) { return bottomOf(picked.o) === bottomOf(x.o); }).length;
      var fresh = (leadUses ? 0 : 2) + (bottomUses ? 0 : 1);
      return [-fresh, leadUses, bottomUses, -x.score, x.order];
    }
    list.sort(function (a, b) {
      var ra = diversityRank(a), rb = diversityRank(b);
      for (var i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
      return 0;
    });
    return list[0] || null;
  }

  function pickDiverseAlt(list, primary) {
    if (!list.length) return null;
    var mainLead = keyLayerOf(primary.o);
    var diffLead = list.find(function (x) { return keyLayerOf(x.o) !== mainLead; });
    return diffLead || list[0];
  }

  function expand(o, data, ctx) {
    var byId = {};
    (data.items || []).forEach(function (it) { byId[it.id] = it; });
    var walkWindChill = !!(ctx && ctx.walkWindChill);
    var hasDuffle = has(o.items || [], "outer03");
    var hasOuter = !!outerOf(o);
    var topsInOutfit = (o.items || []).filter(function (id) { return id.indexOf("top") === 0; });
    var items = (o.items || []).map(function (id, idx) {
      var it = byId[id] || { id: id, code: id, name: id, category: "配饰", img: null, wear: "" };
      var layer;
      if (id === "acc06") {
        layer = "袜子";
      } else if (it.category === "上装" && !hasOuter) {
        if (topsInOutfit.length >= 2) {
          layer = (id === topsInOutfit[0]) ? (id === "top15" ? "外穿开衫" : "外穿衬衫") : "内搭";
        } else {
          layer = "上装";
        }
      } else {
        layer = LAYER[it.category] || "配饰";
      }
      var note = (o.notes && o.notes[id]) || it.wear || "";
      if (walkWindChill && hasDuffle && id === "acc02") {
        note = "有风封门襟：绕脖后将两段垂布塞进渔夫大衣门襟内侧贴胸腹铺开，挡住牛角扣缝隙";
      }
      return {
        id: it.id, code: it.code, name: it.name, category: it.category, img: it.img || null,
        layer: layer, note: note,
        _idx: idx
      };
    });
    items.sort(function (a, b) {
      var oa = ORDER[a.layer] != null ? ORDER[a.layer] : 9;
      var ob = ORDER[b.layer] != null ? ORDER[b.layer] : 9;
      return oa - ob || a._idx - b._idx;
    });
    items.forEach(function (x) { delete x._idx; });
    return {
      id: o.id, name: o.name, weather: o.weather,
      acRoomOnly: !!o.acRoomOnly,
      layers: upperLayerCount(o),
      tips: (o.tips || []).slice(), items: items
    };
  }

  /* ---------- 天气摘要文本 ---------- */
  function weatherText(ws) {
    var src = ws.source || "Open-Meteo";
    var time = ws.fetchedAt ? " · " + ws.fetchedAt + " 获取" : "";
    var dep = (ws.departTime ? ws.departTime + " " : "") + fmtTemp(ws.tDeparture) + "°C";
    var ret = (ws.returnTime ? ws.returnTime + " " : "") + fmtTemp(ws.tReturn) + "°C";
    var extra = [];
    var isHot = SUMMER_BANDS[ws.band];
    if (isHot) {
      if (typeof ws.tApparentMax === "number") extra.push("最高体感 " + fmtTemp(ws.tApparentMax) + "°C");
    } else {
      if (typeof ws.tApparentMin === "number") extra.push("体感 " + fmtTemp(ws.tApparentMin) + "°C");
      if (typeof ws.windMax === "number") extra.push("最大风 " + fmtTemp(ws.windMax) + "km/h");
    }
    var extraStr = extra.length ? "（" + extra.join(" · ") + "）" : "";
    return (ws.city || "杭州") + " · " + monthDay(ws.date) + " " + (ws.weekday || weekdayOf(ws.date)) +
      " · " + (ws.condition || "—") + " · 出门 " + dep + " → 回来 " + ret +
      " · 期间 " + fmtTemp(ws.tMin) + "~" + fmtTemp(ws.tMax) + "°C" + extraStr +
      " · 降水概率 " + Math.round(ws.precipProb || 0) + "% · " + src + time;
  }

  /* ---------- 推荐主函数 ---------- */
  function recommend(opts) {
    opts = opts || {};
    var data = opts.data || global.DATA;
    if (!data || !Array.isArray(data.outfits)) throw new Error("DATA 未加载");
    var purpose = opts.purpose || "commute";
    var noDown = !!opts.noDown;
    var noOuter = !!opts.noOuter;
    var noShorts = !!opts.noShorts;
    var acRoom = !!opts.acRoom;
    var w = Object.assign({ city: data.meta.city, weekday: "" }, opts.weather || {});
    if (typeof w.tMin !== "number") throw new Error("weather.tMin 缺失");
    if (typeof w.tMax !== "number") w.tMax = w.tMin;
    if (!w.weekday) w.weekday = weekdayOf(w.date);

    // 骑行防风被 vs 步行风寒分流（仅偏冷天气生效；夏季和暖春风为微风凉意，不降档）
    var autoWindy = !!w.windy ||
      (typeof w.windMax === "number" && w.windMax >= 15) ||
      (typeof w.tApparentMin === "number" && (w.tMin - w.tApparentMin) >= 3);
    var manualWindy = !!opts.windy || !!w.manualWindy;
    var coolEnoughForChill = (w.tMin < 16) || (manualWindy && w.tMin < 18);
    var isWalkingContext = (purpose !== "commute") || manualWindy;
    var walkWindChill = coolEnoughForChill && isWalkingContext && (autoWindy || manualWindy);

    var effectiveTMin = w.tMin;
    if (walkWindChill) {
      effectiveTMin = (typeof w.tApparentMin === "number")
        ? round1(Math.min(w.tMin, w.tApparentMin))
        : round1(w.tMin - 3);
    }

    var band = bandFromWeather(w, effectiveTMin);
    var season = seasonOfBand(band);
    var seasonLabel = seasonLabelOfBand(band);
    var rain = !!w.rain;
    var expectedWeather = rain ? "rain" : "dry";
    var isWinter = !!WINTER_BANDS[band];
    var isSpringAutumn = !!SPRING_AUTUMN_BANDS[band];
    var isSummer = !!SUMMER_BANDS[band];
    var preferMoreLayers = walkWindChill || band === "S" || band === "K" || band === "F";

    // 春秋微调风凉标记（A2/A1 开启「早晚偏凉/有风」时倾向加外层或长袖）
    var coolBreezeBoost = isSpringAutumn && manualWindy;
    // M 档（26–32°C）内部冷暖细分：最高 ≥30°C / 最低 ≥27°C / 最高体感 ≥32°C 且非空调房时优先单层轻薄
    var isHotM = (band === "M") && !acRoom && (
      w.tMax >= 30 ||
      w.tMin >= 27 ||
      (typeof w.tApparentMax === "number" && w.tApparentMax >= 32)
    );
    // A1 档（22–26°C）午后偏暖（最高 ≥26°C 或最低 ≥25°C）且未开偏凉开关时，优先单层轻便鞋裤
    var isWarmA1 = (band === "A1") && !coolBreezeBoost && (w.tMax >= 26 || w.tMin >= 25);
    var byId = {};
    (data.items || []).forEach(function (it) { byId[it.id] = it; });
    var bottom12NeedsTailor = !!(byId.bottom12 && byId.bottom12.needsTailor);

    function filterValid(o) {
      if (!isOutfitValid(o, data)) return false;
      if (o.acRoomOnly && !acRoom) return false;
      if (isWinter && noDown && has(o.items, "outer06")) return false;
      if (isSpringAutumn && noOuter && !!outerOf(o)) return false;
      if (isSummer && noShorts && hasShorts(o)) return false;
      return true;
    }

    function baseScore(o, b) {
      var primary = scoreOf(o, purpose, b);
      if (primary > 0 || !ROTATION_PURPOSES[purpose]) return primary;
      var sibling = scoreOf(o, purpose === "date" ? "casual" : "date", b);
      return sibling > 0 ? Math.max(1, sibling - 2) : 0;
    }

    function withScores(o, targetBand) {
      var b = targetBand || band;
      var prepared = prepareCandidate(o, data, b, purpose);
      var s = baseScore(prepared.o, b);
      var pItems = prepared.o.items;
      if (s > 0 && walkWindChill && !rain && (b === "S" || b === "K" || b === "F")) {
        if (prepared.totalUpper >= 4 || prepared.o.windFriendly) s += 3;
        else if (hasWindproofOuter(prepared.o)) s += 2;
      }
      if (s > 0 && coolBreezeBoost) {
        if (b === "A2" && !!outerOf(prepared.o)) s += 2;
        if (b === "A1" && hasAny(pItems, LONG_SLEEVE_TOPS)) s += 2;
      }
      // A1 偏暖午后：减少两层敞开与 100% 羊毛黑西裤+6 寸重黑靴权重，让单层轻便鞋裤靠前
      if (s > 0 && b === "A1" && isWarmA1) {
        if (upperLayerCount(prepared.o) >= 2) s = Math.max(1, s - 1);
        if (has(pItems, "bottom08") && has(pItems, "shoe03")) s = Math.max(1, s - 2);
      }
      // A1 暴雨/积水时防水重靴仍可回升
      if (s > 0 && b === "A1" && rain && w.storm && has(pItems, "shoe03")) {
        s += 2;
      }
      // M 档 30°C+ 偏闷细化：怕热体质优先单层薄料，两层敞开与牛仔自动降权
      if (s > 0 && b === "M" && isHotM) {
        if (upperLayerCount(prepared.o) >= 2) s = Math.max(1, s - 3);
        else if (has(pItems, "bottom04")) s = Math.max(1, s - 1);
      }
      // 酒红短裤未改短（盖膝）前自动降权 2 分，退出默认主推但保留在换一套里
      if (s > 0 && bottom12NeedsTailor && has(pItems, "bottom12")) {
        s = Math.max(1, s - 2);
      }
      // 夏季雨天按雨势分流鞋型：雷阵雨/暴雨优先快干防滑鞋02，小中雨优先哑光皮面鞋01防进湿
      if (s > 0 && isSummer && rain) {
        if (w.storm) {
          if (has(pItems, "shoe02")) s += 2;
          else if (has(pItems, "shoe01")) s = Math.max(1, s - 2);
        } else {
          if (has(pItems, "shoe01")) s += 1;
        }
      }
      if (s > 0 && isSummer && acRoom) {
        if (prepared.o.acRoomOnly) s += 4;
        else if (prepared.o.acRoomPreferred) s += 2;
        if (!hasShorts(prepared.o)) s += 2;
      }
      prepared.score = s;
      return prepared;
    }

    function ordered(a, b) {
      return b.score - a.score ||
        (preferMoreLayers ? (b.totalUpper - a.totalUpper) : 0) ||
        a.order - b.order;
    }

    // 1) 候选池：档位 × 有效模板
    var bandPool = data.outfits.filter(function (o) {
      return o.bands.indexOf(band) >= 0 && filterValid(o);
    }).map(function (o) { return withScores(o, band); }).filter(function (x) { return x.score > 0; });

    var richBandPool = bandPool.filter(function (x) { return !x.short; }).sort(ordered);
    var rotationPool = richBandPool.length ? richBandPool : bandPool.slice().sort(ordered);
    var exactPool = rotationPool.filter(function (x) { return x.o.weather === expectedWeather; });
    var allExact = data.outfits.filter(function (o) {
      return o.weather === expectedWeather && o.bands.indexOf(band) >= 0 && filterValid(o);
    }).map(function (o) { return withScores(o, band); });

    var previous = opts.previous && prevLeadOf(opts.previous) && opts.previous.bottom ? opts.previous : null;
    var rotationMeta = { previous: previous, applied: false, fallbackWeather: false, limited: false, locked: false };
    var fallbackNote = "";
    var noDownFallback = false;

    // 若当前档位 + 天气无候选，按同季节相邻档位兜底
    if (!exactPool.length && !(ROTATION_PURPOSES[purpose] && rotationPool.length)) {
      var fallbackMap = {
        F: ["K", "S"],
        K: ["S", "C", "F"],
        S: ["K", "C", "W"],
        C: ["S", "W", "A2"],
        W: ["A2", "C", "S"],
        A2: ["A1", "W"],
        A1: ["A2", "M"],
        M: ["H", "A1"],
        H: ["M", "A1"]
      };
      var fallbackBands = fallbackMap[band] || ["K", "S", "C", "W", "A2", "A1", "M", "H"];
      var any = [];
      for (var bi = 0; bi < fallbackBands.length && !any.length; bi++) {
        var fb = fallbackBands[bi];
        any = data.outfits.filter(function (o) {
          return o.weather === expectedWeather && o.bands.indexOf(fb) >= 0 && filterValid(o) && baseScore(o, fb) > 0;
        }).map(function (o) {
          var p = withScores(o, fb);
          if (isWinter && noDown && p.totalUpper >= 4) p.score += 4;
          return p;
        }).sort(ordered);
      }
      if (!any.length) {
        any = data.outfits.filter(function (o) {
          return o.weather === expectedWeather && filterValid(o);
        }).map(function (o) {
          var p = prepareCandidate(o, data, band, purpose);
          p.score = 5;
          return p;
        }).sort(ordered);
      }
      if (!any.length) return { error: "no_outfit", weatherSummary: w };
      exactPool = any;
      rotationPool = any;
      if (isWinter && noDown && band === "F") {
        noDownFallback = true;
        fallbackNote = "0°C 以下已关闭羽绒服：已切至 4 层抗风大衣方案，务必围巾封门襟并减少户外停留。";
      } else {
        fallbackNote = "当前条件没有专属模板，已按最接近的搭配参考。";
      }
    }

    if (isWinter && noDown && band === "F" && !noDownFallback) {
      noDownFallback = true;
    }

    // 2) 构造去重候选序列（供主推挑选与「换一套」轮换）
    var rawCandidates = [];
    function pushUnique(list) {
      list.forEach(function (entry) {
        if (!rawCandidates.some(function (u) { return samePreparedItems(u, entry); })) {
          rawCandidates.push(entry);
        }
      });
    }

    if (ROTATION_PURPOSES[purpose]) {
      if (previous) {
        var pLead = prevLeadOf(previous);
        pushUnique(exactPool.filter(function (x) { return rotatedAwayFrom(x, previous); }));
        pushUnique(rotationPool.filter(function (x) { return rotatedAwayFrom(x, previous); }));
        pushUnique(exactPool.filter(function (x) { return keyLayerOf(x.o) !== pLead || bottomOf(x.o) !== previous.bottom; }));
      }
      pushUnique(exactPool);
      pushUnique(rotationPool);
    } else {
      pushUnique(exactPool);
    }

    // 正式 + 雨天：把非正式功能雨天最高分也加入备选来源
    var formalRainAlt = null;
    if (purpose === "formal" && rain && rawCandidates.length) {
      var others = allExact.filter(function (x) {
        return !(x.o.purposes && x.o.purposes.formal) && !samePreparedItems(x, rawCandidates[0]);
      }).map(function (x) {
        return Object.assign({}, x, { score: scoreOf(x.o, "commute", band) || scoreOf(x.o, "casual", band) || 1 });
      }).sort(ordered);
      if (!others.length) {
        others = data.outfits.filter(function (o) {
          return o.weather === "rain" && o.bands.indexOf(band) >= 0 && filterValid(o) && !sameItems(o, rawCandidates[0].o);
        }).map(function (o) {
          var p = prepareCandidate(o, data, band, "commute");
          p.score = scoreOf(o, "commute", band) || 1;
          return p;
        }).sort(ordered);
      }
      formalRainAlt = others[0] || null;
      if (formalRainAlt) pushUnique([formalRainAlt]);
    }

    var totalCandidates = rawCandidates.length;
    if (!totalCandidates) return { error: "no_outfit", weatherSummary: w };

    var pickIndex = Number(opts.pickIndex);
    if (!Number.isFinite(pickIndex) || pickIndex < 0) pickIndex = 0;
    pickIndex = Math.floor(pickIndex) % totalCandidates;

    if (ROTATION_PURPOSES[purpose] && pickIndex === 0 && opts.lockedId) {
      var lockedIdx = rawCandidates.findIndex(function (x) { return x.o.id === opts.lockedId; });
      if (lockedIdx >= 0) {
        var lockedItem = rawCandidates.splice(lockedIdx, 1)[0];
        rawCandidates.unshift(lockedItem);
        rotationMeta.locked = true;
      }
    }

    var mainEntry = rawCandidates[pickIndex];
    if (ROTATION_PURPOSES[purpose] && previous) {
      var pLead2 = prevLeadOf(previous);
      rotationMeta.applied = rotatedAwayFrom(mainEntry, previous);
      rotationMeta.fallbackWeather = mainEntry.o.weather !== expectedWeather;
      if (!rotationMeta.applied && !rotationMeta.locked) {
        rotationMeta.limited = (keyLayerOf(mainEntry.o) !== pLead2 || bottomOf(mainEntry.o) !== previous.bottom);
      }
    }

    var altEntry = null, thirdEntry = null;
    if (purpose === "formal" && rain && pickIndex === 0 && formalRainAlt && !samePreparedItems(formalRainAlt, mainEntry)) {
      altEntry = formalRainAlt;
    } else if (ROTATION_PURPOSES[purpose]) {
      var pickedEntries = [mainEntry];
      var altPool = rotationPool.length >= 3 ? rotationPool : rawCandidates;
      altEntry = chooseAdditional(pickedEntries, altPool, previous, expectedWeather, !!previous && pickIndex === 0);
      if (altEntry) pickedEntries.push(altEntry);
      thirdEntry = chooseAdditional(pickedEntries, altPool, previous, expectedWeather, false);
    } else {
      var rest = rawCandidates.filter(function (x, i) { return i !== pickIndex && !samePreparedItems(x, mainEntry); });
      altEntry = pickDiverseAlt(rest, mainEntry);
    }

    var expandCtx = { walkWindChill: walkWindChill, band: band };
    function decorate(x) {
      if (!x) return null;
      var out = expand(x.o, data, expandCtx);
      var tip = layerTip(x);
      if (tip) out.tips.push(tip);
      if (ROTATION_PURPOSES[purpose] && outerOf(x.o) === "outer03" && (band === "K" || band === "F")) {
        out.tips.push(band === "F"
          ? "非羽绒方案：渔夫大衣防风较弱，0°C 以下务必 4 层 + 围巾内塞封门襟，减少室外久站。"
          : "渔夫大衣牛角扣门襟易透风；有风时把围巾塞进门襟内侧贴胸腹铺开封风。");
      }
      if (ROTATION_PURPOSES[purpose] && x.o.weather !== expectedWeather) {
        out.tips.push(expectedWeather === "rain"
          ? "今天有雨，这套为轮换用了非雨天专属组合：务必带伞/打车，久户外或大雨时选回雨天方案。"
          : "这套偏向雨天防溅/防风配置，今天无雨也可直接穿，无需特意带伞。");
      }
      out.layerPlan = { inner: x.innerCount, totalUpper: x.totalUpper, minimumInner: x.minimumInner, added: x.added.slice() };
      return out;
    }

    var main = decorate(mainEntry);
    var alt = decorate(altEntry);
    var third = decorate(thirdEntry);
    var mainItems = mainEntry.o.items;
    var span = round1(w.tMax - w.tMin);

    /* ---------- 理由 ---------- */
    var reasons = [];
    if (isSummer) {
      if (band === "H") {
        var appStr = typeof w.tApparentMax === "number" ? ("，最高体感 " + fmtTemp(w.tApparentMax) + "°C") : "";
        reasons.push("时间窗最高 " + fmtTemp(w.tMax) + "°C" + appStr + " → " + bandLabel(band) + "（怕热易出汗：硬约束一律单层，绝不叠穿）");
      } else if (isHotM) {
        reasons.push("时间窗 " + fmtTemp(w.tMin) + "~" + fmtTemp(w.tMax) + "°C → " + bandLabel(band) + "（30°C+ 偏闷：怕热优先单层薄料，两层敞开与牛仔自动降权）");
      } else {
        reasons.push("时间窗 " + fmtTemp(w.tMin) + "~" + fmtTemp(w.tMax) + "°C → " + bandLabel(band) + "（26–29°C 干爽初夏：短袖为主，支持轻薄两层敞开叠穿）");
      }
      if (acRoom) reasons.push("已开启「全程空调房」：优先长裤与空调房体面组合（解锁西裤领带/黑靴正式方案）");
      if (noShorts) reasons.push("已开启「不穿短裤」：已排除短裤，全部选用透气薄长裤");
      if (rain) {
        reasons.push("时间窗有降水（最大概率 " + Math.round(w.precipProb || 0) + "%" + (w.storm ? "，含雷阵雨/大雨" : "") + "）→ " +
          (w.storm
            ? "夏季强降水不穿闷热外壳，改深/中色单层 + 快干防滑鞋02 + 带伞"
            : "夏季小中雨不穿闷热外壳，优先哑光皮面鞋01防踩水湿袜，同时提供快干鞋02备选 + 带伞"));
      } else {
        reasons.push("时间窗无降水 → 干爽夏季方案");
      }
    } else if (isSpringAutumn) {
      reasons.push("时间窗 " + fmtTemp(w.tMin) + "~" + fmtTemp(w.tMax) + "°C → " + bandLabel(band) + (band === "A2" ? "（卡姆登风衣 / 炭灰开衫 / 衬衫领带主场，无需保暖打底）" : "（单穿宽松衬衫为主，丹宁衬衫改敞开叠白T，常规避开羊毛西裤+重黑靴）"));
      if (coolBreezeBoost) reasons.push("已开启「早晚偏凉 / 有风」：优先保留挡风外层或长袖衬衫");
      if (noOuter) reasons.push("已开启「不穿外套」：已排除风衣/夹克/冲锋衣，切至单穿衬衫或卫衣方案");
      if (rain) reasons.push("时间窗有降水（最大概率 " + Math.round(w.precipProb || 0) + "%" + (w.storm ? "，含大雨/雷阵雨" : "") + "）→ " + (band === "A2" ? "卡姆登风衣不防水，改冲锋衣敞开/防雨靴 + 带伞" : "温暖雨天穿硬壳易闷汗，单穿衬衫 + 快干鞋/黑靴 + 带伞"));
      else reasons.push("时间窗无降水 → 干爽春秋方案");
    } else {
      if (walkWindChill) {
        var windDesc = typeof w.windMax === "number" ? ("最大风 " + fmtTemp(w.windMax) + "km/h") : "有风偏冷";
        reasons.push("步行/室外有风（" + windDesc + "，气温 " + fmtTemp(w.tMin) + "°C → 按体感 " + fmtTemp(effectiveTMin) + "°C 定档：" + bandLabel(band) + "），优先 4 层抗风或防风外层");
      } else if (purpose === "commute") {
        reasons.push("时间窗最冷 " + fmtTemp(w.tMin) + "°C → " + bandLabel(band) + "（上班骑行已配防风被，不计骑行风寒" + (autoWindy ? "；步行离开防风被时注意有风" : "") + "）");
      } else {
        reasons.push("时间窗最冷 " + fmtTemp(w.tMin) + "°C → " + bandLabel(band) + "（按室外温度评估）");
      }
      if (noDown) reasons.push("已开启「不穿羽绒服」：已排除外套06，优先 4 层抗风大衣/西装体面组合");
      if (rain) reasons.push("时间窗有降水（最大概率 " + Math.round(w.precipProb || 0) + "%" + (w.storm ? "，含大雨/暴雨" : "") + "）→ 雨天模板：冲锋衣优先，带伞");
      else reasons.push("时间窗无降水 → 干冷模板" + (mainEntry.totalUpper >= 4 ? "（上身 4 层抗风结构）" : ""));
    }

    if (span >= 5 && !isSummer) {
      reasons.push("温差 " + fmtTemp(span) + "°C（" + fmtTemp(w.tMin) + "~" + fmtTemp(w.tMax) + "°C）：" +
        (isSpringAutumn ? "早晚穿好外层或长袖，中午热了直接敞开/脱外套" : "外层按最冷时段；中午热了可敞开/脱中层"));
    }
    if (has(mainItems, "outer01") && isSpringAutumn) reasons.push("外套01 卡姆登风衣（浅卡其）：敞开作纵向画框，靠深色下装压住下半身");
    if (has(mainItems, "outer08")) reasons.push("外套08 实穿：只扣上面一粒不怎么显肚；敞开较垂");
    if (has(mainItems, "top15")) reasons.push("上装15 开衫：敞开或只扣中间 1–2 粒，不扣最下面一粒");
    if (has(mainItems, "acc01")) reasons.push("配饰01 卡其泡泡纱领带：春夏/春秋轻薄面料回归正式主场");
    if (has(mainItems, "top09")) reasons.push("上装09 砖红亚麻衬衫：B 区暖调亮色最吃白肤色红利，纯亚麻透气");
    if (has(mainItems, "top07")) reasons.push("上装07 黑色三醋酸衬衫：实穿确认出汗不贴身，深色门襟最显瘦");
    if (has(mainItems, "top16")) reasons.push("白 T 作中性背景板：前塞一角拉腰线，靠深色下装或黑鞋提供骨架");
    if (has(mainItems, "bottom01")) reasons.push("下装01 卡其休闲长裤：实穿确认最热也不热不闷，抽绳提到肚脐上 2–3cm");
    if (has(mainItems, "bottom02")) reasons.push("下装02 棕咖亚麻阔腿裤：唯一深色薄长裤，垂坠遮肉、压住浅上装");
    if (has(mainItems, "bottom12")) {
      reasons.push(bottom12NeedsTailor
        ? "酒红短裤：唯一深色短裤提供骨架（未改短盖膝前已自动降权 2 分，改短至膝上 3–5cm 后恢复满分主推）"
        : "酒红短裤：唯一深色短裤，给白T/浅上装提供骨架");
    }
    if (has(mainItems, "shoe02")) reasons.push("鞋02 越野徒步鞋：黑网面厚底增高且减轻黑靴负担，适合休闲长短裤");
    if (has(mainItems, "shoe04")) reasons.push("鞋04 已换黑鞋带；基础防泼溅（非防水膜），冬季日常通勤晴雨都穿");
    if (w.manual) reasons.push("天气为手动输入，请核对后再参考");
    else if (w.cached) reasons.push("天气为上次缓存（" + (w.fetchedAt || "时间未知") + "），请核对当前天气");
    if (fallbackNote) reasons.push(fallbackNote);
    if (mainEntry.added.length) {
      reasons.push("保暖补层：这套原先偏薄，已自动加穿薄保暖内衣；当前外套内 " + mainEntry.innerCount + " 层、上身合计 " + mainEntry.totalUpper + " 件");
    } else if (isWinter && ROTATION_PURPOSES[purpose] && mainEntry.totalUpper >= 4) {
      reasons.push("保暖层次：冷冬/有风按上身 4 层配置（打底 + 梭织衬衫挡风 + 针织/卫衣 + 外套），进商场脱外套仍体面");
    }
    if (rotationMeta.locked) {
      reasons.push("本次沿用今天已记录的主方案；点「换一套」可看其它组合，改穿后点卡片底部按钮更新记录");
    } else if (rotationMeta.previous && rotationMeta.applied && pickIndex === 0) {
      var rotLabel = outerOf(mainEntry.o) ? "外套和下装" : "上装和下装";
      reasons.push("轮换：上次记录的是「" + (rotationMeta.previous.name || "上一次出门") + "」；这次主推已同时更换" + rotLabel);
    }

    /* ---------- 今天别穿 / 注意 ---------- */
    var warnings = [];
    if (isWinter) {
      warnings.push("卡其泡泡纱领带（配饰01）冬季停用。");
      if (walkWindChill && has(mainItems, "outer03")) warnings.push("有风穿渔夫大衣：牛角扣门襟易透风，请把围巾塞进门襟内侧贴胸腹铺开封风。");
      if (walkWindChill && !hasWindproofOuter(mainEntry.o) && mainEntry.totalUpper < 4 && (band === "S" || band === "K" || band === "F")) {
        warnings.push("当前这套为 3 层全透气织物，有风步行容易吹透；建议点「换一套」选 4 层抗风组合。");
      }
      if (noDownFallback) warnings.push("0°C 以下不穿羽绒服保暖余量偏低：务必 4 层 + 围巾塞门襟封风 + 手套帽子，尽量减少室外久站。");
      if (rain) warnings.push("下装05 白牛仔雨雪不穿；鞋04 只是基础防泼溅，暴雨/积水换鞋03 + 带伞。");
      if (w.storm) warnings.push("暴雨/积水：避开积水、慢行；鞋04 换鞋03；带伞。");
      if (has(mainItems, "outer04")) warnings.push("冲锋衣防水未确认，带伞；不配西裤。");
      if (has(mainItems, "outer08")) warnings.push("外套08 不配红格纹围巾/摇粒绒/红卫衣；内搭只用纯色。");
      if (has(mainItems, "shoe04")) warnings.push("鞋04 不配米白西裤、黑西裤、灰绿羊毛裤；10°C 以上或室内换鞋03/鞋01。");
      if (has(mainItems, "top15")) warnings.push("开衫敞开或扣中间 1–2 粒，不扣最下面；绵羊毛可能略扎，里面穿衬衫。");
      if (has(mainItems, "top12")) warnings.push("摇粒绒只当内胆，米白下摆别露在腹前。");
      if (has(mainItems, "outer06")) warnings.push("羽绒服拉合前确认腹围；6°C 以上/室内脱掉。");
      if (has(mainItems, "outer03") && rain) warnings.push("渔夫大衣不防雨：带伞/尽量打车。");
      if (has(mainItems, "outer05")) warnings.push("皮夹克必须敞开；不雨雪。");
      if (band === "K" || band === "F") warnings.push("0–6°C 及以下：穿羊毛袜；鞋01 白板鞋、鞋02 越野鞋不穿；手套/围巾按主推戴齐。");
      if (band === "W") warnings.push("14–18°C：不穿加绒鞋04、不穿羽绒服。");
      if (span >= 5) warnings.push("温差 " + fmtTemp(span) + "°C：中午热了可敞开外层/脱中层。");
    } else if (isSpringAutumn) {
      if (has(mainItems, "outer01")) warnings.push("卡姆登风衣只敞开穿、不防水；不配卡其休闲裤（同色+厚薄错配）、不平米白西裤、不配卡其领带。");
      if (has(mainItems, "outer02")) warnings.push("哈林顿夹克必须敞开不拉链；绝不配下装03 深绿束脚裤（撞色）。");
      if (has(mainItems, "outer04")) warnings.push("冲锋衣防水未确认，带伞；不配西裤与深绿束脚裤。");
      if (has(mainItems, "bottom03")) warnings.push("深绿束脚裤只配低帮鞋（鞋01/鞋02），绝不配鞋03 固特异靴，也不配哈林顿夹克。");
      if (has(mainItems, "bottom06") || has(mainItems, "bottom08")) warnings.push("压挺缝线西裤绝不配鞋02 越野徒步鞋（正式度断层）；雨天白西裤不穿。");
      if (has(mainItems, "top01")) warnings.push("原色丹宁衬衫胸围 115cm，单扣自然放松腹部略微鼓，22–26°C 请敞开内搭白T穿。");
      if (has(mainItems, "top15")) warnings.push("深炭灰 V 领开衫敞开穿（或只扣中间 1–2 粒，不扣最下面），里面穿白T或衬衫防绵羊毛微扎。");
      if (has(mainItems, "shoe02")) warnings.push("鞋02 越野徒步鞋未标防水（网面进水但快干）；商场瓷砖/大理石地面注意防滑。");
      if (rain) warnings.push("春秋雨天：下装05 白牛仔、下装06 米白西裤易溅脏不穿；大雨/积水换鞋03 黑靴 + 带伞。");
      if (span >= 5) warnings.push("温差 " + fmtTemp(span) + "°C：中午热了及时脱外套或卷袖。");
    } else {
      if (band === "H") warnings.push("盛夏 33°C+ 一律单层不叠穿；牛仔裤（下装04/05）与中厚西裤（下装06/08）户外闷热不穿。");
      if (has(mainItems, "bottom12")) {
        warnings.push(bottom12NeedsTailor
          ? "酒红短裤现状盖住膝盖显腿短，务必改短 5–8cm 至膝上 3–5cm（改短前已自动降权）；不配砖红衬衫、不配黑三醋酸、绝不配靴子。"
          : "酒红短裤不配砖红衬衫（两红打架）、不配黑三醋酸、绝不配靴子。");
      }
      if (has(mainItems, "bottom09")) warnings.push("米白短裤抽绳提到肚脐上 2–3cm（收腹+离膝）；绝不配靴子；不配棕白提花衬衫。");
      if (has(mainItems, "top10")) warnings.push("棕白提花属 C 区冷浅，绝不配浅色下装（原胚苎麻/米白短裤/米白西裤），只配深色裤。");
      if (hasAny(mainItems, ["top16", "top11", "top08"])) warnings.push("T 恤 / 海魂衫记得前塞一角制造腰线，避免下摆卡在腹部。");
      if (has(mainItems, "bottom06") || has(mainItems, "bottom08")) warnings.push("压挺缝线西裤不配鞋02 越野徒步鞋；中厚西裤盛夏仅限全程空调房。");
      if (has(mainItems, "acc01") && band === "H") warnings.push("泡泡纱领带与鞋03 黑靴仅限全程空调房正式场合，户外高温请摘掉领带。");
      if (has(mainItems, "shoe02")) warnings.push("鞋02 越野徒步鞋网面透气、厚底增高；35°C 水泥地实穿留意厚中底是否捂脚，瓷砖地防滑。");
      if (rain) {
        warnings.push(has(mainItems, "shoe01")
          ? "小中雨穿鞋01 哑光皮面可防轻度泼溅不湿袜；遇雷阵雨/深积水请换快干鞋02 + 带伞。"
          : "夏季阵雨/雷阵雨突发：带伞；米白短裤、原胚苎麻、米白西裤雨天易溅脏，优先深/中色下装 + 快干鞋02（小中雨防网面进湿可选鞋01）。");
      }
      if (w.storm) warnings.push("雷阵雨/强降水：避开低洼积水，阔腿裤注意防湿，必要时打车。");
    }

    if (rotationMeta.limited) warnings.push("当前档位暂时没有同时更换两件的整套方案，已优先更换其中一件。");
    if (rotationMeta.fallbackWeather) warnings.push(expectedWeather === "rain"
      ? "这次为了轮换没有使用今日降水专属组合：带伞/打车，久户外或大雨请改穿雨天方案。"
      : "这次为增加变化采用了雨天防风/防溅方案；今天无雨也可直接穿，无需特意带伞。");
    if (w.manual) warnings.push("当前天气为手动输入（" + (w.source || "手动输入") + "），请核对。");
    else if (w.cached) warnings.push("当前天气为缓存（" + (w.fetchedAt || "时间未知") + "），请核对。");

    /* ---------- 出门检查 ---------- */
    var check = [];
    function addCheck(s) { if (s && check.indexOf(s) < 0) check.push(s); }
    if (rain) addCheck("带伞");
    if (w.storm && !isSummer) addCheck("鞋03 备用（暴雨/积水换）");
    if (band === "H" && !rain) addCheck("晴雨伞 / 防晒");
    if (walkWindChill && has(mainItems, "outer03") && has(mainItems, "acc02")) addCheck("围巾内塞封门襟");
    if (has(mainItems, "acc06")) addCheck("羊毛袜");
    if (has(mainItems, "acc05")) addCheck("手套");
    if (has(mainItems, "acc02")) addCheck("围巾");
    if (has(mainItems, "acc04")) addCheck("报童帽");
    if (has(mainItems, "acc03")) addCheck("棒球帽");
    if (has(mainItems, "acc01")) addCheck("整理泡泡纱领带");
    if (has(mainItems, "shoe04")) addCheck("回来擦鞋（白底易脏）");
    if (band === "F" && has(mainItems, "outer06")) addCheck("羽绒服拉合前确认腹围");
    if ((isSummer || isSpringAutumn) && hasAny(mainItems, ["top16", "top11", "top08"])) addCheck("上衣前塞一角拉腰线");
    if ((isSummer || isSpringAutumn) && hasAny(mainItems, ["bottom01", "bottom02", "bottom03", "bottom09"])) addCheck("抽绳提至肚脐上 2–3cm");
    if (has(mainItems, "bottom12") && bottom12NeedsTailor) addCheck("确认酒红短裤已改短至膝上");
    if (isSummer && acRoom) addCheck("空调房久坐留意肩颈");

    var weatherSummary = Object.assign({}, w, {
      weekday: w.weekday || weekdayOf(w.date),
      windy: autoWindy || manualWindy,
      walkWindChill: walkWindChill,
      effectiveTMin: effectiveTMin,
      band: band,
      bandLabel: bandLabel(band),
      season: season,
      seasonLabel: seasonLabel
    });

    return {
      purpose: purpose,
      band: band,
      bandLabel: bandLabel(band),
      season: season,
      seasonLabel: seasonLabel,
      walkWindChill: walkWindChill,
      noDown: isWinter && noDown,
      noOuter: isSpringAutumn && noOuter,
      noShorts: isSummer && noShorts,
      acRoom: isSummer && acRoom,
      pickIndex: pickIndex,
      totalCandidates: totalCandidates,
      weatherSummary: weatherSummary,
      weatherText: weatherText(weatherSummary),
      main: main,
      alt: alt,
      third: third,
      reasons: reasons,
      warnings: warnings,
      checklist: check,
      rotation: rotationMeta
    };
  }

  var api = {
    BANDS: BANDS, BAND_LABELS: BAND_LABELS,
    WINTER_BANDS: WINTER_BANDS, SPRING_AUTUMN_BANDS: SPRING_AUTUMN_BANDS, SUMMER_BANDS: SUMMER_BANDS,
    bandFromTemp: bandFromTemp, bandFromWeather: bandFromWeather, bandLabel: bandLabel,
    seasonOfBand: seasonOfBand, seasonLabelOfBand: seasonLabelOfBand,
    computeWindowStats: computeWindowStats,
    isOutfitValid: isOutfitValid,
    scoreOf: scoreOf, expand: expand,
    outerOf: outerOf, topOf: topOf, keyLayerOf: keyLayerOf, bottomOf: bottomOf,
    minInnerLayers: minInnerLayers, upperLayerCount: upperLayerCount,
    weatherText: weatherText, recommend: recommend,
    weekdayOf: weekdayOf, monthDay: monthDay, fmtTemp: fmtTemp, parseMin: parseMin
  };
  global.OutfitEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
