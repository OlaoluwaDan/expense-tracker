const CACHE_NAME = "expense-tracker-shell-v2";
const APP_SHELL = [
  "./", "./index.html", "./signup.html", "./dashboard.html",
  "./style.css", "./manifest.json", "./pwa-register.js",
  "./icons/icon-192.png", "./icons/icon-512.png"
];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Do not intercept non-GET requests, cross-origin requests, or Firebase calls.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("/firestore/") || url.pathname.includes("/identitytoolkit/") || url.pathname.includes("/securetoken/")) return;
  event.respondWith(fetch(request).then((response) => {
    if (response && response.ok && (url.pathname.endsWith(".html") || url.pathname.endsWith(".css") || url.pathname.endsWith(".js") || url.pathname.endsWith(".png") || url.pathname.endsWith(".json"))) {
      const copy = response.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
    }
    return response;
  }).catch(async () => (await caches.match(request)) || (request.mode === "navigate" ? caches.match("./index.html") : Response.error())));
});
