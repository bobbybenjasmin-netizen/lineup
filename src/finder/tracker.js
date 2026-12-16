// Keeps a box stuck to the scene while the phone moves. Pure maths on greyscale images.
//
// Each frame: (1) compare tiny versions of the last and current frame for the rough move, (2) match small
// patches from a stored key frame around that guess, (3) fit one shift + scale + roll to the patches that agree.
// Scenes too smooth for patches (walls, sky, cloth) are matched as one whole picture instead.
// Matching a key frame instead of only the last frame stops small errors from adding up.

import { boxBlur, halve, sample } from './pixels.js';

export const TRACK_SHORT_SIDE = 144;

const LEVELS = 4;
const COARSE_LEVEL = 3;
const CHECK_LEVEL = 2;
const PATCH_RADIUS = 4;
const PATCH_SIZE = (2 * PATCH_RADIUS + 1) ** 2;
// Patches must fit inside the half-size level too.
const EDGE_MARGIN = 2 * (PATCH_RADIUS + 1);

const FRAME_CELLS = 8;
const BOX_CELLS = 6;
const POINT_SPACING = 4;
// Weakest texture worth matching; below this it is mostly sensor noise.
const MIN_TEXTURE = 6;
const MIN_POINTS = 8;
// Near and far things move differently, so what is inside the box counts more.
const BOX_POINT_WEIGHT = 2;

const REFINE_STEPS = 6;
const MIN_SIMILARITY = 0.6;
const FIT_TRIES = 50;
const LOOSE_FIT_PX = 4;
const TIGHT_FIT_PX = 2;

const MOVE_SCALES = [0.92, 1, 1.09];
const SEARCH_SCALES = [0.63, 0.8, 1, 1.25, 1.6];
const MIN_OVERLAP = 0.4;
const COARSE_KEEP = 5;
const TRIES_PER_FRAME = 2;
const TRUSTED_COARSE = 0.85;
// Along a plain edge many moves fit equally well; this tips the choice to the smallest one.
const MOVE_PENALTY = 0.001;

const WHOLE_STEPS = 8;
const WHOLE_MIN_SIMILARITY = 0.93;
// How far, as a share of the view, the box may have slid unnoticed since the first frame. Past this it drifts
// off while each match still looks good, so it is better to report it as lost. Set by trying real photos.
const MAX_DOUBT = 0.07;
// Whole-picture matches are less certain than agreeing patches, so their confidence stops here.
const WHOLE_MAX_CONFIDENCE = 0.7;

const MIN_CONFIDENCE = 0.35;
const FRAMES_UNTIL_LOST = 6;
const NEW_KEY_CONFIDENCE = 0.5;
const NEW_KEY_SCALE = 1.25;
const NEW_KEY_VISIBLE = 0.6;

// A move is x' = a x - b y + tx, y' = b x + a y + ty.
const IDENTITY = { a: 1, b: 0, tx: 0, ty: 0 };

const applyMove = (m, x, y) => ({ x: m.a * x - m.b * y + m.tx, y: m.b * x + m.a * y + m.ty });

function compose(second, first) {
  const shift = applyMove(second, first.tx, first.ty);
  return {
    a: second.a * first.a - second.b * first.b,
    b: second.b * first.a + second.a * first.b,
    tx: shift.x,
    ty: shift.y,
  };
}

function buildPyramid(gray) {
  const levels = [gray];
  for (let i = 1; i < LEVELS; i++) levels.push(halve(levels[i - 1]));
  return levels;
}

function scaleAboutCentre(image, scale) {
  const { width, height } = image;
  const data = new Float32Array(width * height);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = (y + 0.5 - height / 2) / scale + height / 2;
    for (let x = 0; x < width; x++) {
      const sx = (x + 0.5 - width / 2) / scale + width / 2;
      if (sx < 0 || sy < 0 || sx > width || sy > height) continue;
      const i = y * width + x;
      data[i] = sample(image, sx, sy);
      mask[i] = 1;
    }
  }
  return { data, mask, width, height };
}

