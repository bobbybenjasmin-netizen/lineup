/**
 * Our own colour looks, as numbers. Each look is applied in this order:
 *   mix       3x3 channel mix in linear light, one row per output channel (moves hues, or makes mono)
 *   contrast  S-curve amount
 *   gamma     per-channel midtones (below 1 = more of that colour)
 *   lift/gain per-channel black and white points, which tint the shadows and highlights
 *   saturation
 * Looks only change colour and tone. Grain, glow and the rest stay under their own sliders.
 */
const SAME = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mono = (r, g, b) => [r, g, b, r, g, b, r, g, b];

const LOOK_TABLE = [
  { id: 'none', name: 'Original', mix: SAME, contrast: 0, gamma: [1, 1, 1], lift: [0, 0, 0], gain: [1, 1, 1], saturation: 1 },
  { id: 'honey', name: 'Honey', mix: SAME, contrast: 0.25, gamma: [0.9, 0.97, 1.08], lift: [0.05, 0.035, 0.03], gain: [1, 0.965, 0.86], saturation: 0.95 },
  { id: 'coastal', name: 'Coastal', mix: SAME, contrast: 0.05, gamma: [1.02, 0.91, 0.87], lift: [0.03, 0.055, 0.07], gain: [0.965, 0.99, 1], saturation: 0.86 },
  { id: 'meadow', name: 'Meadow', mix: [0.9, 0.12, -0.02, 0.03, 0.94, 0.03, 0, 0.14, 0.86], contrast: 0.14, gamma: [0.94, 0.92, 1], lift: [0.04, 0.05, 0.035], gain: [0.985, 0.985, 0.92], saturation: 0.86 },
  { id: 'carnival', name: 'Carnival', mix: [1.08, -0.06, -0.02, -0.03, 1.05, -0.02, -0.02, -0.06, 1.08], contrast: 0.4, gamma: [0.93, 0.97, 1], lift: [0.015, 0.01, 0.02], gain: [1, 0.985, 0.95], saturation: 1.12 },
  { id: 'dusk', name: 'Dusk', mix: SAME, contrast: 0.2, gamma: [0.9, 1.03, 0.94], lift: [0.07, 0.03, 0.1], gain: [1, 0.945, 0.9], saturation: 0.95 },
  { id: 'postcard', name: 'Postcard', mix: SAME, contrast: 0, gamma: [0.9, 0.96, 1.02], lift: [0.14, 0.11, 0.1], gain: [0.97, 0.93, 0.8], saturation: 0.72 },
  { id: 'midnight', name: 'Midnight', mix: SAME, contrast: 0.35, gamma: [1.1, 0.98, 0.87], lift: [0, 0.025, 0.06], gain: [0.98, 1, 0.98], saturation: 1.02 },
  { id: 'silver', name: 'Silver', mix: mono(0.3, 0.55, 0.15), contrast: 0.12, gamma: [0.9, 0.91, 0.93], lift: [0.05, 0.046, 0.04], gain: [0.98, 0.97, 0.945], saturation: 1 },
  { id: 'soot', name: 'Soot', mix: mono(0.5, 0.42, 0.08), contrast: 0.85, gamma: [1, 1, 1], lift: [0.012, 0.012, 0.014], gain: [1, 1, 1], saturation: 1 },
];

export const LOOKS = LOOK_TABLE.map(({ id, name }) => ({ id, name }));

export function getLook(id) {
  const look = LOOK_TABLE.find((l) => l.id === id);
  if (!look) throw new Error(`Unknown look "${id}"`);
  return look;
}

export const DEFAULT_SETTINGS = Object.freeze({
  look: 'none', strength: 1,
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  fade: 0, temperature: 0, tint: 0, saturation: 0,
  grain: 0, halation: 0, glow: 0, leak: 0, dust: 0, vignette: 0,
  border: 'none', dateStamp: '',
});
