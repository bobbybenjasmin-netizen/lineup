/**
 * Border sizes as fractions of the photo's short side, so a border looks the same in the preview
 * and the export. `shape` is the number the shader switches on.
 * For the film strip, `along` runs beside the photo's long sides, where the holes are.
 */
const BORDER_TABLE = [
  { id: 'none', name: 'None', shape: 0, pads: [0, 0, 0, 0] },
  { id: 'white', name: 'White', shape: 1, pads: [0.05, 0.05, 0.05, 0.05] },
  { id: 'rounded', name: 'Rounded', shape: 2, pads: [0.055, 0.055, 0.055, 0.055] },
  { id: 'instant', name: 'Instant', shape: 3, pads: [0.075, 0.065, 0.24, 0.065] },
  { id: 'strip', name: 'Film strip', shape: 4, along: 0.13, ends: 0.025 },
  { id: 'rough', name: 'Rough edge', shape: 5, pads: [0.07, 0.07, 0.07, 0.07] },
];

export const BORDERS = BORDER_TABLE.map(({ id, name }) => ({ id, name }));

/** Pads are [top, right, bottom, left], like CSS. */
function getPads(border, width, height) {
  if (border.pads) return border.pads;
  const { along, ends } = border;
  return height >= width ? [ends, along, ends, along] : [along, ends, along, ends];
}

/** Shrinks a size to fit the limits, never enlarges it. */
export function fitScale(width, height, { maxSide = Infinity, maxPixels = Infinity }) {
  return Math.min(1, maxSide / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
}

/**
 * Places the photo inside its border. The photo is never cropped: the border goes around it, so
 * the output is larger than the photo. Limits apply to the whole output.
 */
export function getLayout(photoWidth, photoHeight, borderId, limits = {}) {
  const border = BORDER_TABLE.find((b) => b.id === borderId);
  if (!border) throw new Error(`Unknown border "${borderId}"`);
  const pads = getPads(border, photoWidth, photoHeight);
  const short = Math.min(photoWidth, photoHeight);
  const place = (scale) => {
    const [top, right, bottom, left] = pads.map((p) => Math.round(p * short * scale));
    const w = Math.max(1, Math.round(photoWidth * scale));
    const h = Math.max(1, Math.round(photoHeight * scale));
    return { width: left + w + right, height: top + h + bottom, photo: { x: left, y: top, w, h }, shape: border.shape };
  };
  const full = place(1);
  let scale = fitScale(full.width, full.height, limits);
  let layout = place(scale);
  // Rounding each part can push the total a pixel or two over a hard limit.
  while (fitScale(layout.width, layout.height, limits) < 1) {
    scale *= 0.999;
    layout = place(scale);
  }
  return layout;
}