/** Similarity (-1..1) of a scaled image, shifted by whole pixels, with the current one. */
function compareShifted({ data, mask, width, height }, cur, shiftX, shiftY) {
  const x0 = Math.max(0, -shiftX);
  const x1 = Math.min(width, width - shiftX);
  const y0 = Math.max(0, -shiftY);
  const y1 = Math.min(height, height - shiftY);
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = y0; y < y1; y++) {
    let i = y * width + x0;
    let j = (y + shiftY) * width + x0 + shiftX;
    for (let x = x0; x < x1; x++, i++, j++) {
      if (!mask[i]) continue;
      const a = data[i];
      const b = cur.data[j];
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
  }
  if (n < MIN_OVERLAP * width * height) return -1;
  const varA = saa - sa * sa / n;
  const varB = sbb - sb * sb / n;
  // One grey level of spread per pixel is as good as blank.
  if (varA < n || varB < n) return -1;
  return (sab - sa * sb / n) / Math.sqrt(varA * varB);
}

/** Rough moves from ref to cur, best first. */
function coarseMoves(refLevels, curLevels, scales) {
  const ref = refLevels[COARSE_LEVEL];
  const cur = curLevels[COARSE_LEVEL];
  const reachX = Math.floor(ref.width * (1 - MIN_OVERLAP));
  const reachY = Math.floor(ref.height * (1 - MIN_OVERLAP));
  const found = [];
  for (const scale of scales) {
    const scaled = scaleAboutCentre(ref, scale);
    for (let dy = -reachY; dy <= reachY; dy++) {
      for (let dx = -reachX; dx <= reachX; dx++) {
        const score = compareShifted(scaled, cur, dx, dy);
        if (score > 0) found.push({ scale, dx, dy, score: score - MOVE_PENALTY * Math.hypot(dx, dy) });
      }
    }
  }
  found.sort((p, q) => q.score - p.score);

  const kept = [];
  for (const f of found) {
    if (kept.length === COARSE_KEEP) break;
    const repeat = kept.some((k) => k.scale === f.scale && Math.abs(k.dx - f.dx) <= 1 && Math.abs(k.dy - f.dy) <= 1);
    if (!repeat) kept.push(f);
  }

  // Judge the best few again at twice the detail.
  const checkRef = refLevels[CHECK_LEVEL];
  const checkCur = curLevels[CHECK_LEVEL];
  const pixel = 2 ** CHECK_LEVEL;
  const cx = checkRef.width * pixel / 2;
  const cy = checkRef.height * pixel / 2;
  const scaledBy = new Map();
  const moves = kept.map(({ scale, dx: roughX, dy: roughY }) => {
    if (!scaledBy.has(scale)) scaledBy.set(scale, scaleAboutCentre(checkRef, scale));
    let best = { score: -1, dx: 2 * roughX, dy: 2 * roughY };
    for (let dy = 2 * roughY - 1; dy <= 2 * roughY + 1; dy++) {
      for (let dx = 2 * roughX - 1; dx <= 2 * roughX + 1; dx++) {
        const score = compareShifted(scaledBy.get(scale), checkCur, dx, dy);
        if (score > best.score) best = { score, dx, dy };
      }
    }
    const move = { a: scale, b: 0, tx: cx * (1 - scale) + best.dx * pixel, ty: cy * (1 - scale) + best.dy * pixel };
    return { score: best.score, move };
  });
  return moves.sort((p, q) => q.score - p.score);
}

/** Corner strength: the weaker of the two texture directions, so plain edges score low. */
function cornerStrength({ data, width, height }) {
  const xx = new Float32Array(data.length);
  const yy = new Float32Array(data.length);
  const xy = new Float32Array(data.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx = (data[i + 1] - data[i - 1]) / 2;
      const gy = (data[i + width] - data[i - width]) / 2;
      xx[i] = gx * gx;
      yy[i] = gy * gy;
      xy[i] = gx * gy;
    }
  }
  const sxx = boxBlur(xx, width, height, 2);
  const syy = boxBlur(yy, width, height, 2);
  const sxy = boxBlur(xy, width, height, 2);
  return sxx.map((v, i) => (v + syy[i]) / 2 - Math.hypot((v - syy[i]) / 2, sxy[i]));
}

