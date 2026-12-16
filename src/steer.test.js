import test from 'node:test';
import assert from 'node:assert/strict';
import { nextStep, turnAngle } from './steer.js';

const g = (dx, dy = 0, zoom = 1) => ({ dx, dy, zoom });

test('asks for aim first, then zoom, then the photo', () => {
  assert.equal(nextStep(g(0.3, 0, 2), 0.75, 'aim'), 'aim');
  assert.equal(nextStep(g(0.05, 0, 2), 0.75, 'aim'), 'zoom');
  assert.equal(nextStep(g(0.05), 0.75, 'zoom'), 'ready');
});

test('does not flicker near a limit', () => {
  assert.equal(nextStep(g(0.14), 0.75, 'aim'), 'aim');
  assert.equal(nextStep(g(0.14), 0.75, 'ready'), 'ready');
  assert.equal(nextStep(g(0, 0, 1.12), 0.75, 'ready'), 'ready');
  assert.equal(nextStep(g(0, 0, 1.12), 0.75, 'zoom'), 'zoom');
});

test('arrow points to the dot on screen', () => {
  assert.equal(turnAngle(g(0.2), 0.75), 0);
  assert.equal(turnAngle(g(0, 0.2), 0.75), 90);
  assert.equal(Math.abs(turnAngle(g(-0.2), 0.75)), 180);
});
