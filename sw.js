/* 穿搭助手 · Service Worker（四季 v1.0）
 * 发布时请把 CACHE_VERSION 的末尾序号 +1（如 -1 → -2），手机下次打开会提示新版本刷新。
 */
const CACHE_VERSION = "outfit-allseason-2027-01-02-2";

const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./engine.js",
  "./data.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./thumbs/outer01.jpg", "./thumbs/outer02.jpg", "./thumbs/outer03.jpg", "./thumbs/outer04.jpg",
  "./thumbs/outer05.jpg", "./thumbs/outer06.jpg", "./thumbs/outer08.jpg",
  "./thumbs/top01.jpg", "./thumbs/top02.jpg", "./thumbs/top03.jpg", "./thumbs/top04.jpg",
  "./thumbs/top05.jpg", "./thumbs/top06.jpg", "./thumbs/top07.jpg", "./thumbs/top08.jpg",
  "./thumbs/top09.jpg", "./thumbs/top10.jpg", "./thumbs/top11.jpg", "./thumbs/top12.jpg",
  "./thumbs/top13.jpg", "./thumbs/top14.jpg", "./thumbs/top15.jpg",
  "./thumbs/bottom01.jpg", "./thumbs/bottom02.jpg", "./thumbs/bottom03.jpg", "./thumbs/bottom04.jpg",
  "./thumbs/bottom05.jpg", "./thumbs/bottom06.jpg", "./thumbs/bottom07.jpg", "./thumbs/bottom08.jpg",
  "./thumbs/bottom09.jpg", "./thumbs/bottom10.jpg", "./thumbs/bottom11.jpg",
  "./thumbs/shoe01.jpg", "./thumbs/shoe02.jpg", "./thumbs/shoe03.jpg", "./thumbs/shoe04.jpg",
  "./thumbs/acc01.jpg", "./thumbs/acc02.jpg", "./thumbs/acc03.jpg", "./thumbs/acc04.jpg"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return cache.addAll(ASSETS);
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  // 跨域（Open-Meteo 天气接口）不缓存，直接走网络
  if (url.origin !== self.location.origin) return;
  // 静态天气快照由页面自己按时间窗判断并回退，不进入 App 壳缓存
  if (/\/weather\.json$/.test(url.pathname)) return;

  if (req.mode === "navigate") {
    event.respondWith(
      caches.match("./index.html").then(function (cached) {
        if (cached) return cached;
        return fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE_VERSION).then(function (c) { c.put("./index.html", copy); });
          }
          return res;
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === "basic") {
          var copy = res.clone();
          caches.open(CACHE_VERSION).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return cached; });
    })
  );
});
