import test from 'node:test';
import assert from 'node:assert/strict';
import { BORDERS, getLayout } from './layout.js';
import { DEFAULT_SETTINGS, LOOKS, getLook } from './looks.js';

test('lists match the contract', () => {
  assert.equal(BORDERS.length, 6);
  assert.deepEqual(BORDERS[0], { id: 'none', name: 'None' });
  assert.ok(LOOKS.length >= 8 && LOOKS.length <= 10);
  assert.deepEqual(LOOKS[0], { id: 'none', name: 'Original' });
  assert.equal(new Set([...LOOKS, ...BORDERS].map((x) => x.name)).size, LOOKS.length + BORDERS.length);
  assert.equal(DEFAULT_SETTINGS.look, 'none');
});

test('looks keep black below white and keep white neutral in the mix', () => {
  for (const { id } of LOOKS) {
    const { lift, gain, gamma, mix } = getLook(id);
    for (let i = 0; i < 3; i++) {
      assert.ok(lift[i] >= 0 && gain[i] <= 1 && lift[i] < gain[i] && gamma[i] > 0, id);
      const row = mix.slice(i * 3, i * 3 + 3).reduce((a, b) => a + b);
      assert.ok(Math.abs(row - 1) < 0.02, `${id}: channel mix must keep white white`);
    }
  }
});

test('without limits the photo keeps its full size in every border', () => {
  for (const { id } of BORDERS) {
    for (const [w, h] of [[3024, 4032], [4032, 3024], [1000, 1000]]) {
      const { width, height, photo } = getLayout(w, h, id);
      assert.deepEqual([photo.w, photo.h], [w, h]);
      assert.ok(photo.x + w <= width && photo.y + h <= height);
    }
  }
});

test('limits apply to the whole output and never enlarge', () => {
  for (const { id } of BORDERS) {
    for (let maxSide = 200; maxSide < 1300; maxSide += 37) {
      const l = getLayout(3024, 4032, id, { maxSide });
      assert.ok(Math.max(l.width, l.height) <= maxSide);
      assert.ok(Math.max(l.width, l.height) >= maxSide - 4);
      assert.ok(Math.abs(l.photo.w / l.photo.h - 0.75) < 0.01);
    }
    const capped = getLayout(5000, 5000, id, { maxPixels: 4096 * 4096 });
    assert.ok(capped.width * capped.height <= 4096 * 4096);
    assert.equal(getLayout(300, 400, id, { maxSide: 9999 }).photo.w, 300);
  }
});

test('film strip holes run along the long sides', () => {
  const portrait = getLayout(300, 400, 'strip').photo;
  const landscape = getLayout(400, 300, 'strip').photo;
  assert.ok(portrait.x > portrait.y);
  assert.ok(landscape.y > landscape.x);
});

test('unknown names throw', () => {
  assert.throws(() => getLayout(10, 10, 'nope'), /Unknown border/);
  assert.throws(() => getLook('nope'), /Unknown look/);
});
