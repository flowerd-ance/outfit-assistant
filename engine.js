/* ============================================================
 * 穿搭助手 · engine.js（推荐引擎，无 DOM 依赖，可在 Node 中直接测试）
 * 依赖：data.js 提供 globalThis.DATA
 * ============================================================ */
(function (global) {
  "use strict";

  var BANDS = ["W", "C", "S", "K", "F"];
  var BAND_LABELS = {
    W: "14–18°C 暖冬干冷",
    C: "10–14°C 干冷",
    S: "6–10°C 标准冬",
    K: "0–6°C 冷冬",
    F: "0°C 以下 寒潮"
  };
  var RAIN_CODES = { 51: 1, 53: 1, 55: 1, 56: 1, 57: 1, 61: 1, 63: 1, 65: 1, 66: 1, 67: 1, 71: 1, 73: 1, 75: 1, 77: 1, 80: 1, 81: 1, 82: 1, 85: 1, 86: 1, 95: 1, 96: 1, 99: 1 };
  var HEAVY_CODES = { 65: 1, 67: 1, 82: 1, 95: 1, 96: 1, 99: 1 };
  var LAYER = { "外套": "外层", "打底": "打底", "上装": "中层/内搭", "下装": "下装", "鞋": "鞋", "配饰": "配饰" };
  var ORDER = { "外层": 0, "打底": 1, "中层/内搭": 2, "下装": 3, "袜子": 4, "鞋": 5, "配饰": 6 };
  var ROTATION_PURPOSES = { date: 1, casual: 1 };
  var THERMAL_TOPS = ["base01", "base03"];
  var THERMAL_BOTTOMS = ["base02", "base04"];

  function round1(x) { return Math.round(x * 10) / 10; }
  function fmtTemp(x) { return (Math.round(x * 10) / 10).toString().replace(/\.0$/, ""); }

  /* ---------- 温度档 ---------- */
  function bandFromTemp(tMin) {
    if (tMin < 0) return "F";
    if (tMin < 6) return "K";
    if (tMin < 10) return "S";
    if (tMin < 14) return "C";
    return "W";
  }
  function bandLabel(band) { return BAND_LABELS[band] || band; }

  /* ---------- 日期 / 时间工具（按本地钟点做朴素计算，不做时区转换） ---------- */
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
    var tMin = Math.min.apply(null, temps), tMax = Math.max.apply(null, temps);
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
    return {
      tMin: round1(tMin), tMax: round1(tMax),
      tDeparture: round1(tDeparture), tReturn: round1(tReturn),
      rain: rain, storm: storm, precipProb: precipProb,
      condition: pickCondition(codes)
    };
  }

  /* ---------- 模板校验 ---------- */
  function has(items, id) { return items.indexOf(id) >= 0; }
  function hasAny(items, ids) { return ids.some(function (id) { return items.indexOf(id) >= 0; }); }

  function isOutfitValid(o, data) {
    var items = o.items || [];
    var byId = {};
    (data.items || []).forEach(function (it) { byId[it.id] = it; });
    // 不允许待买 / 不存在
    for (var i = 0; i < items.length; i++) {
      var it = byId[items[i]];
      if (!it || it.status === "pending" || it.status === "retired") return false;
    }
    // 鞋04 不配 下装06/08、不配 上装02+领带
    if (has(items, "shoe04") && (has(items, "bottom06") || has(items, "bottom08"))) return false;
    if (has(items, "shoe04") && has(items, "top02") && has(items, "acc01")) return false;
    // 外套08 不配 红格纹围巾 / 摇粒绒 / 红卫衣
    if (has(items, "outer08") && (has(items, "acc02") || has(items, "top12") || has(items, "top04"))) return false;
    // 冲锋衣不配 领带 / 米白西裤 / 黑西裤
    if (has(items, "outer04") && (has(items, "acc01") || has(items, "bottom06") || has(items, "bottom08"))) return false;
    // 摇粒绒不配正式西裤
    if (has(items, "top12") && (has(items, "bottom06") || has(items, "bottom08"))) return false;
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
  function outerOf(o) {
    var it = (o.items || []).find(function (id) { return id.indexOf("outer") === 0; });
    return it || "";
  }
  function bottomOf(o) {
    var it = (o.items || []).find(function (id) { return id.indexOf("bottom") === 0; });
    return it || "";
  }

  /* ---------- 保暖层次 ---------- */
  function minInnerLayers(band, purpose) {
    if (band === "W") return 1;
    if (ROTATION_PURPOSES[purpose] && (band === "K" || band === "F")) return 3;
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
    var minimum = minInnerLayers(band, purpose);
    var inner = copy.items.filter(function (id) {
      var it = byId[id];
      return THERMAL_TOPS.indexOf(id) >= 0 || !!(it && it.category === "上装");
    });
    var added = [];
    if (inner.length < minimum && !hasAny(copy.items, THERMAL_TOPS) && hasAny(copy.items, ["base01", "base02", "base03", "base04"]) === false) {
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
    return {
      o: copy,
      order: data.outfits.indexOf(o),
      minimumInner: minimum,
      innerCount: inner.length,
      totalUpper: inner.length + (outerOf(copy) ? 1 : 0),
      added: added,
      short: inner.length < minimum
    };
  }

  function candidateScore(x, purpose, band) {
    var primary = scoreOf(x.o, purpose, band);
    if (primary > 0 || !ROTATION_PURPOSES[purpose]) return primary;
    return scoreOf(x.o, purpose === "date" ? "casual" : "date", band);
  }

  function rotatedAwayFrom(x, previous) {
    if (!previous) return false;
    return outerOf(x.o) !== previous.outer && bottomOf(x.o) !== previous.bottom;
  }

  function samePreparedItems(a, b) {
    return sameItems(a.o, b.o);
  }

  function isBlackDown(o) { return outerOf(o) === "outer06"; }

  function layerTip(x) {
    if (!x) return "";
    if (x.added.length) {
      return "保暖补层：已加穿薄保暖内衣，外套内共 " + x.innerCount + " 层、上身合计 " + x.totalUpper + " 件。";
    }
    if (x.innerCount >= 3) {
      return "保暖层次：外套内共 " + x.innerCount + " 层、上身合计 " + x.totalUpper + " 件；进室内可先脱开衫或敞开外层。";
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
        return outerOf(x.o) === outerOf(picked.o) && bottomOf(x.o) === bottomOf(picked.o);
      });
    });
    if (uniquePairs.length) list = uniquePairs;
    // 已经有一套黑羽绒时，其余两套优先换成其它外套。
    if (chosen.some(function (x) { return isBlackDown(x.o); })) {
      var nonDown = list.filter(function (x) { return !isBlackDown(x.o); });
      if (nonDown.length) list = nonDown;
    }
    var exact = list.filter(function (x) { return x.o.weather === expectedWeather; });
    if (exact.length) list = exact;
    if (previous) {
      var notPreviousPair = list.filter(function (x) {
        return !(outerOf(x.o) === previous.outer && bottomOf(x.o) === previous.bottom);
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
      var outerUses = chosen.filter(function (picked) { return outerOf(picked.o) === outerOf(x.o); }).length;
      var bottomUses = chosen.filter(function (picked) { return bottomOf(picked.o) === bottomOf(x.o); }).length;
      var fresh = (outerUses ? 0 : 2) + (bottomUses ? 0 : 1);
      return [-fresh, outerUses, bottomUses, -x.score, x.order];
    }
    list.sort(function (a, b) {
      var ra = diversityRank(a), rb = diversityRank(b);
      for (var i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
      return 0;
    });
    return list[0] || null;
  }

  function expand(o, data) {
    var byId = {};
    (data.items || []).forEach(function (it) { byId[it.id] = it; });
    var items = (o.items || []).map(function (id, idx) {
      var it = byId[id] || { id: id, code: id, name: id, category: "配饰", img: null, wear: "" };
      var layer = (id === "acc06") ? "袜子" : (LAYER[it.category] || "配饰");
      return {
        id: it.id, code: it.code, name: it.name, category: it.category, img: it.img || null,
        layer: layer, note: (o.notes && o.notes[id]) || it.wear || "",
        _idx: idx
      };
    });
    items.sort(function (a, b) {
      var oa = ORDER[a.layer] != null ? ORDER[a.layer] : 9;
      var ob = ORDER[b.layer] != null ? ORDER[b.layer] : 9;
      return oa - ob || a._idx - b._idx;
    });
    items.forEach(function (x) { delete x._idx; });
    return { id: o.id, name: o.name, weather: o.weather, tips: (o.tips || []).slice(), items: items };
  }

  /* ---------- 天气摘要文本（固定放在回答最上方） ---------- */
  function weatherText(ws) {
    var src = ws.source || "Open-Meteo";
    var time = ws.fetchedAt ? " · " + ws.fetchedAt + " 获取" : "";
    var dep = (ws.departTime ? ws.departTime + " " : "") + fmtTemp(ws.tDeparture) + "°C";
    var ret = (ws.returnTime ? ws.returnTime + " " : "") + fmtTemp(ws.tReturn) + "°C";
    return (ws.city || "杭州") + " · " + monthDay(ws.date) + " " + (ws.weekday || weekdayOf(ws.date)) +
      " · " + (ws.condition || "—") + " · 出门 " + dep + " → 回来 " + ret +
      " · 期间 " + fmtTemp(ws.tMin) + "~" + fmtTemp(ws.tMax) + "°C" +
      " · 降水概率 " + Math.round(ws.precipProb || 0) + "% · " + src + time;
  }

  /* ---------- 推荐主函数 ---------- */
  function recommend(opts) {
    opts = opts || {};
    var data = opts.data || global.DATA;
    if (!data || !Array.isArray(data.outfits)) throw new Error("DATA 未加载");
    var purpose = opts.purpose || "commute";
    var w = Object.assign({ city: data.meta.city, weekday: "" }, opts.weather || {});
    if (typeof w.tMin !== "number") throw new Error("weather.tMin 缺失");
    if (!w.weekday) w.weekday = weekdayOf(w.date);
    var band = bandFromTemp(w.tMin);
    var rain = !!w.rain;

    // 1) 候选池：天气 × 档位 × 有效模板 × 保暖层数
    var expectedWeather = rain ? "rain" : "dry";
    var ordered = function (a, b) {
      return Number(b.primaryPurpose) - Number(a.primaryPurpose) || b.score - a.score || a.order - b.order;
    };
    var withScores = function (o) {
      var x = prepareCandidate(o, data, band, purpose);
      x.primaryPurpose = scoreOf(o, purpose, band) > 0;
      x.score = candidateScore(x, purpose, band);
      return x;
    };
    var bandPool = data.outfits.filter(function (o) {
      return o.bands.indexOf(band) >= 0 && isOutfitValid(o, data);
    }).map(withScores).filter(function (x) { return x.score > 0; });
    var richBandPool = bandPool.filter(function (x) { return !x.short; }).sort(ordered);
    var rotationPool = richBandPool.length ? richBandPool : bandPool.slice().sort(ordered);
    var exactPool = rotationPool.filter(function (x) { return x.o.weather === expectedWeather; });
    var allExact = data.outfits.filter(function (o) {
      return o.weather === expectedWeather && o.bands.indexOf(band) >= 0 && isOutfitValid(o, data);
    }).map(withScores);
    var scored = exactPool.slice();
    var previous = opts.previous && opts.previous.outer && opts.previous.bottom ? opts.previous : null;
    var rotationMeta = { previous: previous, applied: false, fallbackWeather: false, limited: false, locked: false };

    var mainEntry = null, altEntry = null, thirdEntry = null;
    if (purpose === "formal" && rain) {
      mainEntry = scored.find(function (x) { return x.o.purposes && x.o.purposes.formal; }) || scored[0] || null;
      var others = allExact.filter(function (x) {
        return !(x.o.purposes && x.o.purposes.formal) && (!mainEntry || !samePreparedItems(x, mainEntry));
      }).map(function (x) {
        return Object.assign({}, x, { score: scoreOf(x.o, "commute", band) || 1 });
      }).sort(ordered);
      altEntry = others[0] || null;
    } else if (ROTATION_PURPOSES[purpose]) {
      if (opts.lockedId) {
        mainEntry = exactPool.find(function (x) { return x.o.id === opts.lockedId; });
        if (mainEntry) rotationMeta.locked = true;
      }
      if (!mainEntry && previous) {
        var strictExact = exactPool.filter(function (x) { return rotatedAwayFrom(x, previous); });
        var strictAny = rotationPool.filter(function (x) { return rotatedAwayFrom(x, previous); });
        if (strictExact.length) {
          mainEntry = strictExact[0];
        } else if (strictAny.length) {
          mainEntry = strictAny[0];
          rotationMeta.fallbackWeather = mainEntry.o.weather !== expectedWeather;
        } else {
          var outerChanged = exactPool.find(function (x) { return outerOf(x.o) !== previous.outer; });
          var bottomChanged = exactPool.find(function (x) { return bottomOf(x.o) !== previous.bottom; });
          mainEntry = outerChanged || bottomChanged || null;
          rotationMeta.limited = !!mainEntry;
        }
      }
      if (!mainEntry) mainEntry = scored[0] || rotationPool[0] || null;
      if (mainEntry && previous) rotationMeta.applied = rotatedAwayFrom(mainEntry, previous);

      var pickedEntries = mainEntry ? [mainEntry] : [];
      altEntry = chooseAdditional(pickedEntries, rotationPool, previous, expectedWeather, !!previous);
      if (altEntry) pickedEntries.push(altEntry);
      thirdEntry = chooseAdditional(pickedEntries, rotationPool, previous, expectedWeather, false);
    } else if (scored.length) {
      mainEntry = scored[0];
      altEntry = scored.find(function (x) { return !samePreparedItems(x, mainEntry); }) || null;
    }

    // 2) 兜底：该档位无专属模板 → 取同天气下最接近的模板（并提示）
    var fallbackNote = "";
    if (!mainEntry) {
      var any = data.outfits.filter(function (o) {
        return o.weather === expectedWeather && isOutfitValid(o, data) && scoreOf(o, purpose, band) > 0;
      }).map(withScores).sort(ordered);
      if (!any.length) {
        any = data.outfits.filter(function (o) { return o.weather === expectedWeather && isOutfitValid(o, data); })
          .map(withScores).sort(ordered);
      }
      if (!any.length) return { error: "no_outfit", weatherSummary: w };
      mainEntry = any[0];
      altEntry = any.slice(1).find(function (x) { return !samePreparedItems(x, mainEntry); }) || null;
      fallbackNote = "当前条件没有专属模板，已按最接近的搭配参考。";
    }
    if (ROTATION_PURPOSES[purpose] && mainEntry) {
      var filled = [mainEntry];
      if (altEntry) filled.push(altEntry);
      if (!altEntry) altEntry = chooseAdditional(filled, rotationPool, previous, expectedWeather, !!previous);
      if (altEntry && filled.indexOf(altEntry) < 0) filled.push(altEntry);
      if (!thirdEntry) thirdEntry = chooseAdditional(filled, rotationPool, previous, expectedWeather, false);
    }

    function decorate(x) {
      if (!x) return null;
      var out = expand(x.o, data);
      var tip = layerTip(x);
      if (tip) out.tips.push(tip);
      if (ROTATION_PURPOSES[purpose] && outerOf(x.o) === "outer03" && (band === "K" || band === "F")) {
        out.tips.push(band === "F"
          ? "非羽绒轮换备选：渔夫大衣防风较弱，0°C 以下只适合短时户外；风大或久待优先羽绒备选。"
          : "渔夫大衣防风较弱；风大或久待优先羽绒备选，围巾尽量贴紧领口。");
      }
      if (ROTATION_PURPOSES[purpose] && x.o.weather !== expectedWeather) {
        out.tips.push(expectedWeather === "rain"
          ? "今天有雨，这套为轮换用了非雨天专属外层：务必带伞/打车，久户外或大雨时选回雨天方案。"
          : "这套是雨天防风外壳，今天无雨时可作为防风外层，无需因这套特意带伞。");
      }
      out.layerPlan = { inner: x.innerCount, totalUpper: x.totalUpper, minimumInner: x.minimumInner, added: x.added.slice() };
      return out;
    }

    var main = decorate(mainEntry);
    var alt = decorate(altEntry);
    var third = decorate(thirdEntry);
    var mainItems = mainEntry.o.items;

    /* ---------- 理由 ---------- */
    var reasons = [];
    reasons.push("时间窗最冷 " + fmtTemp(w.tMin) + "°C → " + bandLabel(band) + "（按室外温度；骑行防风被已配置，不计风寒）");
    if (rain) {
      reasons.push("时间窗有降水（最大概率 " + Math.round(w.precipProb || 0) + "%" + (w.storm ? "，含大雨/暴雨" : "") + "）→ 雨天模板：冲锋衣优先，带伞");
    } else {
      reasons.push("时间窗无降水 → 干冷模板");
    }
    var span = (w.tMax - w.tMin);
    if (span >= 5) reasons.push("温差 " + fmtTemp(span) + "°C（" + fmtTemp(w.tMin) + "~" + fmtTemp(w.tMax) + "°C）：外层按最冷时段；中午热了可敞开/脱中层");
    if (w.tMin >= 18) reasons.push("最冷 " + fmtTemp(w.tMin) + "°C 已超出冬季方案上限（18°C）：按最薄组合参考，建议减层");
    if (has(mainItems, "outer08")) reasons.push("外套08 实穿：只扣上面一粒不怎么显肚；敞开较垂");
    if (has(mainItems, "top15")) reasons.push("上装15 开衫：敞开或只扣中间 1–2 粒，不扣最下面一粒");
    if (has(mainItems, "shoe04")) reasons.push("鞋04 已换黑鞋带；基础防泼溅（非防水膜），日常通勤晴雨都穿");
    if (w.manual) reasons.push("天气为手动输入，请核对后再参考");
    else if (w.cached) reasons.push("天气为上次缓存（" + (w.fetchedAt || "时间未知") + "），请核对当前天气");
    if (fallbackNote) reasons.push(fallbackNote);
    if (mainEntry.added.length) {
      reasons.push("保暖补层：这套原先偏薄，已自动加穿薄保暖内衣；当前外套内 " + mainEntry.innerCount + " 层、上身合计 " + mainEntry.totalUpper + " 件");
    } else if (ROTATION_PURPOSES[purpose] && mainEntry.innerCount >= 3) {
      reasons.push("保暖层次：最冷时段按外套内 3 层配置（打底 + 中层 + 羊毛衫/开衫），当前上身合计 " + mainEntry.totalUpper + " 件");
    }
    if (rotationMeta.locked) {
      reasons.push("本次沿用今天已经确定并记录的主方案；实际改穿另一套时，点卡片底部按钮更新记录");
    } else if (rotationMeta.previous && rotationMeta.applied) {
      reasons.push("轮换：上次记录的是「" + (rotationMeta.previous.name || "上一次出门") + "」；这次主推已同时更换外套和下装");
    }

    /* ---------- 今天别穿 / 注意 ---------- */
    var warnings = [];
    warnings.push("待买的外套07 米色西装不穿。");
    if (rain) warnings.push("下装05 白牛仔雨雪不穿；鞋04 只是基础防泼溅，暴雨/积水换鞋03 + 带伞。");
    if (w.storm) warnings.push("暴雨/积水：避开积水、慢行；鞋04 换鞋03；带伞。");
    if (has(mainItems, "outer04")) warnings.push("冲锋衣防水未确认，带伞；不配领带/西裤。");
    if (has(mainItems, "outer08")) warnings.push("外套08 不配红格纹围巾/摇粒绒/红卫衣；内搭只用纯色。");
    if (has(mainItems, "shoe04")) warnings.push("鞋04 不配米白/黑西裤、不配蓝条纹衬衫+领带；10°C 以上或室内换鞋03/鞋01。");
    if (has(mainItems, "top15")) warnings.push("开衫敞开或扣中间 1–2 粒，不扣最下面；绵羊毛可能略扎，里面穿衬衫。");
    if (has(mainItems, "top12")) warnings.push("摇粒绒只当内胆，米白下摆别露在腹前。");
    if (has(mainItems, "outer06")) warnings.push("羽绒服拉合前确认腹围；6°C 以上/室内脱掉。");
    if (has(mainItems, "outer03") && rain) warnings.push("渔夫大衣不防雨：带伞/尽量打车。");
    if (has(mainItems, "outer05")) warnings.push("皮夹克必须敞开；不雨雪。");
    if (band === "K" || band === "F") warnings.push("0–6°C 及以下：穿羊毛袜；鞋01 白板鞋不穿；手套/围巾需要时按主推加。");
    if (band === "W") warnings.push("10°C 以上：不穿加绒鞋04、不穿羽绒服。");
    if (span >= 5) warnings.push("温差 " + fmtTemp(span) + "°C：中午热了可敞开外层/脱中层。");
    if (w.tMin >= 18) warnings.push("超出冬季方案温度上限（18°C）：尽量减层。");
    if (rotationMeta.limited) warnings.push("衣柜里暂时没有同时更换外套和下装的整套方案，已优先更换其中一件；请按卡片提示补充一件外层。");
    if (rotationMeta.fallbackWeather) warnings.push(expectedWeather === "rain"
      ? "这次为了轮换外套，没有使用今日降水专属外层：带伞/打车，长时间户外请改穿备选。"
      : "这次为增加变化采用了雨天防风外壳；今天无雨，可把它当防风外层，无需因这套特意带伞。");
    if (w.manual) warnings.push("当前天气为手动输入（" + (w.source || "手动输入") + "），请核对。");
    else if (w.cached) warnings.push("当前天气为缓存（" + (w.fetchedAt || "时间未知") + "），请核对。");

    /* ---------- 出门检查 ---------- */
    var check = [];
    function addCheck(s) { if (s && check.indexOf(s) < 0) check.push(s); }
    if (rain) addCheck("带伞");
    if (w.storm) addCheck("鞋03 备用（暴雨/积水换）");
    if (has(mainItems, "acc06")) addCheck("羊毛袜");
    if (has(mainItems, "acc05")) addCheck("手套");
    if (has(mainItems, "acc02")) addCheck("围巾");
    if (has(mainItems, "acc04")) addCheck("报童帽");
    if (has(mainItems, "acc03")) addCheck("棒球帽");
    if (has(mainItems, "acc01")) addCheck("领带");
    if (has(mainItems, "shoe04")) addCheck("回来擦鞋（白底易脏）");
    if (band === "F") addCheck("羽绒服拉合前确认腹围");
    if (w.tMin >= 18) addCheck("尽量减层（超出冬季方案）");

    var weatherSummary = Object.assign({}, w, {
      weekday: w.weekday || weekdayOf(w.date),
      band: band,
      bandLabel: bandLabel(band)
    });

    return {
      purpose: purpose,
      band: band,
      bandLabel: bandLabel(band),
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
    bandFromTemp: bandFromTemp, bandLabel: bandLabel,
    computeWindowStats: computeWindowStats,
    isOutfitValid: isOutfitValid,
    scoreOf: scoreOf, expand: expand,
    outerOf: outerOf, bottomOf: bottomOf, minInnerLayers: minInnerLayers,
    weatherText: weatherText, recommend: recommend,
    weekdayOf: weekdayOf, monthDay: monthDay, fmtTemp: fmtTemp, parseMin: parseMin
  };
  global.OutfitEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
