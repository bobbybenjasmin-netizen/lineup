import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGrayTracker } from './tracker.js';

const W = 144;
const H = 192;
const BOX = { x: 0.3, y: 0.35, w: 0.3, h: 0.3 };

function makeRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

// A made-up scene: overlapping soft-edged blocks, spread well past the first view so it can move freely.
function makeScene(seed) {
  const random = makeRandom(seed);
  const blocks = Array.from({ length: 260 }, () => ({
    x: random() * 440 - 150, y: random() * 500 - 150, w: 6 + random() * 40, h: 6 + random() * 40, v: random() * 160 - 80,
  }));
  // Real things have small detail too, which is what remains in view after zooming in.
  for (let i = 0; i < 900; i++) {
    blocks.push({ x: random() * 240 - 50, y: random() * 290 - 50, w: 2 + random() * 5, h: 2 + random() * 5, v: random() * 100 - 50 });
  }
  const ramp = (d) => Math.min(Math.max(d + 0.5, 0), 1);
  return (x, y) => {
    let value = 120;
    for (const b of blocks) {
      if (x < b.x - 1 || x > b.x + b.w + 1 || y < b.y - 1 || y > b.y + b.h + 1) continue;
      value += b.v * ramp(x - b.x) * ramp(b.x + b.w - x) * ramp(y - b.y) * ramp(b.y + b.h - y);
    }
    return value;
  };
}

// What the camera sees after the scene grew by scale, rolled by angle about the centre, then moved by (dx, dy) pixels.
function view(scene, { dx = 0, dy = 0, scale = 1, angle = 0, gain = 1, lift = 0, noise = 0 } = {}) {
  const random = makeRandom(7);
  const data = new Float32Array(W * H);
  const c = Math.cos(angle) / scale;
  const s = Math.sin(angle) / scale;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x + 0.5 - W / 2 - dx;
      const v = y + 0.5 - H / 2 - dy;
      const value = scene(c * u + s * v + W / 2, -s * u + c * v + H / 2) * gain + lift + (random() - 0.5) * noise;
      data[y * W + x] = Math.min(Math.max(value, 0), 255);
    }
  }
  return { data, width: W, height: H };
}

function assertNear(result, pose, tolerance = 0.012) {
  const { dx = 0, dy = 0, scale = 1, angle = 0 } = pose;
  const u = (BOX.x + BOX.w / 2 - 0.5) * W;
  const v = (BOX.y + BOX.h / 2 - 0.5) * H;
  const cx = 0.5 + (scale * (Math.cos(angle) * u - Math.sin(angle) * v) + dx) / W;
  const cy = 0.5 + (scale * (Math.sin(angle) * u + Math.cos(angle) * v) + dy) / H;
  const { box } = result;
  const detail = `${JSON.stringify(pose)} gave ${JSON.stringify(result)}, wanted centre ${cx}, ${cy}`;
  assert.equal(result.lost, false, detail);
  assert.ok(Math.abs(box.x + box.w / 2 - cx) < tolerance, detail);
  assert.ok(Math.abs(box.y + box.h / 2 - cy) < tolerance, detail);
  assert.ok(Math.abs(box.w / (BOX.w * scale) - 1) < 0.03, detail);
}

const scene = makeScene(11);

test('follows a shifted image', () => {
  for (const pose of [{ dx: 5, dy: -3 }, { dx: -30, dy: 12 }, { dx: 25, dy: 40 }]) {
    const result = createGrayTracker(view(scene), BOX).update(view(scene, pose));
    assertNear(result, pose);
    assert.ok(result.confidence > 0.6);
  }
});

test('follows zoom, roll, brightness change and noise', () => {
  for (const pose of [{ scale: 1.1 }, { angle: 0.06, dx: 8 }, { dx: 6, gain: 0.7, lift: 20 }, { dy: 9, noise: 16 }]) {
    assertNear(createGrayTracker(view(scene), BOX).update(view(scene, pose)), pose);
  }
});

test('stays on target through a long move that ends with the box filling the view', () => {
  const tracker = createGrayTracker(view(scene), BOX);
  const steps = 60;
  const scale = 1 / BOX.w;
  const dx = -(BOX.x + BOX.w / 2 - 0.5) * W * scale;
  const dy = -(BOX.y + BOX.h / 2 - 0.5) * H * scale;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const pose = { dx: dx * t, dy: dy * t, scale: scale ** t, angle: 0.05 * Math.sin(6 * t), noise: 8 };
    assertNear(tracker.update(view(scene, pose)), pose, 0.03);
  }
});

test('reports lost on another scene, then finds the first one again', () => {
  const tracker = createGrayTracker(view(scene), BOX);
  const other = makeScene(99);
  let result;
  for (let i = 0; i < 10; i++) result = tracker.update(view(other, { dx: i }));
  assert.equal(result.lost, true);
  assert.equal(result.confidence, 0);
  const pose = { dx: 14, dy: -10 };
  for (let i = 0; i < 2; i++) result = tracker.update(view(scene, pose));
  assertNear(result, pose);
});

test('a blank view is lost, not guessed', () => {
  const blank = { data: new Float32Array(W * H).fill(90), width: W, height: H };
  const tracker = createGrayTracker(blank, BOX);
  let result;
  for (let i = 0; i < 8; i++) result = tracker.update(blank);
  assert.equal(result.lost, true);
  assert.ok(Math.abs(result.box.x - BOX.x) < 1e-6);
});

test('a turned phone is reported as lost', () => {
  const turned = { data: new Float32Array(W * H), width: H, height: W };
  assert.equal(createGrayTracker(view(scene), BOX).update(turned).lost, true);
});

test('an update is quick', () => {
  const tracker = createGrayTracker(view(scene), BOX);
  const frames = Array.from({ length: 40 }, (_, i) => view(scene, { dx: i, dy: i / 2 }));
  const times = frames.map((frame) => {
    const start = performance.now();
    tracker.update(frame);
    return performance.now() - start;
  });
  const median = times.sort((a, b) => a - b)[20];
  assert.ok(median < 12, `median ${median} ms`);
});
