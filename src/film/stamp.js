/** Draws the date stamp as glowing seven-segment digits, like the ones compact film cameras burned in. */
const DIGITS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
// Segment ends on a 1 x 2 grid.
const SEGMENTS = {
  a: [0, 0, 1, 0], b: [1, 0, 1, 1], c: [1, 1, 1, 2], d: [0, 2, 1, 2], e: [0, 1, 0, 2], f: [0, 0, 0, 1], g: [0, 1, 1, 1],
};
const MARKS = {
  "'": [0.5, 0, 0.4, 0.5], '’': [0.5, 0, 0.4, 0.5], '-': [0.1, 1, 0.9, 1], '/': [0.95, 0, 0.05, 2],
  '.': [0.35, 1.95, 0.6, 1.95],
};
const DIGIT_WIDTH = 0.5; // All sizes below are fractions of the digit height.
const ADVANCE = 0.74;
const NARROW_ADVANCE = 0.46;
const STROKE = 0.115;
const SEGMENT_GAP = 0.055;
const SLANT = -0.09;
const GLOW_PAD = 0.7;
const CORE_COLOR = '#ffb45c';
const GLOW_COLOR = '#ff4a12';
const NARROW = " '’.:";

const advanceOf = (char) => (NARROW.includes(char) ? NARROW_ADVANCE : ADVANCE);

function drawLine(ctx, [x0, y0, x1, y1], height, gap) {
  const sx = DIGIT_WIDTH * height;
  const sy = height / 2;
  const [ax, ay, bx, by] = [x0 * sx, y0 * sy, x1 * sx, y1 * sy];
  const length = Math.hypot(bx - ax, by - ay);
  const ux = ((bx - ax) / length) * gap * height;
  const uy = ((by - ay) / length) * gap * height;
  ctx.beginPath();
  ctx.moveTo(ax + ux, ay + uy);
  ctx.lineTo(bx - ux, by - uy);
  ctx.stroke();
}

function drawChar(ctx, char, height) {
  if (char >= '0' && char <= '9') {
    for (const s of DIGITS[char]) drawLine(ctx, SEGMENTS[s], height, SEGMENT_GAP);
  } else if (char === ':') {
    drawLine(ctx, [0.35, 0.6, 0.6, 0.6], height, 0);
    drawLine(ctx, [0.35, 1.4, 0.6, 1.4], height, 0);
  } else if (MARKS[char]) {
    drawLine(ctx, MARKS[char], height, 0);
  } else {
    ctx.fillText(char, 0, height);
  }
}

/** Returns a canvas with the text, and `pad`: the room around it that the glow needs. */
export function drawStamp(text, digitHeight, maxWidth) {
  const chars = [...text];
  const units = chars.reduce((sum, c) => sum + advanceOf(c), 0);
  const height = Math.max(4, Math.min(digitHeight, maxWidth / units));
  const pad = Math.ceil(height * GLOW_PAD);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(units * height) + pad * 2;
  canvas.height = Math.ceil(height) + pad * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not draw the date stamp');
  ctx.lineWidth = height * STROKE;
  ctx.font = `600 ${height * 1.2}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.strokeStyle = ctx.fillStyle = CORE_COLOR;
  ctx.shadowColor = GLOW_COLOR;
  // Two passes: a wide soft glow, then a tight one that also firms up the digits.
  for (const blur of [0.5, 0.15]) {
    ctx.shadowBlur = height * blur;
    let x = pad;
    for (const char of chars) {
      ctx.setTransform(1, 0, SLANT, 1, x - SLANT * height, pad);
      drawChar(ctx, char, height);
      x += advanceOf(char) * height;
    }
  }
  return { canvas, pad };
}
