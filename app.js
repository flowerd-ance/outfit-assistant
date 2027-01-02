/* ============================================================
 * 穿搭助手 · app.js（四季 v1.0：全季节自动分档 + 快照天气 + 轮换记忆 + 换一套 + 季节快捷微调 + 安装引导）
 * 依赖：data.js（DATA）、engine.js（OutfitEngine）
 * ============================================================ */
(function () {
  "use strict";
  var DATA = window.DATA, E = window.OutfitEngine;
  var $ = function (id) { return document.getElementById(id); };
  var RAW_KEY = "outfit_raw_v1";
  var HISTORY_KEY = "outfit_wear_history_v1";
  var PLAN_KEY = "outfit_wear_plan_v1";
  var SOCIAL_KEY = "social";
  var PURPOSE_PRIORITY = ["formal", "date", "casual", "commute", "errand"];
  var SEASON_LABELS = { winter: "冬季", spring_autumn: "春秋", summer: "夏季" };
  var weatherReqId = 0, weatherCtrl = null, installPrompt = null;

  if (!DATA || !E) {
    document.body.innerHTML = "<p style='padding:24px'>数据或引擎加载失败，请刷新。</p>";
    return;
  }

  var initDate = todayCN();
  var initWeekday = E.weekdayOf(initDate);
  var isWeekend = initWeekday === "周六" || initWeekday === "周日";

  var state = {
    purpose: isWeekend ? "casual" : "commute",
    date: initDate,
    depart: isWeekend ? "10:00" : "08:30",
    ret: "18:00",
    windy: false,
    noDown: false,
    noOuter: false,
    acRoom: false,
    noShorts: false,
    pickIndex: 0,
    raw: null,             // { hourly, fetchedAt, fetchedAtMs }
    cached: false,         // 是否使用缓存
    fetchError: "",
    manual: null,          // { tMin, tMax, condition, rain, storm, manualWindy, fetchedAt }
    weather: null,         // 当前时间窗的天气对象（给 engine）
    weatherMsg: "",
    result: null,
    closetSeason: "all",
    closetCat: "全部"
  };

  /* ---------------- 小工具 ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }
  function todayCN() {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    } catch (e) {
      var d = new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }
  }
  function hhmmNow() {
    try {
      var parts = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, hour: "2-digit", minute: "2-digit" }).formatToParts(new Date());
      var h = "00", m = "00";
      parts.forEach(function (p) { if (p.type === "hour") h = p.value; if (p.type === "minute") m = p.value; });
      return pad2(parseInt(h, 10) % 24) + ":" + pad2(m);
    } catch (e) { var d = new Date(); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function fetchedAtLabel(ms, fallback) {
    if (!Number.isFinite(ms)) return fallback || "";
    try {
      var d = new Date(ms);
      var parts = new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(d);
      var v = {};
      parts.forEach(function (p) { v[p.type] = p.value; });
      return v.month + "-" + v.day + " " + pad2(parseInt(v.hour, 10) % 24) + ":" + v.minute;
    } catch (e) {
      return fallback || "";
    }
  }
  function addDays(dateStr, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    if (!m) return dateStr;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }
  function readStore(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; }
    catch (e) { return fallback; }
  }
  function writeStore(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function isRotationPurpose(purpose) { return purpose === "date" || purpose === "casual"; }
  function storedHistory() { return readStore(HISTORY_KEY, {}); }
  function storedPlans() { return readStore(PLAN_KEY, {}); }
  function historyFor(purpose, history) {
    if (history[SOCIAL_KEY]) return history[SOCIAL_KEY];
    if (history[purpose]) return history[purpose];
    if (!DATA.rotationSeed) return null;
    return DATA.rotationSeed[SOCIAL_KEY] || DATA.rotationSeed[purpose] || null;
  }
  function confirmedFor(purpose, date, outfitId) {
    var history = storedHistory();
    var stored = history[SOCIAL_KEY] || history[purpose];
    var seed = DATA.rotationSeed && (DATA.rotationSeed[SOCIAL_KEY] || DATA.rotationSeed[purpose]);
    var record = stored || seed || null;
    return !!(record && record.date === date && record.outfitId === outfitId);
  }
  function weatherIcon(cond, rain) {
    if (/雷/.test(cond)) return "⛈️";
    if (rain || /雨/.test(cond)) return "🌧️";
    if (/雪/.test(cond)) return "❄️";
    if (/阴|雾/.test(cond)) return "☁️";
    if (/多云/.test(cond)) return "⛅";
    if (/少云/.test(cond)) return "🌤️";
    return "☀️";
  }
  function loadRawCache() {
    try {
      var s = localStorage.getItem(RAW_KEY);
      if (!s) return null;
      var o = JSON.parse(s);
      if (!o || !o.hourly || !o.hourly.time) return null;
      return o;
    } catch (e) { return null; }
  }

  function currentBand() {
    if (!state.weather) return "S";
    return E.bandFromWeather(state.weather, state.weather.tMin);
  }
  function currentSeason() {
    return E.seasonOfBand(currentBand());
  }

  /* ---------------- 天气 ---------------- */
  function directWeatherUrl() {
    return "https://api.open-meteo.com/v1/forecast?latitude=" + encodeURIComponent(DATA.meta.lat) +
      "&longitude=" + encodeURIComponent(DATA.meta.lon) +
      "&hourly=temperature_2m,apparent_temperature,wind_speed_10m,precipitation_probability,precipitation,weather_code&timezone=" +
      encodeURIComponent(DATA.meta.timezone) + "&forecast_days=4";
  }

  function isStaticSnapshotUrl(url) {
    return /\.json(\?|$)/i.test(String(url || ""));
  }

  function gatewayWeatherUrl() {
    var base = String(DATA.meta.weatherGatewayUrl || "").trim();
    if (!base) return "";
    if (isStaticSnapshotUrl(base)) {
      return base + (base.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now();
    }
    var query = "lat=" + encodeURIComponent(DATA.meta.lat) + "&lon=" + encodeURIComponent(DATA.meta.lon) +
      "&date=" + encodeURIComponent(state.date) + "&depart=" + encodeURIComponent(state.depart) +
      "&return=" + encodeURIComponent(state.ret);
    return base + (base.indexOf("?") >= 0 ? "&" : "?") + query;
  }

  function weatherSources() {
    var sources = [];
    var gateway = gatewayWeatherUrl();
    if (gateway) {
      sources.push({
        kind: "gateway", label: isStaticSnapshotUrl(gateway) ? "天气快照" : "天气网关", url: gateway,
        timeout: Number(DATA.meta.weatherGatewayTimeoutMs) || 5000
      });
    }
    sources.push({ kind: "open-meteo", label: "Open-Meteo", url: directWeatherUrl(), timeout: 8000 });
    return sources;
  }

  function saveWeatherPayload(json, source) {
    if (!json || !json.hourly || !Array.isArray(json.hourly.time) || !json.hourly.time.length) {
      throw new Error("数据格式错误");
    }
    var fetchedAtMs = Number(json.fetchedAtMs);
    if (!Number.isFinite(fetchedAtMs)) fetchedAtMs = Date.now();
    var sourceLabel = json.sourceLabel || (source.kind === "gateway" ? "天气网关" : "Open-Meteo");
    state.raw = {
      hourly: json.hourly,
      fetchedAt: fetchedAtLabel(fetchedAtMs, hhmmNow()),
      fetchedAtMs: fetchedAtMs,
      source: json.source || (source.kind === "gateway" ? "gateway" : "open-meteo"),
      sourceLabel: sourceLabel,
      sourceUrl: json.attribution || (source.kind === "open-meteo" ? "https://open-meteo.com/" : "")
    };
    state.cached = !!json.cached;
    state.fetchError = "";
    try { localStorage.setItem(RAW_KEY, JSON.stringify(state.raw)); } catch (e) {}
  }

  function fetchWeather(showLoading) {
    if (showLoading) $("weatherCard").innerHTML = '<div class="weather-loading">正在获取杭州天气…</div>';
    if (weatherCtrl) weatherCtrl.abort();
    var reqId = ++weatherReqId;
    var sources = weatherSources();
    var errors = [];

    function useLocalCache() {
      if (!state.raw) {
        var cached = loadRawCache();
        if (cached) { state.raw = cached; state.cached = true; }
      } else {
        state.cached = true;
      }
      state.fetchError = errors.join("；");
      updateWeather();
      return false;
    }

    function trySource(index) {
      if (reqId !== weatherReqId) return Promise.resolve("stale");
      if (index >= sources.length) return Promise.resolve(useLocalCache());
      var source = sources[index];
      var ctrl = new AbortController();
      weatherCtrl = ctrl;
      var timer = setTimeout(function () { ctrl.abort(); }, source.timeout);
      return fetch(source.url, { signal: ctrl.signal, cache: "no-store" })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (json) {
          clearTimeout(timer);
          if (reqId !== weatherReqId) return "stale";
          if (source.kind === "gateway") {
            var snapshotMs = Number(json && (json.generatedAtMs || json.fetchedAtMs));
            var maxAgeMs = (Number(DATA.meta.weatherSnapshotMaxAgeMinutes) || 75) * 60 * 1000;
            if (Number.isFinite(snapshotMs) && Date.now() - snapshotMs > maxAgeMs) {
              throw new Error("快照已超过 " + Math.round(maxAgeMs / 60000) + " 分钟未更新");
            }
          }
          saveWeatherPayload(json, source);
          weatherCtrl = null;
          if (!state.manual) updateWeather();
          return true;
        })
        .catch(function (err) {
          clearTimeout(timer);
          if (reqId !== weatherReqId) return "stale";
          weatherCtrl = null;
          var reason = (err && err.name === "AbortError") ? "请求超时" :
            (err && err.message ? err.message : "网络错误");
          errors.push(source.label + " " + reason);
          return trySource(index + 1);
        });
    }

    return trySource(0);
  }

  function computeWeather() {
    state.weather = null;
    state.weatherMsg = "";
    if (state.manual) {
      var m = state.manual;
      state.weather = {
        city: "杭州", date: state.date, weekday: E.weekdayOf(state.date), condition: m.condition,
        tMin: m.tMin, tMax: m.tMax, tDeparture: m.tMin, tReturn: m.tMax,
        tApparentMin: null, tApparentMax: null, windMax: null,
        windy: !!m.manualWindy, manualWindy: !!m.manualWindy,
        rain: m.rain, storm: m.storm, precipProb: m.rain ? (m.storm ? 90 : 60) : 0,
        source: "手动输入", fetchedAt: m.fetchedAt, manual: true, cached: false,
        departTime: state.depart, returnTime: state.ret
      };
      return;
    }
    if (!state.raw) { state.weatherMsg = "天气获取失败" + (state.fetchError ? "（" + state.fetchError + "）" : "") + "：点「重试」或「手动改天气」。"; return; }
    var stats = E.computeWindowStats(state.raw.hourly, state.date + "T" + state.depart, state.date + "T" + state.ret);
    if (!stats) { state.weatherMsg = "所选日期超出预报范围（今天起 3 天），可点「手动改天气」输入。"; return; }
    state.weather = {
      city: "杭州", date: state.date, weekday: E.weekdayOf(state.date), condition: stats.condition,
      tMin: stats.tMin, tMax: stats.tMax, tDeparture: stats.tDeparture, tReturn: stats.tReturn,
      tApparentMin: stats.tApparentMin, tApparentMax: stats.tApparentMax,
      windMax: stats.windMax, windy: stats.windy,
      rain: stats.rain, storm: stats.storm, precipProb: stats.precipProb,
      source: state.cached ? "上次缓存 · " + (state.raw.sourceLabel || "Open-Meteo") : (state.raw.sourceLabel || "Open-Meteo"),
      sourceUrl: state.raw.sourceUrl || "", fetchedAt: fetchedAtLabel(state.raw.fetchedAtMs, state.raw.fetchedAt),
      manual: false, cached: !!state.cached, departTime: state.depart, returnTime: state.ret
    };
  }

  function updateBrandSub() {
    var sub = $("brandSub");
    if (!sub) return;
    if (!state.weather) { sub.textContent = "杭州 · 四季"; return; }
    var b = currentBand();
    sub.textContent = "杭州 · " + E.seasonLabelOfBand(b);
  }

  function renderWeatherCard() {
    var card = $("weatherCard");
    var w = state.weather;
    updateBrandSub();
    if (w) {
      var band = currentBand();
      var season = E.seasonOfBand(band);
      var badgeCls = w.manual ? " manual" : (w.cached ? " cached" : "");
      var sourceHtml = esc(w.source);
      if (w.sourceUrl) {
        sourceHtml = '<a class="source-link" href="' + esc(w.sourceUrl) + '" target="_blank" rel="noopener">' + sourceHtml + "</a>";
      }
      var extraInfo = "";
      if (season === "summer") {
        if (typeof w.tApparentMax === "number") extraInfo += " · 最高体感 " + esc(E.fmtTemp(w.tApparentMax)) + "°C";
      } else {
        if (typeof w.tApparentMin === "number") extraInfo += " · 体感 " + esc(E.fmtTemp(w.tApparentMin)) + "°C";
        if (typeof w.windMax === "number") extraInfo += " · 最大风 " + esc(E.fmtTemp(w.windMax)) + "km/h";
      }
      var statusBadge = "";
      if (band === "H") {
        statusBadge = '<span class="w-badge hot">🔥 盛夏单层</span>';
      } else if (band === "M") {
        statusBadge = '<span class="w-badge mild">☀️ 初夏 / 夏末</span>';
      } else if (season === "spring_autumn") {
        var span = (w.tMax - w.tMin);
        statusBadge = span >= 6
          ? '<span class="w-badge mild">🌤️ 温差偏大</span>'
          : '<span class="w-badge mild">🍂 ' + esc(E.bandLabel(band)) + "</span>";
      } else if (w.windy || state.windy) {
        statusBadge = '<span class="w-badge windy">💨 有风注意</span>';
      }
      card.innerHTML =
        '<div class="w-head">' +
          '<div class="w-icon">' + weatherIcon(w.condition, w.rain) + "</div>" +
          '<div class="w-main">' +
            '<div class="w-city">杭州 · 今日天气（' + esc(E.monthDay(w.date) + " " + w.weekday + " · " + E.seasonLabelOfBand(band)) + "）</div>" +
            '<div class="w-cond-temp">' + esc(w.condition) + " · 出门 " + esc(w.departTime) + ' <span class="temp">' + esc(E.fmtTemp(w.tDeparture)) + "°C</span> → 回来 " + esc(w.returnTime) + ' <span class="temp">' + esc(E.fmtTemp(w.tReturn)) + "°C</span></div>" +
            '<div class="w-detail">期间 ' + esc(E.fmtTemp(w.tMin)) + "~" + esc(E.fmtTemp(w.tMax)) + "°C" + extraInfo + " · 降水概率 " + Math.round(w.precipProb || 0) + "%" + (w.storm ? " · 有暴雨/雷阵雨" : "") + "</div>" +
            '<div class="w-meta"><span class="w-badge' + badgeCls + '">' + sourceHtml + "</span>" + statusBadge + "<span>" + esc(w.fetchedAt || "") + " 获取</span><span>· 供核对</span></div>" +
          "</div>" +
        "</div>" +
        '<div class="w-actions"><button type="button" data-wact="refresh">刷新天气</button><button type="button" data-wact="manual">天气不对？改天气</button></div>';
    } else {
      card.innerHTML =
        '<div class="w-error">' + esc(state.weatherMsg || "天气获取失败：点「重试」或「手动改天气」。") + "</div>" +
        '<div class="w-actions"><button type="button" data-wact="refresh">重试</button><button type="button" data-wact="manual">手动改天气</button></div>';
    }
  }

  function bindWeatherCard() {
    var card = $("weatherCard");
    card.querySelectorAll("[data-wact]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-wact");
        if (act === "refresh") {
          state.manual = null;
          fetchWeather(true).then(function () { if (state.weather) runRecommend(false); });
        } else if (act === "manual") openManual();
      });
    });
  }

  function updateWeather() {
    computeWeather();
    renderWeatherCard();
    bindWeatherCard();
    renderToggles();
    if (state.weather) {
      runRecommend(false);
    } else {
      state.result = null;
      $("result").innerHTML = "";
    }
  }

  /* ---------------- 推荐与渲染 ---------------- */
  function runRecommend(scroll) {
    computeWeather();
    renderWeatherCard();
    bindWeatherCard();
    renderToggles();
    if (!state.weather) {
      state.result = null;
      $("result").innerHTML = '<div class="card empty-box">' + esc(state.weatherMsg || "还没拿到天气：请先刷新天气或手动改天气。") + "</div>";
      return;
    }
    var rotationPurpose = isRotationPurpose(state.purpose);
    var recommendOpts = {
      purpose: state.purpose,
      weather: state.weather,
      windy: state.windy,
      noDown: state.noDown,
      noOuter: state.noOuter,
      acRoom: state.acRoom,
      noShorts: state.noShorts,
      pickIndex: state.pickIndex
    };
    var plans = null, plan = null;
    if (rotationPurpose) {
      var history = storedHistory();
      plans = storedPlans();
      plan = plans[SOCIAL_KEY] || plans[state.purpose] || null;
      var latestActual = historyFor(state.purpose, history);
      if (plan && plan.date < state.date && (!latestActual || !latestActual.date || plan.date > latestActual.date)) {
        history[SOCIAL_KEY] = {
          outfitId: plan.outfitId, name: plan.name, date: plan.date,
          lead: plan.lead || plan.outer || plan.top || "",
          outer: plan.outer, top: plan.top || "", bottom: plan.bottom, source: "recommended"
        };
        writeStore(HISTORY_KEY, history);
      }
      var previous = historyFor(state.purpose, history);
      if (state.pickIndex === 0 && plan && plan.date === state.date) recommendOpts.lockedId = plan.outfitId;
      else if (previous) recommendOpts.previous = previous;
    }

    var r = E.recommend(recommendOpts);
    state.pickIndex = r.pickIndex || 0;
    state.result = r;

    if (rotationPurpose && r && r.main && state.pickIndex === 0) {
      if (!plan || plan.date !== state.date) {
        var plannedIds = r.main.items.map(function (x) { return x.id; });
        plans[SOCIAL_KEY] = {
          date: state.date, outfitId: r.main.id, name: r.main.name,
          lead: E.keyLayerOf({ items: plannedIds }),
          outer: E.outerOf({ items: plannedIds }),
          top: E.topOf({ items: plannedIds }),
          bottom: E.bottomOf({ items: plannedIds })
        };
        writeStore(PLAN_KEY, plans);
      }
    }

    renderResult(r);
    if (scroll) {
      setTimeout(function () { var el = $("result"); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
    }
  }

  function recordWear(slot) {
    var r = state.result;
    var picked = slot === "alt" ? r && r.alt : (slot === "third" ? r && r.third : r && r.main);
    if (!picked || !isRotationPurpose(state.purpose)) return;
    var ids = picked.items.map(function (x) { return x.id; });
    var record = {
      outfitId: picked.id, name: picked.name, date: state.date,
      lead: E.keyLayerOf({ items: ids }),
      outer: E.outerOf({ items: ids }),
      top: E.topOf({ items: ids }),
      bottom: E.bottomOf({ items: ids }),
      source: "confirmed", confirmedAt: Date.now()
    };
    var history = storedHistory();
    history[SOCIAL_KEY] = record;
    writeStore(HISTORY_KEY, history);
    var plans = storedPlans();
    plans[SOCIAL_KEY] = record;
    writeStore(PLAN_KEY, plans);
    renderResult(r);
  }

  function phChar(it) {
    if (it.id === "top16") return "白T";
    if (it.id === "bottom12") return "短裤";
    if (it.id === "acc05") return "手";
    if (it.id === "acc06") return "袜";
    if (it.category === "打底") return "打";
    return "衣";
  }

  function rowHtml(it) {
    var display = ((it.code ? it.code + " " : "") + it.name).trim();
    if (it.code && it.name.indexOf(it.code) === 0) display = it.name;
    var thumb = it.img
      ? '<img src="' + esc(it.img) + '" alt="" loading="lazy">'
      : '<span class="ph">' + esc(it.ph || phChar(it)) + "</span>";
    return (
      '<button type="button" class="item-row" data-item="' + esc(it.id) + '">' +
        '<div class="thumb' + (it.combo ? " combo" : "") + '">' + thumb + "</div>" +
        '<div class="item-txt">' +
          '<div class="layer">' + esc(it.layer) + "</div>" +
          '<div class="item-name">' + esc(display) + "</div>" +
          (it.note ? '<div class="item-note">' + esc(it.note) + "</div>" : "") +
        "</div>" +
      "</button>"
    );
  }

  function renderItemRows(items) {
    var html = "", baseDone = false;
    var baseItems = items.filter(function (i) { return i.category === "打底"; });
    items.forEach(function (it) {
      if (it.category === "打底") {
        if (baseDone) return;
        baseDone = true;
        var title;
        if (baseItems.length >= 2) {
          var a = baseItems[0], b = baseItems[1];
          title = a.code + " " + a.name.replace(/（.*?）/g, "") + " + " + b.code + " " + b.name.replace(/（.*?）/g, "");
        } else {
          title = it.code + " " + it.name.replace(/（.*?）/g, "");
        }
        html += rowHtml({ id: "base01", code: "", name: title, layer: "打底", img: null, ph: "打", category: "打底",
          note: "两套轮换（打底01/02 或 03/04）；贴身不紧、领口不外露", combo: true });
        return;
      }
      html += rowHtml(it);
    });
    return html;
  }

  function listHtml(arr, cls) {
    if (!arr || !arr.length) return "";
    return '<ul class="' + cls + '">' + arr.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
  }

  function wearControlsHtml(slot, outfit) {
    if (!outfit || !isRotationPurpose(state.purpose)) return "";
    var selected = confirmedFor(state.purpose, state.date, outfit.id);
    var name = slot === "third" ? "备选2" : (slot === "alt" ? "备选1" : "主推");
    var label = selected ? "已记录：这次穿这套" : "我穿了" + name + "，点此记住";
    var hint = slot === "main" ? '<div class="rotation-hint">约会 / 逛街会记录实际穿的那套；下一次会自动同时更换外套/上装和下装。</div>' : "";
    return '<div class="wear-row">' + hint + '<button type="button" class="wear-btn' + (selected ? " selected" : "") + '" data-wear="' + slot + '" aria-pressed="' + (selected ? "true" : "false") + '">' + label + "</button></div>";
  }

  function layerBadge(outfit, band) {
    if (!outfit) return "";
    if (outfit.acRoomOnly) return '<span class="layer-tag ac">空调房正式</span>';
    if (band === "H") return '<span class="layer-tag summer">单层透气</span>';
    var total = (outfit.layerPlan && outfit.layerPlan.totalUpper) || outfit.layers || 0;
    return total >= 4 ? '<span class="layer-tag">上身 4 层抗风</span>' : "";
  }

  function renderResult(r) {
    if (!r || r.error) {
      $("result").innerHTML = '<div class="card empty-box">没有找到匹配模板，请检查数据。</div>';
      return;
    }
    var html = "";
    var total = r.totalCandidates || 1;
    var swapBtn = total > 1
      ? '<button type="button" class="swap-btn" data-action="swap">↻ 换一套（' + (r.pickIndex + 1) + "/" + total + "）</button>"
      : "";

    /* 主推 */
    html += '<section class="card main-card">' +
      '<div class="card-head">' +
        '<div class="card-head-main">' +
          '<div class="eyebrow">主推方案 · ' + esc(r.bandLabel) + layerBadge(r.main, r.band) + "</div>" +
          '<h2 class="outfit-title">' + esc(r.main.name) + "</h2>" +
        "</div>" +
        swapBtn +
      "</div>" +
      '<div class="items-list">' + renderItemRows(r.main.items) + "</div>" +
      (r.main.tips && r.main.tips.length ? '<div class="tips-line">💡 ' + esc(r.main.tips.join("；")) + "</div>" : "") +
      '<div class="block"><h3>为什么这么搭</h3>' + listHtml(r.reasons, "reason-list") + "</div>" +
      '<div class="block warn-box"><h3>今天别穿 / 注意</h3>' + listHtml(r.warnings, "warn-list") + "</div>" +
      (r.checklist && r.checklist.length
        ? '<div class="block"><h3>出门检查</h3><div class="check-list">' + r.checklist.map(function (c) { return '<span class="check-chip">✓ ' + esc(c) + "</span>"; }).join("") + "</div></div>"
        : "") +
      wearControlsHtml("main", r.main) +
      "</section>";

    /* 备选 1 */
    html += '<section class="card alt-card">' +
      '<div class="card-head">' +
        '<div class="card-head-main">' +
          '<div class="eyebrow">' + (r.third ? "备选方案 1（分散上身/下装）" : "备选方案（不同外层/上装优先）") + layerBadge(r.alt, r.band) + "</div>" +
          '<h2 class="outfit-title">' + esc(r.alt ? r.alt.name : "暂无备选") + "</h2>" +
        "</div>" +
        (r.alt && total > 1 ? '<button type="button" class="swap-btn" data-action="swap">↻ 换一套</button>' : "") +
      "</div>" +
      (r.alt
        ? '<div class="items-list">' + renderItemRows(r.alt.items) + "</div>" +
          (r.alt.tips && r.alt.tips.length ? '<div class="tips-line">💡 ' + esc(r.alt.tips.join("；")) + "</div>" : "")
        : "") +
      wearControlsHtml("alt", r.alt) +
      "</section>";

    /* 备选 2：约会/逛街专属 */
    if (r.third) {
      html += '<section class="card alt-card third-card">' +
        '<div class="card-head">' +
          '<div class="card-head-main">' +
            '<div class="eyebrow">备选方案 2' + layerBadge(r.third, r.band) + "</div>" +
            '<h2 class="outfit-title">' + esc(r.third.name) + "</h2>" +
          "</div>" +
        "</div>" +
        '<div class="items-list">' + renderItemRows(r.third.items) + "</div>" +
        (r.third.tips && r.third.tips.length ? '<div class="tips-line">💡 ' + esc(r.third.tips.join("；")) + "</div>" : "") +
        wearControlsHtml("third", r.third) +
        "</section>";
    }

    var box = $("result");
    box.innerHTML = html;
    box.querySelectorAll("[data-item]").forEach(function (el) {
      el.addEventListener("click", function () { openItem(el.getAttribute("data-item")); });
    });
    box.querySelectorAll("[data-wear]").forEach(function (btn) {
      btn.addEventListener("click", function () { recordWear(btn.getAttribute("data-wear")); });
    });
    box.querySelectorAll('[data-action="swap"]').forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (total <= 1) return;
        state.pickIndex = (state.pickIndex + 1) % total;
        runRecommend(false);
      });
    });
  }

  /* ---------------- 单品详情 ---------------- */
  function openItem(id) {
    var it = DATA.items.find(function (x) { return x.id === id; });
    if (!it) return;
    var statusLabel = it.status === "pending" ? "待买 · 不推荐" :
      (it.status === "retired" ? "已闲置 · 不推荐" : (it.status === "original" ? "原有" : "已买"));
    var statusCls = it.status === "pending" ? " pending" :
      (it.status === "retired" ? " retired" : (it.status === "original" ? " original" : ""));
    var img = it.img
      ? '<img src="' + esc(it.img) + '" alt="">'
      : '<span class="ph">' + esc(phChar(it)) + "</span>";
    var seasonTags = (it.seasons || []).map(function (s) {
      return '<span class="badge season">' + esc(SEASON_LABELS[s] || s) + "</span>";
    }).join("");
    var titleText = it.name.indexOf(it.code) === 0 ? it.name : (it.code + " " + it.name);
    var html = '<div class="sheet-head"><div class="detail-title">' + esc(titleText) + '</div>' +
      '<button type="button" class="icon-btn" data-close="item">✕</button></div>' +
      '<div class="detail-img">' + img + "</div>" +
      '<div class="detail-meta"><span class="badge' + statusCls + '">' + esc(statusLabel) + "</span>" + seasonTags + "<span>" + esc(it.category) + "</span><span>" + esc(it.tempMin) + "–" + esc(it.tempMax) + "°C</span></div>" +
      '<div class="detail-section"><h4>关键点</h4><p>' + esc(it.summary || "") + "</p></div>" +
      (it.wear ? '<div class="detail-section"><h4>穿法</h4><p>' + esc(it.wear) + "</p></div>" : "") +
      (it.avoid && it.avoid.length ? '<div class="detail-section"><h4>搭配限制</h4><ul>' + it.avoid.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>" : "") +
      (it.feedback ? '<div class="detail-section"><h4>实穿反馈</h4><p>' + esc(it.feedback) + "</p></div>" : "");
    $("itemSheet").innerHTML = html;
    $("itemModal").classList.remove("hidden");
    $("itemModal").querySelectorAll("[data-close]").forEach(function (el) {
      el.addEventListener("click", closeItemModal);
    });
  }
  function closeItemModal() { $("itemModal").classList.add("hidden"); }

  /* ---------------- 手动天气 ---------------- */
  function openManual() {
    var w = state.weather;
    $("manMin").value = w ? E.fmtTemp(w.tMin) : "";
    $("manMax").value = w ? E.fmtTemp(w.tMax) : "";
    $("manCond").value = w ? (w.condition && Array.prototype.some.call($("manCond").options, function (o) { return o.value === w.condition; }) ? w.condition : "晴") : "晴";
    if ($("manWindy")) $("manWindy").checked = !!(w && (w.manualWindy || w.windy));
    $("manualModal").classList.remove("hidden");
  }
  function closeManual() { $("manualModal").classList.add("hidden"); }
  function saveManual() {
    var min = parseFloat($("manMin").value), max = parseFloat($("manMax").value);
    if (isNaN(min) || isNaN(max)) { alert("请填写最低和最高气温。"); return; }
    if (min > max) { var t = min; min = max; max = t; }
    var cond = $("manCond").value;
    var rain = /雨|雪/.test(cond);
    var storm = /大雨|雷阵雨|雨夹雪|雪/.test(cond);
    var manualWindy = !!($("manWindy") && $("manWindy").checked);
    state.manual = { tMin: min, tMax: max, condition: cond, rain: rain, storm: storm, manualWindy: manualWindy, fetchedAt: hhmmNow(), fetchedAtMs: Date.now() };
    state.pickIndex = 0;
    closeManual();
    runRecommend(true);
  }
  function bindManualPresets() {
    var row = $("manualPresets");
    if (!row) return;
    row.querySelectorAll(".preset-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        $("manMin").value = btn.getAttribute("data-min") || "";
        $("manMax").value = btn.getAttribute("data-max") || "";
        $("manCond").value = btn.getAttribute("data-cond") || "晴";
        if ($("manWindy")) $("manWindy").checked = false;
      });
    });
  }

  /* ---------------- 安装到手机 ---------------- */
  function standaloneMode() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  }
  function setInstallButtons(label, installed) {
    [$("installTop"), $("installAbout")].forEach(function (btn) {
      if (!btn) return;
      btn.textContent = label;
      btn.disabled = !!installed;
    });
  }
  function closeInstallGuide() { $("installModal").classList.add("hidden"); }
  function openInstallGuide() {
    var ua = String(navigator.userAgent || "");
    var android = /Android/i.test(ua);
    var ios = /iPhone|iPad|iPod/i.test(ua) && !window.MSStream;
    var html;
    if (ios) {
      html = '<ol><li>用 Safari 打开本页。</li><li>点底部“分享”按钮。</li><li>选择“添加到主屏幕”，再点“添加”。</li></ol>';
    } else if (android) {
      html = '<ol><li>确认手机代理已开启，并保持当前页面打开。</li>' +
        '<li>点浏览器右上角“⋮”菜单。</li>' +
        '<li>优先找“安装应用”；若没有，找“添加到主屏幕”或“添加到桌面”。</li>' +
        '<li>部分浏览器把它放在“分享”→“发送到桌面/添加到主屏幕”。</li>' +
        '<li>确认名称为“穿搭助手”，再点“安装/添加”。</li></ol>';
    } else {
      html = '<ol><li>在手机 Chrome 打开当前线上地址。</li><li>点右上角“⋮”，选择“安装应用”或“添加到主屏幕”。</li>' +
        '<li>若菜单中没有，点“分享”，再从分享页寻找“添加到主屏幕”。</li></ol>';
    }
    html += '<p class="install-note">部分国产浏览器只会创建快捷方式，不一定提供独立窗口；若找不到上述入口，可在系统应用商店安装 Chrome 后再打开本页。</p>';
    $("installGuide").innerHTML = html;
    $("installModal").classList.remove("hidden");
  }
  function requestInstall() {
    if (standaloneMode()) { setInstallButtons("已安装", true); return; }
    if (!installPrompt) { openInstallGuide(); return; }
    var promptEvent = installPrompt;
    installPrompt = null;
    promptEvent.prompt();
    promptEvent.userChoice.then(function (choice) {
      if (choice && choice.outcome === "accepted") setInstallButtons("已安装", true);
    }).catch(function () {});
  }
  function bindInstall() {
    var top = $("installTop"), about = $("installAbout");
    if (top) top.addEventListener("click", requestInstall);
    if (about) about.addEventListener("click", requestInstall);
    $("installModal").querySelectorAll("[data-close]").forEach(function (el) {
      el.addEventListener("click", closeInstallGuide);
    });
    window.addEventListener("beforeinstallprompt", function (event) {
      event.preventDefault();
      installPrompt = event;
      setInstallButtons("安装到手机", false);
    });
    window.addEventListener("appinstalled", function () {
      installPrompt = null;
      setInstallButtons("已安装", true);
      closeInstallGuide();
    });
    if (standaloneMode()) setInstallButtons("已安装", true);
  }

  /* ---------------- 目的 / 季节微调 / 时间 ---------------- */
  function renderPurposeChips() {
    $("purposeChips").innerHTML = DATA.purposes.map(function (p) {
      return '<button type="button" class="chip' + (p.id === state.purpose ? " active" : "") + '" data-purpose="' + esc(p.id) + '">' + esc(p.label) + "</button>";
    }).join("");
    $("purposeChips").querySelectorAll("[data-purpose]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.purpose = btn.getAttribute("data-purpose");
        state.pickIndex = 0;
        renderPurposeChips();
        if (state.weather) runRecommend(false);
      });
    });
  }
  function bindPurposeOther() {
    var inp = $("purposeOther");
    inp.addEventListener("input", function () {
      var txt = inp.value.trim();
      if (!txt) return;
      for (var i = 0; i < PURPOSE_PRIORITY.length; i++) {
        var pid = PURPOSE_PRIORITY[i];
        var p = DATA.purposes.find(function (x) { return x.id === pid; });
        if (!p) continue;
        var hit = (p.keywords || []).some(function (k) { return txt.indexOf(k) >= 0; });
        if (hit) {
          if (state.purpose !== p.id) {
            state.purpose = p.id;
            state.pickIndex = 0;
            renderPurposeChips();
            if (state.weather) runRecommend(false);
          }
          break;
        }
      }
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        state.pickIndex = 0;
        runRecommend(true);
      }
    });
  }

  function togglesForSeason(season) {
    if (season === "summer") {
      return [
        { key: "acRoom", label: "❄️ 全程空调房" },
        { key: "noShorts", label: "🚫 不穿短裤" }
      ];
    }
    if (season === "spring_autumn") {
      return [
        { key: "windy", label: "💨 早晚偏凉 / 有风" },
        { key: "noOuter", label: "🚫 不穿外套" }
      ];
    }
    return [
      { key: "windy", label: "💨 风大 / 步行多" },
      { key: "noDown", label: "🚫 不穿羽绒服" }
    ];
  }

  function renderToggles() {
    var row = $("toggleRow");
    if (!row) return;
    var list = togglesForSeason(currentSeason());
    row.innerHTML = list.map(function (t) {
      var on = !!state[t.key];
      return '<button type="button" class="toggle-chip' + (on ? " active" : "") + '" data-toggle="' + esc(t.key) + '" aria-pressed="' + (on ? "true" : "false") + '">' + esc(t.label) + "</button>";
    }).join("");
    row.querySelectorAll("[data-toggle]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.getAttribute("data-toggle");
        state[key] = !state[key];
        state.pickIndex = 0;
        renderToggles();
        if (state.weather) runRecommend(false);
      });
    });
  }

  function bindTimeInputs() {
    var di = $("dateInput"), dep = $("departInput"), ret = $("returnInput");
    var today = todayCN();
    di.min = today; di.max = addDays(today, 3); di.value = state.date;
    dep.value = state.depart; ret.value = state.ret;
    function onChange() {
      state.date = di.value || today;
      state.depart = dep.value || "08:30";
      state.ret = ret.value || "18:00";
      state.pickIndex = 0;
      var gw = String(DATA.meta.weatherGatewayUrl || "").trim();
      if (!state.manual && gw && !isStaticSnapshotUrl(gw) && state.raw) {
        var covered = E.computeWindowStats(state.raw.hourly, state.date + "T" + state.depart, state.date + "T" + state.ret);
        if (!covered) {
          fetchWeather(true);
          return;
        }
      }
      updateWeather();
    }
    di.addEventListener("change", onChange);
    dep.addEventListener("change", onChange);
    ret.addEventListener("change", onChange);
  }

  /* ---------------- 衣柜（季节 + 类别双筛选） ---------------- */
  var CLOSET_SEASONS = [
    { id: "all", label: "全季节" },
    { id: "winter", label: "冬季" },
    { id: "spring_autumn", label: "春秋" },
    { id: "summer", label: "夏季" }
  ];
  var CLOSET_CATS = ["全部", "外套", "上装", "下装", "打底", "鞋", "配饰"];
  function itemCounts(list) {
    var arr = list || DATA.items;
    var c = { total: arr.length, owned: 0, pending: 0, retired: 0 };
    arr.forEach(function (it) {
      if (it.status === "pending") c.pending++;
      else if (it.status === "retired") c.retired++;
      else c.owned++;
    });
    return c;
  }
  function renderCloset() {
    $("closetSeasonChips").innerHTML = CLOSET_SEASONS.map(function (s) {
      return '<button type="button" class="chip' + (s.id === state.closetSeason ? " active" : "") + '" data-cseason="' + esc(s.id) + '">' + esc(s.label) + "</button>";
    }).join("");
    $("closetSeasonChips").querySelectorAll("[data-cseason]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.closetSeason = btn.getAttribute("data-cseason");
        renderCloset();
      });
    });

    $("closetChips").innerHTML = CLOSET_CATS.map(function (c) {
      return '<button type="button" class="chip' + (c === state.closetCat ? " active" : "") + '" data-ccat="' + esc(c) + '">' + esc(c) + "</button>";
    }).join("");
    $("closetChips").querySelectorAll("[data-ccat]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.closetCat = btn.getAttribute("data-ccat");
        renderCloset();
      });
    });

    var seasonItems = DATA.items.filter(function (it) {
      return state.closetSeason === "all" || (it.seasons && it.seasons.indexOf(state.closetSeason) >= 0);
    });
    var items = seasonItems.filter(function (it) {
      return state.closetCat === "全部" || it.category === state.closetCat;
    });
    var counts = itemCounts(seasonItems);
    $("closetCount").textContent = "共 " + counts.total + " 件 · 在用 " + counts.owned +
      (counts.pending ? " · 待买 " + counts.pending : "") +
      (counts.retired ? " · 已闲置 " + counts.retired : "");
    $("closetGrid").innerHTML = items.map(function (it) {
      var thumb = it.img
        ? '<img src="' + esc(it.img) + '" alt="" loading="lazy">'
        : '<span class="ph">' + esc(phChar(it)) + "</span>";
      var badge = it.status === "pending" ? '<span class="badge pending">待买</span>' :
        (it.status === "retired" ? '<span class="badge retired">已闲置</span>' :
          (it.status === "original" ? '<span class="badge original">原有</span>' : ""));
      var muted = it.status === "pending" || it.status === "retired" ? " pending" : "";
      var displayName = it.name.indexOf(it.code) === 0 ? it.name : (it.code + " " + it.name);
      return '<button type="button" class="closet-card' + muted + '" data-item="' + esc(it.id) + '">' +
        '<div class="cc-thumb">' + thumb + "</div>" +
        '<div class="cc-body"><div class="cc-name">' + esc(displayName) + '</div><div class="cc-meta">' + badge + "<span>" + esc(it.tempMin) + "–" + esc(it.tempMax) + "°C</span></div></div>" +
        "</button>";
    }).join("") || '<div class="empty-box">当前筛选下没有单品</div>';
    $("closetGrid").querySelectorAll("[data-item]").forEach(function (el) {
      el.addEventListener("click", function () { openItem(el.getAttribute("data-item")); });
    });
  }

  /* ---------------- Tab / 关于 ---------------- */
  function bindTabs() {
    document.querySelectorAll(".tab-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var tab = btn.getAttribute("data-tab");
        document.querySelectorAll(".tab-btn").forEach(function (b) { b.classList.toggle("active", b === btn); });
        document.querySelectorAll(".tab").forEach(function (s) { s.classList.toggle("active", s.id === "tab-" + tab); });
        if (tab === "closet") renderCloset();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  }
  function renderAbout() {
    $("aboutVersion").textContent = DATA.meta.appVersion + " · 数据 " + DATA.meta.version;
    var counts = itemCounts();
    $("aboutData").textContent = "四季衣柜 " + counts.total + " 件（" + counts.owned + " 已买/原有" +
      (counts.pending ? " + " + counts.pending + " 待买" : "") +
      (counts.retired ? " + " + counts.retired + " 已闲置" : "") +
      "）；搭配模板 " + DATA.outfits.length + " 套（覆盖冬 / 春秋 / 夏 9 个温度档）；数据来源：" + DATA.meta.source + "。";
    $("aboutUpdated").textContent = DATA.meta.updated;
    var gw = String(DATA.meta.weatherGatewayUrl || "").trim();
    $("aboutWeather").textContent = isStaticSnapshotUrl(gw)
      ? "优先读取 GitHub Actions 每小时生成的同源天气快照（和风天气为主通道，缺少过去小时时由 Open-Meteo 补齐）；快照不可用或超过 75 分钟未更新时自动直连 Open-Meteo，仍失败时使用手机缓存或手动输入。"
      : (gw
        ? "通过穿搭助手天气网关获取：和风天气为主通道；和风失败时改用 Open-Meteo，缺少过去小时时由 Open-Meteo 补齐。服务端和手机端都会缓存最近一次成功结果，仍失败时可手动输入。"
        : "当前未配置天气网关，网页直接使用 Open-Meteo；缓存和手动输入作最后回退。");
  }

  /* ---------------- Service Worker ---------------- */
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    var okProto = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
    if (!okProto) return;
    navigator.serviceWorker.register("./sw.js").then(function (reg) {
      function watch(worker) {
        if (!worker) return;
        worker.addEventListener("statechange", function () {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            $("updateBar").classList.remove("hidden");
          }
        });
      }
      if (reg.waiting && navigator.serviceWorker.controller) {
        $("updateBar").classList.remove("hidden");
      }
      if (reg.installing) watch(reg.installing);
      reg.addEventListener("updatefound", function () { watch(reg.installing); });
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") reg.update().catch(function () {});
      });
    }).catch(function (e) { console.warn("SW register failed:", e); });

    var refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (refreshing) return; refreshing = true; location.reload();
    });
    $("reloadBtn").addEventListener("click", function () {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
        else location.reload();
      });
    });
  }

  function clearCacheAndReload() {
    var jobs = [];
    if ("serviceWorker" in navigator) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
        return Promise.all(regs.map(function (r) { return r.unregister(); }));
      }).catch(function () {}));
    }
    if (window.caches && caches.keys) {
      jobs.push(caches.keys().then(function (keys) { return Promise.all(keys.map(function (k) { return caches.delete(k); })); }).catch(function () {}));
    }
    Promise.all(jobs).then(function () { location.reload(); });
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    renderPurposeChips();
    bindPurposeOther();
    renderToggles();
    bindTimeInputs();
    bindManualPresets();
    bindInstall();
    bindTabs();
    renderAbout();
    renderCloset();

    var c = loadRawCache();
    if (c) { state.raw = c; state.cached = true; }

    $("goBtn").addEventListener("click", function () {
      state.pickIndex = 0;
      if (!state.manual && !state.raw) {
        $("goBtn").disabled = true;
        fetchWeather(true).then(function (result) {
          $("goBtn").disabled = false;
          if (result !== "stale") runRecommend(true);
        });
      } else {
        runRecommend(true);
      }
    });
    $("manualBtn").addEventListener("click", openManual);
    $("refreshWeatherBtn").addEventListener("click", function () {
      state.manual = null;
      fetchWeather(true).then(function (result) { if (result !== "stale" && state.weather) runRecommend(false); });
    });
    $("topRefresh").addEventListener("click", function () {
      state.manual = null;
      fetchWeather(true).then(function (result) { if (result !== "stale" && state.weather) runRecommend(false); });
    });
    $("manCancel").addEventListener("click", closeManual);
    $("manSave").addEventListener("click", saveManual);
    $("manualModal").querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", closeManual); });
    $("itemModal").querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", closeItemModal); });
    $("checkUpdateBtn").addEventListener("click", clearCacheAndReload);

    registerSW();

    if (c) updateWeather();
    fetchWeather(!c);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
