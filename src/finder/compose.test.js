import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASPECTS } from '../contracts.js';
import { composeShots } from './compose.js';

const W = 96;
const H = 128;

function paint(colourAt) {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) rgba.set([...colourAt(x / W, y / H), 255], (y * W + x) * 4);
  }
  return { rgba, width: W, height: H };
}
const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
const contains = (outer, b) => outer.x <= b.x + 0.02 && outer.y <= b.y + 0.02
  && outer.x + outer.w >= b.x + b.w - 0.02 && outer.y + outer.h >= b.y + b.h - 0.02;

const SUBJECT = { x: 0.55, y: 0.5, w: 0.2, h: 0.18 };
const withSubject = paint((x, y) => (inside(SUBJECT, x, y) ? [220, 60, 40] : [110, 120, 125]));
const plain = paint(() => [128, 128, 128]);

function assertValid(shots, aspect) {
  assert.ok(shots.length >= 1 && shots.length <= 3);
  shots.forEach((s, i) => {
    const { x, y, w, h } = s.box;
    assert.ok(x >= -1e-9 && y >= -1e-9 && x + w <= 1 + 1e-9 && y + h <= 1 + 1e-9, JSON.stringify(s.box));
    assert.ok(Math.abs((w * W) / (h * H) - aspect) < 1e-6);
    assert.ok(s.score >= 0 && s.score <= 1 && s.exposure >= -1 && s.exposure <= 1);
    const words = s.label.split(' ').length;
    assert.ok(words >= 2 && words <= 4, s.label);
    assert.match(s.reason, /^[A-Z].*\.$/);
    if (i) assert.ok(s.score <= shots[i - 1].score);
  });
}

test('every aspect gives valid shots, with and without detections', () => {
  const detections = [
    { name: 'person', box: { x: 0.3, y: 0.2, w: 0.3, h: 0.75 } },
    { name: 'face', box: { x: 0.4, y: 0.24, w: 0.1, h: 0.1 } },
  ];
  for (const aspect of [...Object.values(ASPECTS), 16 / 9]) {
    for (const image of [withSubject, plain]) {
      assertValid(composeShots(image, [], aspect), aspect);
      assertValid(composeShots(image, detections, aspect), aspect);
    }
  }
});

test('frames a standout subject without detectors', () => {
  const shots = composeShots(withSubject, [], 3 / 4);
  for (const s of shots) assert.ok(contains(s.box, SUBJECT), JSON.stringify(s));
  assert.ok(Math.max(shots[0].box.w, shots[0].box.h) < 0.8, 'should move in on the subject');
});

test('a face sits in the upper half of every portrait', () => {
  const face = { x: 0.45, y: 0.3, w: 0.12, h: 0.1 };
  const shots = composeShots(plain, [{ name: 'face', box: face }], 3 / 4);
  for (const s of shots) {
    assert.ok(contains(s.box, face));
    assert.ok((face.y + face.h / 2 - s.box.y) / s.box.h < 0.5, JSON.stringify(s));
  }
});

test('a large object still gives a first shot that moves in', () => {
  const large = [{ name: 'vase', box: { x: 0.15, y: 0.12, w: 0.7, h: 0.75 } }];
  const { box } = composeShots(withSubject, large, 3 / 4)[0];
  assert.ok(Math.max(box.w, box.h) < 0.9, JSON.stringify(box));
});

test('two people can be framed together', () => {
  const people = [0.15, 0.5].map((x) => ({ name: 'person', box: { x, y: 0.3, w: 0.28, h: 0.6 } }));
  const together = composeShots(plain, people, 3 / 4).find((s) => s.label === 'Everyone in');
  assert.ok(together && people.every((p) => contains(together.box, p.box)));
});

test('puts a horizon on a third', () => {
  const sea = paint((x, y) => (y < 0.5 ? [190, 205, 220] : [40, 70, 90]));
  const shot = composeShots(sea, [], 1).find((s) => s.label === 'Level horizon');
  assert.ok(shot);
  const line = (0.5 - shot.box.y) / shot.box.h;
  assert.ok(Math.min(Math.abs(line - 1 / 3), Math.abs(line - 2 / 3)) < 0.06);
});

test('brightens dark views and darkens bright ones', () => {
  assert.ok(composeShots(paint(() => [30, 30, 30]), [], 1)[0].exposure > 0.5);
  assert.ok(composeShots(paint(() => [235, 235, 235]), [], 1)[0].exposure < -0.5);
});

test('rejects a bad aspect', () => {
  assert.throws(() => composeShots(plain, [], 0), /aspect/);
});
