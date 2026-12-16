// Decides which single thing to ask of the user: turn the phone, wait for the zoom, or take the photo.
// Each step is easier to stay in than to enter, so the instruction doesn't flicker near a limit.

export const RING_RADIUS = 0.11; // share of the view's width; the circle on screen is drawn at this size
const RING_LEAVE = 0.17;
const ZOOM_ENTER = 0.08;
const ZOOM_LEAVE = 0.16;

/**
 * @param guidance from getGuidance
 * @param aspect view width / height
 * @param previous 'aim' | 'zoom' | 'ready'
 */
export function nextStep({ dx, dy, zoom }, aspect, previous) {
  const distance = Math.hypot(dx, dy / aspect);
  if (distance > (previous === 'aim' ? RING_RADIUS : RING_LEAVE)) return 'aim';
  return Math.abs(zoom - 1) > (previous === 'ready' ? ZOOM_LEAVE : ZOOM_ENTER) ? 'zoom' : 'ready';
}

/** Degrees clockwise from pointing right, for the arrow from the circle to the dot. */
export const turnAngle = ({ dx, dy }, aspect) => (Math.atan2(dy / aspect, dx) * 180) / Math.PI;
