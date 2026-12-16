// Opens the app from its saved copy, so it starts at once on a weak signal or none.
// Change CACHE with every release: that is what makes phones fetch the new files, all together.
const CACHE = 'lineup-v4';
const FILES = [
  './', 'style.css', 'app.webmanifest', 'icons/icon.svg', 'icons/icon-180.png',
  'src/app.js', 'src/camera.js', 'src/contracts.js', 'src/edit-screen.js', 'src/steer.js', 'src/view.js',
  'src/poses/index.js',
  'src/film/index.js', 'src/film/layout.js', 'src/film/looks.js', 'src/film/shaders.js', 'src/film/stamp.js',
  'src/finder/index.js', 'src/finder/compose.js', 'src/finder/detect.js', 'src/finder/guidance.js', 'src/finder/pixels.js', 'src/finder/tracker.js',
  'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.js', 'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'vendor/mediapipe/models/efficientdet_lite0.tflite', 'vendor/mediapipe/models/blaze_face_short_range.tflite',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lineup-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request)));
});
