// Offline shell for the benchmark page. Models fetched from Google are cached by the page itself in Cache Storage ("tb-models").
const V = "tb-shell-1";
const ASSETS = ["./", "./index.html", "./app.js", "./pipe.js", "./compose.js", "./core.js", "./vendor/mediapipe/vision_bundle.mjs", "./vendor/mediapipe/wasm/vision_wasm_internal.js", "./vendor/mediapipe/wasm/vision_wasm_internal.wasm", "./models/kaggle_efficientdet_lite0_int8.tflite"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => { if (e.request.method !== "GET") return; e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request))); });
