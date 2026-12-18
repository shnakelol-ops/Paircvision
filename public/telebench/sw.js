// Offline shell for the benchmark page. Models fetched from Google are cached by the page itself in Cache Storage ("tb-models").
// r2: code files are NETWORK-FIRST (so a new deployment is picked up on the next load), heavy binaries are CACHE-FIRST. Old shell caches are deleted on activate.
const V = "tb-shell-r2";
const ASSETS = ["./", "./index.html", "./app.js", "./pipe.js", "./compose.js", "./core.js", "./vendor/mediapipe/vision_bundle.mjs", "./vendor/mediapipe/wasm/vision_wasm_internal.js", "./vendor/mediapipe/wasm/vision_wasm_internal.wasm", "./models/kaggle_efficientdet_lite0_int8.tflite"];
const HEAVY = /\.(wasm|tflite)$/;
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("tb-shell-") && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  if (HEAVY.test(e.request.url)) { e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request))); return; }
  e.respondWith(fetch(e.request).then((net) => { const copy = net.clone(); caches.open(V).then((c) => c.put(e.request, copy)); return net; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