/** The strongest corner in each cell of a grid over the box, then of a grid over the whole frame. */
function pickPoints(image, box) {
  const strength = cornerStrength(image);
  const { width, height } = image;
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const points = [];

  function addFromGrid(x0, y0, w, h, cells) {
    for (let cell = 0; cell < cells * cells; cell++) {
      const col = cell % cells;
      const row = (cell - col) / cells;
      const xStart = Math.max(EDGE_MARGIN, Math.round(x0 + w * col / cells));
      const xEnd = Math.min(width - EDGE_MARGIN, Math.round(x0 + w * (col + 1) / cells));
      const yStart = Math.max(EDGE_MARGIN, Math.round(y0 + h * row / cells));
      const yEnd = Math.min(height - EDGE_MARGIN, Math.round(y0 + h * (row + 1) / cells));
      let best = MIN_TEXTURE;
      let at = null;
      for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
          if (strength[y * width + x] > best) {
            best = strength[y * width + x];
            at = { x: x + 0.5, y: y + 0.5 };
          }
        }
      }
      if (!at) continue;
      if (points.some((p) => Math.abs(p.x - at.x) < POINT_SPACING && Math.abs(p.y - at.y) < POINT_SPACING)) continue;
      const inside = at.x >= left && at.x <= left + box.w && at.y >= top && at.y <= top + box.h;
      points.push({ ...at, weight: inside ? BOX_POINT_WEIGHT : 1 });
    }
  }
  addFromGrid(left, top, box.w, box.h, BOX_CELLS);
  addFromGrid(0, 0, width, height, FRAME_CELLS);
  return points;
}

/** Takes out brightness and contrast in place. Returns the old contrast, or 0 if the patch is blank. */
function normalise(values) {
  let mean = 0;
  for (let i = 0; i < PATCH_SIZE; i++) mean += values[i];
  mean /= PATCH_SIZE;
  let energy = 0;
  for (let i = 0; i < PATCH_SIZE; i++) {
    values[i] -= mean;
    energy += values[i] * values[i];
  }
  const contrast = Math.sqrt(energy);
  if (contrast < 1e-3) return 0;
  for (let i = 0; i < PATCH_SIZE; i++) values[i] /= contrast;
  return contrast;
}

/** A normalised patch with its slopes, ready for repeated matching. Null if it can't fix a position. */
function makeTemplate(image, x, y) {
  const values = new Float32Array(PATCH_SIZE);
  const gx = new Float32Array(PATCH_SIZE);
  const gy = new Float32Array(PATCH_SIZE);
  let i = 0;
  for (let dy = -PATCH_RADIUS; dy <= PATCH_RADIUS; dy++) {
    for (let dx = -PATCH_RADIUS; dx <= PATCH_RADIUS; dx++, i++) {
      values[i] = sample(image, x + dx, y + dy);
      gx[i] = (sample(image, x + dx + 1, y + dy) - sample(image, x + dx - 1, y + dy)) / 2;
      gy[i] = (sample(image, x + dx, y + dy + 1) - sample(image, x + dx, y + dy - 1)) / 2;
    }
  }
  const contrast = normalise(values);
  if (!contrast) return null;
  let hxx = 0, hyy = 0, hxy = 0;
  for (i = 0; i < PATCH_SIZE; i++) {
    gx[i] /= contrast;
    gy[i] /= contrast;
    hxx += gx[i] * gx[i];
    hyy += gy[i] * gy[i];
    hxy += gx[i] * gy[i];
  }
  const det = hxx * hyy - hxy * hxy;
  if (det < 1e-9) return null;
  return { values, gx, gy, ixx: hyy / det, iyy: hxx / det, ixy: -hxy / det };
}

// Reused for every match to avoid thousands of small allocations per second.
const patch = new Float32Array(PATCH_SIZE);

function readPatch(image, x, y, move) {
  let i = 0;
  for (let dy = -PATCH_RADIUS; dy <= PATCH_RADIUS; dy++) {
    for (let dx = -PATCH_RADIUS; dx <= PATCH_RADIUS; dx++, i++) {
      patch[i] = sample(image, x + move.a * dx - move.b * dy, y + move.b * dx + move.a * dy);
    }
  }
  return normalise(patch) > 0;
}

