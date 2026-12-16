import test from 'node:test';
import assert from 'node:assert/strict';
import { viewRect, frameToView, viewToFrame, dragBox, growBox } from './view.js';

const near = (a, b) => Object.keys(b).forEach((k) => assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k}: ${a[k]} vs ${b[k]}`));

test('view is a centred crop with the requested pixel aspect', () => {
  for (const [w, h] of [[1080, 1920], [1920, 1080]]) {
    const r = viewRect(w, h, 3 / 4, 2);
    assert.ok(Math.abs((r.w * w) / (r.h * h) - 3 / 4) < 1e-9);
    near({ cx: r.x + r.w / 2, cy: r.y + r.h / 2 }, { cx: 0.5, cy: 0.5 });
  }
});

test('frame and view coordinates round-trip, mirrored or not', () => {
  const r = viewRect(1080, 1920, 4 / 5, 1.5);
  const box = { x: 0.1, y: 0.2, w: 0.3, h: 0.3 };
  for (const m of [false, true]) near(frameToView(viewToFrame(box, r, m), r, m), box);
});

test('dragged box keeps proportions, minimum size and stays inside', () => {
  near(dragBox({ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.3 }, 0.25), { x: 0.2, y: 0.2, w: 0.4, h: 0.4 });
  near(dragBox({ x: 0.9, y: 0.9 }, { x: 0.91, y: 0.91 }, 0.25), { x: 0.75, y: 0.75, w: 0.25, h: 0.25 });
});

test('small box grows around its centre', () => {
  near(growBox({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, 0.4), { x: 0.3, y: 0.3, w: 0.4, h: 0.4 });
});
