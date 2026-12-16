import { ASPECTS } from './contracts.js';
import { Camera } from './camera.js';
import { viewRect, frameToView, viewToFrame, dragBox, growBox } from './view.js';
import { initFinder, findShots, createTracker, getGuidance } from './finder/index.js';
import { RING_RADIUS, nextStep, turnAngle } from './steer.js';
import { POSES, CATEGORIES, renderPose } from './poses/index.js';
import { createEditScreen } from './edit-screen.js';

const MAX_ZOOM = 4;
const MIN_DRAG = 0.08; // shorter drags are treated as stray taps
const TRACK_INTERVAL_MS = 40;
const TRACK_WIDTH = 240;
const SCAN_WIDTH = 640;
const LOST_TIMEOUT_MS = 4000;
const AUTO_ZOOM_EASE = 0.18;
const DOT_EASE = 0.45; // smooths hand shake without visible lag
const DOT_MARGIN = 0.06; // keeps the dot in sight when the shot is off screen
const TOAST_MS = 3500;
const FULL = { x: 0, y: 0, w: 1, h: 1 };

const $ = (s) => document.querySelector(s);
const finderEl = $('#viewfinder');
const video = $('#video');
const targetEl = $('#target');
const guideEl = $('#guide');
const steerEl = $('#steer');
const shutter = $('#shutter');
const poseLayer = $('#pose-layer');
const camera = new Camera(video);
const trackCanvas = document.createElement('canvas');
const scanCanvas = document.createElement('canvas');

let aspectName = '9:16';
let zoom = 1;
let target = null; // { tracker, exposure, box, step, dot, lostSince, autoZoom }
let shots = [];
let shotIndex = 0;
let drawing = false;
let editing = false;
let pose = null;
let poseMirrored = false;
let lastTrack = 0;
let finderReady = null;

const rect = () => viewRect(camera.width, camera.height, ASPECTS[aspectName], zoom);

let toastTimer;
function notify(text) {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, TOAST_MS);
}

function setGuide(text) {
  if (guideEl.textContent !== text) guideEl.textContent = text;
  guideEl.hidden = !text;
}

function setZoom(value) {
  zoom = Math.min(MAX_ZOOM, Math.max(1, value));
  video.style.transform = `scale(${camera.mirrored ? -zoom : zoom}, ${zoom})`;
  $('#zoom').textContent = `${zoom.toFixed(1)}×`;
}