/** Slides one patch to its best match near (x, y). Positions are in this level's pixels. */
function matchPatch(template, image, x, y, move) {
  const reach = PATCH_RADIUS * Math.hypot(move.a, move.b);
  let px = x;
  let py = y;
  for (let step = 0; step < REFINE_STEPS; step++) {
    if (!readPatch(image, px, py, move)) return null;
    let ex = 0;
    let ey = 0;
    for (let i = 0; i < PATCH_SIZE; i++) {
      const error = patch[i] - template.values[i];
      ex += template.gx[i] * error;
      ey += template.gy[i] * error;
    }
    const ux = template.ixx * ex + template.ixy * ey;
    const uy = template.ixy * ex + template.iyy * ey;
    px -= move.a * ux - move.b * uy;
    py -= move.b * ux + move.a * uy;
    if (Math.abs(px - x) > reach || Math.abs(py - y) > reach) return null;
    if (ux * ux + uy * uy < 1e-4) break;
  }
  if (!readPatch(image, px, py, move)) return null;
  let similarity = 0;
  for (let i = 0; i < PATCH_SIZE; i++) similarity += patch[i] * template.values[i];
  return { x: px, y: py, similarity };
}

const totalWeight = (points) => points.reduce((sum, p) => sum + p.weight, 0);

function leastSquares(pairs) {
  const n = totalWeight(pairs);
  let mx = 0, my = 0, mu = 0, mv = 0;
  for (const p of pairs) {
    mx += p.weight * p.x / n;
    my += p.weight * p.y / n;
    mu += p.weight * p.u / n;
    mv += p.weight * p.v / n;
  }
  let spread = 0, a = 0, b = 0;
  for (const p of pairs) {
    const x = p.x - mx;
    const y = p.y - my;
    const u = p.u - mu;
    const v = p.v - mv;
    spread += p.weight * (x * x + y * y);
    a += p.weight * (x * u + y * v);
    b += p.weight * (x * v - y * u);
  }
  a /= spread;
  b /= spread;
  return { a, b, tx: mu - a * mx + b * my, ty: mv - b * mx - a * my };
}

function agreeing(pairs, move, limit) {
  return pairs.filter((p) => {
    const at = applyMove(move, p.x, p.y);
    return (at.x - p.u) ** 2 + (at.y - p.v) ** 2 < limit * limit;
  });
}

/** The shift + scale + roll most pairs agree on, or null. */
function fitMove(pairs, limit) {
  if (pairs.length < MIN_POINTS) return null;
  let best = [];
  let bestWeight = 0;
  // Fixed pseudo-random order: the same frames always give the same result.
  let seed = 1;
  const pick = () => {
    seed = (seed * 48271) % 2147483647;
    return pairs[seed % pairs.length];
  };
  for (let i = 0; i < FIT_TRIES; i++) {
    const p = pick();
    const q = pick();
    // Two close points give a poor idea of scale and roll.
    if (Math.hypot(p.x - q.x, p.y - q.y) < 2 * EDGE_MARGIN) continue;
    const inliers = agreeing(pairs, leastSquares([p, q]), limit);
    const weight = totalWeight(inliers);
    if (weight > bestWeight) {
      best = inliers;
      bestWeight = weight;
    }
  }
  if (best.length < MIN_POINTS) return null;
  best = agreeing(pairs, leastSquares(best), limit);
  if (best.length < MIN_POINTS) return null;
  return { move: leastSquares(best), weight: totalWeight(best) };
}

function makeKey(levels, box, doubt) {
  const points = pickPoints(levels[0], box)
    .map((p) => ({ ...p, templates: [makeTemplate(levels[0], p.x, p.y), makeTemplate(levels[1], p.x / 2, p.y / 2)] }))
    .filter((p) => p.templates[0] && p.templates[1]);
  return { levels, box, points, doubt };
}

/** Sharpens a rough key-to-current move. Returns null when too little agrees. */
function refine(key, curLevels, guess) {
  const { width, height } = curLevels[0];
  let move = guess;
  let visible = [];
  let fit = null;
  for (const level of [1, 0]) {
    const factor = 2 ** level;
    const pairs = [];
    visible = [];
    for (const p of key.points) {
      const at = applyMove(move, p.x, p.y);
      if (at.x < EDGE_MARGIN || at.y < EDGE_MARGIN || at.x > width - EDGE_MARGIN || at.y > height - EDGE_MARGIN) continue;
      visible.push(p);
      const match = matchPatch(p.templates[level], curLevels[level], at.x / factor, at.y / factor, move);
      if (!match || match.similarity < MIN_SIMILARITY) continue;
      pairs.push({ x: p.x, y: p.y, u: match.x * factor, v: match.y * factor, weight: p.weight });
    }
    fit = fitMove(pairs, level ? LOOSE_FIT_PX : TIGHT_FIT_PX);
    if (!fit) return null;
    move = fit.move;
  }
  const confidence = fit.weight / totalWeight(visible);
  if (confidence < MIN_CONFIDENCE) return null;
  return { move, confidence, visibleShare: visible.length / key.points.length, doubt: key.doubt, whole: false };
}

