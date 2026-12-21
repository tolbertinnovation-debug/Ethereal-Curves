/* Ethereal Curves service worker.
   Pages always load fresh from the network; this only shows a friendly
   offline screen when there is no connection. */
var CACHE = "ec-offline-v1";
var OFFLINE = ["offline.html", "assets/img/logo-figure-sm.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(OFFLINE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(function () { return caches.match("offline.html"); }));
    return;
  }
  if (new URL(req.url).pathname.endsWith("/assets/img/logo-figure-sm.png")) {
    e.respondWith(fetch(req).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
  }
});
