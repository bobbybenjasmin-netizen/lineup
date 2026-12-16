// Pure geometry between the whole camera frame and the part of it shown in the viewfinder.

/** The centred part of the frame that is visible, normalised to the frame. */
export function viewRect(frameW, frameH, aspect, zoom) {
  const frameAspect = frameW / frameH;
  const w = (frameAspect > aspect ? aspect / frameAspect : 1) / zoom;
  const h = (frameAspect > aspect ? 1 : frameAspect / aspect) / zoom;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

const mirrorBox = (b) => ({ ...b, x: 1 - b.x - b.w });

export function frameToView(box, rect, mirrored) {
  const b = { x: (box.x - rect.x) / rect.w, y: (box.y - rect.y) / rect.h, w: box.w / rect.w, h: box.h / rect.h };
  return mirrored ? mirrorBox(b) : b;
}

export function viewToFrame(box, rect, mirrored) {
  const b = mirrored ? mirrorBox(box) : box;
  return { x: rect.x + b.x * rect.w, y: rect.y + b.y * rect.h, w: b.w * rect.w, h: b.h * rect.h };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * A box with the viewfinder's own proportions (so w === h once normalised), dragged from one
 * corner towards another, never smaller than minSize and never outside the view.
 */
export function dragBox(from, to, minSize) {
  const size = clamp(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)), minSize, 1);
  const x = to.x < from.x ? from.x - size : from.x;
  const y = to.y < from.y ? from.y - size : from.y;
  return { x: clamp(x, 0, 1 - size), y: clamp(y, 0, 1 - size), w: size, h: size };
}

/** Grow a box around its centre until it is at least minSize, keeping it inside the view. */
export function growBox(box, minSize) {
  const scale = Math.max(1, minSize / Math.min(box.w, box.h));
  const w = Math.min(1, box.w * scale);
  const h = Math.min(1, box.h * scale);
  return { x: clamp(box.x + (box.w - w) / 2, 0, 1 - w), y: clamp(box.y + (box.h - h) / 2, 0, 1 - h), w, h };
}