/** Solves the 4x4 system m * x = v by elimination. Returns null if it has no clear answer. */
function solve4(m, v) {
  const rows = m.map((row, i) => [...row, v[i]]);
  for (let col = 0; col < 4; col++) {
    let pivot = col;
    for (let r = col + 1; r < 4; r++) if (Math.abs(rows[r][col]) > Math.abs(rows[pivot][col])) pivot = r;
    if (Math.abs(rows[pivot][col]) < 1e-9) return null;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const k = rows[r][col] / rows[col][col];
      for (let c = col; c < 5; c++) rows[r][c] -= k * rows[col][c];
    }
  }
  return rows.map((row, i) => row[4] / row[i]);
}

/** Compares all of ref, moved, with cur. Also gives the small correction to ref that would fit better. */
function compareWhole(ref, cur, move) {
  const { width, height, data } = ref;
  const values = [];
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const at = applyMove(move, x + 0.5, y + 0.5);
      if (at.x < 0.5 || at.y < 0.5 || at.x > width - 0.5 || at.y > height - 0.5) continue;
      const a = data[y * width + x];
      const b = sample(cur, at.x, at.y);
      values.push(x, y, a, b);
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
  }
  const varA = saa - sa * sa / n;
  const varB = sbb - sb * sb / n;
  if (n < MIN_OVERLAP * width * height || varA < n || varB < n) return null;
  const spreadA = Math.sqrt(varA);
  const spreadB = Math.sqrt(varB);

  const m = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
  const v = [0, 0, 0, 0];
  for (let i = 0; i < values.length; i += 4) {
    const x = values[i];
    const y = values[i + 1];
    const p = y * width + x;
    const gx = (data[p + 1] - data[p - 1]) / (2 * spreadA);
    const gy = (data[p + width] - data[p - width]) / (2 * spreadA);
    const error = (values[i + 3] - sb / n) / spreadB - (values[i + 2] - sa / n) / spreadA;
    // How the pixel changes with scale, roll, and shift; positions from the centre keep the numbers small.
    const cx = (x + 0.5) / width - 0.5;
    const cy = (y + 0.5 - height / 2) / width;
    const slopes = [gx * cx + gy * cy, gy * cx - gx * cy, gx, gy];
    for (let r = 0; r < 4; r++) {
      v[r] += slopes[r] * error;
      for (let c = 0; c < 4; c++) m[r][c] += slopes[r] * slopes[c];
    }
  }
  const similarity = (sab - sa * sb / n) / (spreadA * spreadB);
  // The move that would cost no more than the misfit already there. Large when the picture is one plain edge
  // or a soft glow, where sliding or growing it barely shows.
  const slip = Math.max(...[0, 2, 3].map((i) => {
    const answer = solve4(m, [0, 1, 2, 3].map((r) => (r === i ? 1 : 0)));
    const size = Math.sqrt(2 * (1 - similarity) * (answer ? Math.max(answer[i], 0) : Infinity));
    return size / width;
  }));
  // Damping holds still any direction the picture says nothing about, such as along a horizon.
  const damping = 0.01 * (m[2][2] + m[3][3]);
  for (let r = 0; r < 4; r++) m[r][r] += damping * (r < 2 ? 0.1 : 1);
  return { similarity, slip, share: n / (width * height), change: solve4(m, v) };
}

function invert(move) {
  const size = move.a * move.a + move.b * move.b;
  const a = move.a / size;
  const b = -move.b / size;
  return { a, b, tx: -a * move.tx + b * move.ty, ty: -b * move.tx - a * move.ty };
}

