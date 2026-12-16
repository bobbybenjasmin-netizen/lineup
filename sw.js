// Offline support. App files come from the network first so updates arrive; vendor files never change.
const CACHE = 'lineup-v1';
const FILES = [
  './', 'style.css', 'app.webmanifest', 'icons/icon.svg', 'icons/icon-180.png',
  'src/app.js', 'src/camera.js', 'src/contracts.js', 'src/edit-screen.js', 'src/view.js',
  'src/poses/index.js',
  'src/film/index.js', 'src/film/layout.js', 'src/film/looks.js', 'src/film/shaders.js', 'src/film/stamp.js',
  'src/finder/index.js', 'src/finder/compose.js', 'src/finder/detect.js', 'src/finder/guidance.js', 'src/finder/pixels.js', 'src/finder/tracker.js',
  'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.js', 'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'vendor/mediapipe/models/efficientdet_lite0.tflite', 'vendor/mediapipe/models/blaze_face_short_range.tflite',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lineup-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request, { ignoreSearch: true })) ?? Response.error();
  }
}
async function cacheFirst(request) {
  return (await caches.match(request)) ?? networkFirst(request);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith(url.pathname.includes('/vendor/') ? cacheFirst(e.request) : networkFirst(e.request));
});
