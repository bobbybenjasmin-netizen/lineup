// Turns the tracked box into one instruction. Pure maths, no DOM.

// Share of the final picture, so an offset is judged after the zoom still to come.
const ALIGNED_OFFSET = 0.05;
const ALIGNED_ZOOM = 0.08;
// Once aligned, allow this much more error before letting go, so the shutter light doesn't flicker.
const HYSTERESIS = 1.7;
// Off-centre by more than this in the current view: aim before zooming, or the box leaves the view.
const AIM_FIRST = 0.08;
// Name both directions only when the smaller error is at least this share of the larger one.
const DIAGONAL_SHARE = 0.5;

function aimText(dx, dy) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const horizontal = dx > 0 ? 'right' : 'left';
  const vertical = dy > 0 ? 'down' : 'up';
  if (Math.min(ax, ay) >= DIAGONAL_SHARE * Math.max(ax, ay)) return `Aim ${vertical} and ${horizontal}`;
  return `Aim ${ax > ay ? horizontal : vertical}`;
}

export function getGuidance(box, { wasAligned = false } = {}) {
  if (!(box?.w > 0 && box?.h > 0)) throw new Error('getGuidance needs a box with a positive size');
  const dx = box.x + box.w / 2 - 0.5;
  const dy = box.y + box.h / 2 - 0.5;
  // The larger side decides: zooming further would push part of the box out of view.
  const zoom = 1 / Math.max(box.w, box.h);

  const slack = wasAligned ? HYSTERESIS : 1;
  const offset = Math.max(Math.abs(dx), Math.abs(dy));
  const centred = offset * zoom <= ALIGNED_OFFSET * slack;
  const sized = Math.abs(Math.log(zoom)) <= Math.log(1 + ALIGNED_ZOOM * slack);
  const aligned = centred && sized;

  let text;
  if (aligned) text = 'Hold it there';
  else if (offset > AIM_FIRST || sized) text = aimText(dx, dy);
  else text = zoom > 1 ? 'Zoom in' : 'Zoom out';
  return { dx, dy, zoom, aligned, text };
}
