import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getGuidance } from './guidance.js';

const at = (cx, cy, size) => ({ x: cx - size / 2, y: cy - size / 2, w: size, h: size });

test('aims towards the box', () => {
  assert.equal(getGuidance(at(0.7, 0.5, 0.5)).text, 'Aim right');
  assert.equal(getGuidance(at(0.3, 0.5, 0.5)).text, 'Aim left');
  assert.equal(getGuidance(at(0.5, 0.3, 0.5)).text, 'Aim up');
  assert.equal(getGuidance(at(0.5, 0.7, 0.5)).text, 'Aim down');
  assert.equal(getGuidance(at(0.3, 0.3, 0.5)).text, 'Aim up and left');
  const g = getGuidance(at(0.7, 0.4, 0.5));
  assert.ok(Math.abs(g.dx - 0.2) < 1e-9 && Math.abs(g.dy + 0.1) < 1e-9);
});

test('asks for zoom once centred', () => {
  const g = getGuidance(at(0.5, 0.5, 0.5));
  assert.equal(g.text, 'Zoom in');
  assert.equal(g.zoom, 2);
  assert.equal(getGuidance(at(0.5, 0.5, 1.4)).text, 'Zoom out');
});

test('a box of another shape is judged by its longer side', () => {
  const g = getGuidance({ x: 0.2, y: 0, w: 0.6, h: 1 });
  assert.equal(g.zoom, 1);
  assert.equal(g.aligned, true);
});

test('aligned state has slack in every direction', () => {
  assert.deepEqual(getGuidance(at(0.5, 0.5, 1)), { dx: 0, dy: 0, zoom: 1, aligned: true, text: 'Hold it there' });
  for (const nearly of [at(0.57, 0.5, 1), at(0.5, 0.5, 0.9), at(0.5, 0.5, 1.11)]) {
    assert.equal(getGuidance(nearly).aligned, false);
    assert.equal(getGuidance(nearly, { wasAligned: true }).aligned, true);
  }
  assert.equal(getGuidance(at(0.62, 0.5, 1), { wasAligned: true }).aligned, false);
});

test('following the instructions always ends aligned', () => {
  for (const [cx, cy, size] of [[0.25, 0.3, 0.4], [0.8, 0.7, 0.35], [0.45, 0.56, 0.5], [0.5, 0.4, 1.5]]) {
    let box = { cx, cy, size };
    let g;
    for (let i = 0; i < 400; i++) {
      g = getGuidance(at(box.cx, box.cy, box.size));
      if (g.aligned) break;
      if (g.text.includes('right')) box.cx -= 0.01;
      if (g.text.includes('left')) box.cx += 0.01;
      if (g.text.includes('down')) box.cy -= 0.01;
      if (g.text.includes('up')) box.cy += 0.01;
      const k = { 'Zoom in': 1.02, 'Zoom out': 1 / 1.02 }[g.text] ?? 1;
      box = { cx: 0.5 + (box.cx - 0.5) * k, cy: 0.5 + (box.cy - 0.5) * k, size: box.size * k };
    }
    assert.ok(g.aligned, `stuck at ${JSON.stringify(box)}: ${g.text}`);
  }
});

test('rejects an empty box', () => {
  assert.throws(() => getGuidance({ x: 0, y: 0, w: 0, h: 0 }), /positive size/);
});
