import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSES, CATEGORIES, renderPose } from './index.js';

test('20 unique poses with valid fields', () => {
  assert.equal(POSES.length, 20);
  assert.equal(new Set(POSES.map((p) => p.id)).size, 20);
  for (const p of POSES) {
    assert.ok(p.name && p.tip, p.id);
    assert.ok(CATEGORIES.includes(p.category), p.id);
  }
  for (const c of CATEGORIES) assert.ok(POSES.some((p) => p.category === c), c);
});

test('renderPose returns a viewBox 0 0 300 400 svg, mirrors and rejects unknown ids', () => {
  for (const p of POSES) {
    const svg = renderPose(p.id);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 300 400"/);
    assert.ok(svg.endsWith('</svg>'));
  }
  assert.match(renderPose('jump', { mirror: true }), /scale\(-1 1\)/);
  assert.throws(() => renderPose('nope'), /Unknown pose/);
});