/** Sharpens a rough move using the whole picture. For scenes without enough small detail. */
function refineWhole(key, curLevels, guess) {
  let move = guess;
  let match = null;
  for (const level of [CHECK_LEVEL, 1]) {
    const ref = key.levels[level];
    const factor = 2 ** level;
    let local = { ...move, tx: move.tx / factor, ty: move.ty / factor };
    let best = null;
    for (let step = 0; step < WHOLE_STEPS; step++) {
      match = compareWhole(ref, curLevels[level], local);
      if (!match || (best && match.similarity <= best.similarity)) break;
      best = { ...match, move: local };
      if (!match.change) break;
      const a = 1 + match.change[0] / ref.width;
      const b = match.change[1] / ref.width;
      const cx = ref.width / 2;
      const cy = ref.height / 2;
      const change = { a, b, tx: match.change[2] + cx - a * cx + b * cy, ty: match.change[3] + cy - b * cx - a * cy };
      local = compose(local, invert(change));
    }
    if (!best) return null;
    match = best;
    move = { ...best.move, tx: best.move.tx * factor, ty: best.move.ty * factor };
  }
  if (match.similarity < WHOLE_MIN_SIMILARITY) return null;
  // Each key frame passes on the doubt it started with.
  const doubt = Math.hypot(key.doubt, match.slip);
  if (doubt > MAX_DOUBT) return null;
  const certainty = 1 - doubt / MAX_DOUBT;
  const confidence = MIN_CONFIDENCE + certainty * (WHOLE_MAX_CONFIDENCE - MIN_CONFIDENCE);
  return { move, confidence, visibleShare: match.share, doubt, whole: true };
}

function moveBox(box, move) {
  const scale = Math.hypot(move.a, move.b);
  const at = applyMove(move, box.cx, box.cy);
  return { cx: at.x, cy: at.y, w: box.w * scale, h: box.h * scale };
}

/** Tracker over greyscale images of one fixed size. */
export function createGrayTracker(firstGray, box) {
  if (!(box?.w > 0 && box?.h > 0)) throw new Error('The tracker needs a box with a positive size');
  const { width, height } = firstGray;
  let previous = buildPyramid(firstGray);
  const firstKey = makeKey(previous, {
    cx: (box.x + box.w / 2) * width, cy: (box.y + box.h / 2) * height, w: box.w * width, h: box.h * height,
  }, 0);
  let key = firstKey;
  let move = IDENTITY;
  let misses = 0;

  function result(confidence) {
    const b = moveBox(key.box, move);
    return {
      box: { x: (b.cx - b.w / 2) / width, y: (b.cy - b.h / 2) / height, w: b.w / width, h: b.h / height },
      confidence,
      lost: misses >= FRAMES_UNTIL_LOST,
    };
  }

  function firstMatch(fromKey, levels, guesses) {
    for (const guess of guesses.slice(0, TRIES_PER_FRAME)) {
      const found = refine(fromKey, levels, guess);
      if (found) return found;
    }
    return guesses.length ? refineWhole(fromKey, levels, guesses[0]) : null;
  }

  function accept(found, levels) {
    move = found.move;
    misses = 0;
    const scale = Math.hypot(move.a, move.b);
    const changed = scale > NEW_KEY_SCALE || scale < 1 / NEW_KEY_SCALE || found.visibleShare < NEW_KEY_VISIBLE;
    if (changed && (found.whole || found.confidence >= NEW_KEY_CONFIDENCE)) {
      const fresh = makeKey(levels, moveBox(key.box, move), found.doubt);
      if (found.whole || fresh.points.length >= 2 * MIN_POINTS) {
        key = fresh;
        move = IDENTITY;
      }
    }
    return result(found.confidence);
  }

  return {
    update(gray) {
      // The phone was turned: nothing can match until the caller starts a new tracker.
      if (gray.width !== width || gray.height !== height) {
        misses = FRAMES_UNTIL_LOST;
        return result(0);
      }
      const levels = buildPyramid(gray);

      if (misses < FRAMES_UNTIL_LOST) {
        const rough = coarseMoves(previous, levels, MOVE_SCALES);
        previous = levels;
        const found = firstMatch(key, levels, rough.map((r) => compose(r.move, move)));
        if (found) return accept(found, levels);
        // A blurred frame: follow the rough move only if it is convincing.
        if (rough[0]?.score > TRUSTED_COARSE) move = compose(rough[0].move, move);
      }
      previous = levels;
      misses++;

      // Look for the scene again, taking turns between the latest and the first key frame.
      const searchKey = misses % 2 ? key : firstKey;
      const rough = coarseMoves(searchKey.levels, levels, SEARCH_SCALES);
      const found = firstMatch(searchKey, levels, rough.map((r) => r.move));
      if (!found) return result(0);
      key = searchKey;
      return accept(found, levels);
    },
  };
}
