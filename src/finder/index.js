// Auto frame and live guidance. Interface: src/contracts.js.

import { composeShots } from './compose.js';
import { detect, loadDetectors } from './detect.js';
import { createReader, fitShortSide, makeCanvas, toGray } from './pixels.js';
import { createGrayTracker, TRACK_SHORT_SIDE } from './tracker.js';

export { getGuidance } from './guidance.js';

const DETECT_SHORT_SIDE = 480;
const COMPOSE_SHORT_SIDE = 96;

let loading = null;

export function initFinder(options) {
  loading ??= loadDetectors(options).then((detectors) => {
    // Let a later call try again, for example once the phone is back online.
    if (!detectors) loading = null;
    return { detectors };
  });
  return loading;
}

export async function findShots(source, { aspect }) {
  const size = fitShortSide(source.width, source.height, Math.min(DETECT_SHORT_SIDE, source.width, source.height));
  const still = makeCanvas(size.width, size.height);
  still.getContext('2d').drawImage(source, 0, 0, size.width, size.height);

  const small = fitShortSide(size.width, size.height, COMPOSE_SHORT_SIDE);
  const rgba = createReader()(still, small.width, small.height);
  return composeShots({ rgba, ...small }, detect(still), aspect);
}

export function createTracker(source, box) {
  const read = createReader();
  const grab = (from) => {
    const { width, height } = fitShortSide(from.width, from.height, TRACK_SHORT_SIDE);
    return toGray(read(from, width, height), width, height);
  };
  let tracker = createGrayTracker(grab(source), box);
  return {
    update(next) {
      if (!tracker) throw new Error('This tracker was stopped');
      return tracker.update(grab(next));
    },
    stop() {
      tracker = null;
    },
  };
}