function placeTarget(box) {
  Object.assign(targetEl.style, { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` });
  targetEl.hidden = false;
}

// ---- Target and guidance ----

function clearTarget() {
  target?.tracker.stop();
  target = null;
  targetEl.hidden = true;
  targetEl.className = '';
  steerEl.hidden = true;
  shutter.classList.remove('aligned');
  $('#clear-target').hidden = true;
  $('#next-shot').hidden = true;
  setGuide('');
}

/** box is in the current view's coordinates. */
function setTarget(box, exposure = 0) {
  clearTarget();
  const reachable = growBox(box, Math.min(1, zoom / MAX_ZOOM));
  const frameBox = viewToFrame(reachable, rect(), camera.mirrored);
  camera.draw(trackCanvas, FULL, TRACK_WIDTH);
  target = { tracker: createTracker(trackCanvas, frameBox), exposure, box: frameBox, step: 'aim', dot: null, lostSince: 0, autoZoom: true };
  $('#clear-target').hidden = false;
}

function showTarget(now) {
  const box = frameToView(target.box, rect(), camera.mirrored);
  if (target.lostSince) {
    if (now - target.lostSince > LOST_TIMEOUT_MS) {
      clearTarget();
      notify('Lost the frame. Scan again.');
      return;
    }
    target.step = 'aim';
    setGuide('Point back at the scene');
  } else {
    const guidance = getGuidance(box);
    const aspect = ASPECTS[aspectName];
    target.step = nextStep(guidance, aspect, target.step);
    if (target.step === 'zoom' && target.autoZoom) setZoom(zoom + (zoom * guidance.zoom - zoom) * AUTO_ZOOM_EASE);
    setGuide(stepText(guidance.zoom));
    placeDot(guidance, aspect);
  }
  placeTarget(box);
  const ready = target.step === 'ready';
  targetEl.classList.toggle('lost', target.lostSince > 0);
  steerEl.hidden = target.lostSince > 0;
  steerEl.dataset.step = target.step;
  shutter.classList.toggle('aligned', ready);
}

function stepText(zoomNeeded) {
  if (target.step === 'aim') return 'Turn your phone: dot into circle';
  if (target.step === 'ready') return 'Take it';
  if (zoomNeeded > 1 && zoom >= MAX_ZOOM) return 'Step closer';
  if (zoomNeeded < 1 && zoom <= 1) return 'Step back';
  if (target.autoZoom) return 'Hold still, zooming';
  return zoomNeeded > 1 ? 'Pinch to zoom in' : 'Pinch to zoom out';
}

function placeDot(guidance, aspect) {
  const dot = { x: 0.5 + guidance.dx, y: 0.5 + guidance.dy };
  target.dot = target.dot
    ? { x: target.dot.x + (dot.x - target.dot.x) * DOT_EASE, y: target.dot.y + (dot.y - target.dot.y) * DOT_EASE }
    : dot;
  const onScreen = (v) => `${Math.min(1 - DOT_MARGIN, Math.max(DOT_MARGIN, v)) * 100}%`;
  Object.assign($('#dot').style, { left: onScreen(target.dot.x), top: onScreen(target.dot.y) });
  $('#arrow').style.transform = `rotate(${turnAngle(guidance, aspect)}deg)`;
}

function loop(now) {
  requestAnimationFrame(loop);
  if (!target || editing || !camera.ready || now - lastTrack < TRACK_INTERVAL_MS) return;
  lastTrack = now;
  const result = target.tracker.update(camera.draw(trackCanvas, FULL, TRACK_WIDTH));
  if (!result.lost) target.box = result.box;
  target.lostSince = result.lost ? target.lostSince || now : 0;
  showTarget(now);
}

// ---- Auto frame ----

function loadFinder() {
  finderReady ??= initFinder({
    bundleUrl: new URL('../vendor/mediapipe/vision_bundle.mjs', import.meta.url).href,
    wasmBase: new URL('../vendor/mediapipe/wasm', import.meta.url).href,
    modelBase: new URL('../vendor/mediapipe/models', import.meta.url).href,
  });
  return finderReady;
}

function useShot() {
  const shot = shots[shotIndex];
  setZoom(1); // shot boxes are relative to the unzoomed view they were found in
  setTarget(shot.box, shot.exposure);
  notify(`${shot.label}. ${shot.reason}`);
  $('#next-shot').hidden = shots.length < 2;
  $('#next-shot').textContent = `Shot ${shotIndex + 1} of ${shots.length}`;
}

async function autoFrame() {
  if (!camera.ready) return;
  const button = $('#auto');
  button.disabled = true;
  stopDrawing();
  clearTarget();
  setZoom(1);
  finderEl.classList.add('scanning');
  setGuide('Getting ready…');
  try {
    await loadFinder();
    setGuide('Hold still, looking…');
    camera.draw(scanCanvas, rect(), SCAN_WIDTH, camera.mirrored);
    shots = await findShots(scanCanvas, { aspect: ASPECTS[aspectName] });
    shotIndex = 0;
    setGuide('');
    if (shots.length) useShot();
    else notify('No clear shot here. Try another angle.');
  } catch {
    setGuide('');
    notify("Couldn't scan. Try again.");
  } finally {
    finderEl.classList.remove('scanning');
    button.disabled = false;
  }
}

// ---- Your frame and pinch zoom ----

function stopDrawing() {
  drawing = false;
  finderEl.classList.remove('drawing');
  $('#draw').setAttribute('aria-pressed', 'false');
}

const pointers = new Map();
let dragStart = null;
let pinch = null;

function pointIn(e) {
  const r = finderEl.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}
function pinchDistance() {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

finderEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  finderEl.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, pointIn(e));
  if (pointers.size === 2) {
    if (dragStart) targetEl.hidden = true;
    dragStart = null;
    pinch = { distance: pinchDistance(), zoom };
    if (target) target.autoZoom = false;
  } else if (drawing) {
    dragStart = pointIn(e);
  }
});
finderEl.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, pointIn(e));
  if (pinch && pointers.size === 2) setZoom(pinch.zoom * (pinchDistance() / pinch.distance));
  else if (dragStart) placeTarget(dragBox(dragStart, pointIn(e), zoom / MAX_ZOOM));
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!dragStart) return;
  const from = dragStart;
  const to = pointIn(e);
  dragStart = null;
  if (e.type === 'pointercancel' || !camera.ready || Math.hypot(to.x - from.x, to.y - from.y) < MIN_DRAG) {
    targetEl.hidden = true;
    return;
  }
  stopDrawing();
  setTarget(dragBox(from, to, zoom / MAX_ZOOM));
}
finderEl.addEventListener('pointerup', endPointer);
finderEl.addEventListener('pointercancel', endPointer);

$('#draw').addEventListener('click', () => {
  if (drawing) {
    stopDrawing();
    setGuide('');
    return;
  }
  clearTarget();
  drawing = true;
  finderEl.classList.add('drawing');
  $('#draw').setAttribute('aria-pressed', 'true');
  setGuide('Drag a box around your shot');
});

// ---- Poses ----

function showPose() {
  poseLayer.innerHTML = pose ? renderPose(pose.id, { color: '#ffffff', opacity: 0.85, mirror: poseMirrored }) : '';
  $('#pose-bar').hidden = !pose;
  $('#poses').setAttribute('aria-pressed', String(pose !== null));
  $('#pose-tip').textContent = pose ? `${pose.name}: ${pose.tip}` : '';
}

function newButton(className, text = '') {
  return Object.assign(document.createElement('button'), { type: 'button', className, textContent: text });
}

function buildPoseSheet(category = CATEGORIES[0]) {
  $('#pose-categories').replaceChildren(...CATEGORIES.map((name) => {
    const b = newButton('chip', name);
    b.setAttribute('aria-pressed', String(name === category));
    b.addEventListener('click', () => buildPoseSheet(name));
    return b;
  }));
  $('#pose-grid').replaceChildren(...POSES.filter((p) => p.category === category).map((p) => {
    const b = newButton('pose-card');
    b.innerHTML = renderPose(p.id, { color: '#f3eee4' });
    b.append(Object.assign(document.createElement('span'), { textContent: p.name }));
    b.addEventListener('click', () => {
      pose = p;
      poseMirrored = false;
      showPose();
      $('#pose-sheet').close();
    });
    return b;
  }));
}
$('#poses').addEventListener('click', () => { buildPoseSheet(pose?.category); $('#pose-sheet').showModal(); });
$('#pose-close').addEventListener('click', () => $('#pose-sheet').close());
$('#pose-sheet').addEventListener('close', () => $('#pose-grid').replaceChildren()); // pose SVGs share ids with the overlay
$('#pose-flip').addEventListener('click', () => { poseMirrored = !poseMirrored; showPose(); });
$('#pose-off').addEventListener('click', () => { pose = null; showPose(); });

// ---- Camera and capture ----

async function startCamera(facing) {
  try {
    await camera.start(facing);
    setZoom(1);
    $('#start').hidden = true;
    // Load the detectors while the user is looking around; a failure shows when they scan.
    loadFinder().catch(() => { finderReady = null; });
  } catch (err) {
    $('#start').hidden = false;
    $('#start-text').textContent = err.name === 'NotAllowedError'
      ? 'Camera access is off. Allow it for this site in Settings, then try again.'
      : "Couldn't open the camera. Close other apps that use it, then try again.";
  }
}

function resume() {
  if (editing || document.hidden || !$('#start').hidden) return;
  if (camera.ended || !camera.ready) startCamera();
  else video.play().catch(() => startCamera());
}
document.addEventListener('visibilitychange', resume);

const edit = createEditScreen($('#edit'), { onClose: () => { editing = false; resume(); }, notify });

function openEditor(...args) {
  try {
    editing = true;
    $('#toast').hidden = true;
    edit.open(...args);
  } catch {
    editing = false;
    $('#edit').hidden = true;
    notify("Couldn't open the photo editor.");
  }
}

shutter.addEventListener('click', () => {
  if (!camera.ready) return;
  const photo = camera.draw(document.createElement('canvas'), rect(), Infinity, camera.mirrored);
  // Only brighten: darkening a finished photo turns blown highlights gray.
  const exposure = Math.max(0, target?.exposure ?? 0);
  clearTarget();
  openEditor(photo, photo.width, photo.height, { exposure });
});

$('#import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file);
    openEditor(bitmap, bitmap.width, bitmap.height, { date: new Date(file.lastModified) });
  } catch {
    notify("Couldn't open that photo.");
  } finally {
    e.target.value = ''; // so the same photo can be picked again
  }
});

function setAspect(name) {
  aspectName = name;
  $('#aspect').textContent = name;
  $('#camera').dataset.aspect = name;
  finderEl.style.setProperty('--aspect', ASPECTS[name]);
}
$('#aspect').addEventListener('click', () => {
  const names = Object.keys(ASPECTS);
  clearTarget();
  setAspect(names[(names.indexOf(aspectName) + 1) % names.length]);
});
$('#flip').addEventListener('click', () => { clearTarget(); startCamera(camera.mirrored ? 'environment' : 'user'); });
$('#auto').addEventListener('click', autoFrame);
$('#clear-target').addEventListener('click', clearTarget);
$('#next-shot').addEventListener('click', () => { shotIndex = (shotIndex + 1) % shots.length; useShot(); });
$('#start-button').addEventListener('click', () => startCamera());
// The page shows before this code has loaded, and a tap before now would be lost.
$('#start-button').textContent = 'Open camera';
$('#start-button').disabled = false;

steerEl.style.setProperty('--ring', `${RING_RADIUS * 200}%`);
setAspect(aspectName);
requestAnimationFrame(loop);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => notify('Offline use is not available.'));
