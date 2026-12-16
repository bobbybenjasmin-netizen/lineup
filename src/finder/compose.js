// Suggests crops for one still image. Pure maths: pixels and detections in, shots out.

import { boxBlur, integral, sumRect } from './pixels.js';

const MAX_SHOTS = 3;
// A crop smaller than this needs more zoom than a phone camera does well.
const MIN_SIDE = 0.35;
const THIRD = 1 / 3;
// Two shots overlapping more than this look the same; the second limit is for shots of the same style.
const MAX_OVERLAP = 0.72;
const MAX_OVERLAP_SAME_STYLE = 0.4;
const MIN_RELATIVE_SCORE = 0.55;

const MIN_SUBJECT_AREA = 0.004;
const MIN_FACE_AREA = 0.0008;
const MAX_SUBJECTS = 3;
// People count as one group when the gaps between them add up to less than this share of the view.
const MAX_GROUP_GAP = 0.25;

// How much each detected kind deserves to be the subject. Unlisted things get OTHER_INTEREST.
const OTHER_INTEREST = 0.6;
const INTEREST = {
  person: 1, cat: 0.95, dog: 0.95, bird: 0.9, horse: 0.9, sheep: 0.85, cow: 0.85, elephant: 0.9, bear: 0.9,
  zebra: 0.9, giraffe: 0.9, cake: 0.85, pizza: 0.85, donut: 0.85, sandwich: 0.8, bowl: 0.75, cup: 0.75,
  'wine glass': 0.75, vase: 0.75, 'potted plant': 0.75, bicycle: 0.75, motorcycle: 0.75, boat: 0.8, car: 0.7,
  // Furniture and screens are usually the setting, not the subject.
  'dining table': 0.2, chair: 0.35, couch: 0.35, bed: 0.3, tv: 0.35, laptop: 0.4, refrigerator: 0.2,
};
const MIN_SUBJECT_INTEREST = 0.5;
// A "thing" filling more of the view than this is the scene itself, or a false detection.
const MAX_THING_AREA = 0.7;
// If the view's edge pushes the subject further than this from its spot, the shot isn't what its label says.
const MAX_MISS = 0.15;
// With a subject in view, the plain wide view is only the fallback choice.
const WIDE_WITH_SUBJECT = 0.8;
// A crop this close to the full view asks nothing of the user, so it comes after crops that do.
const FULL_VIEW_SIDE = 0.9;
const FULL_VIEW_VALUE = 0.7;

const WEIGHTS = { placement: 0.4, whole: 0.25, calmEdges: 0.15, attention: 0.2 };
const CUT_OTHER_PENALTY = 0.2;
const ZOOM_PENALTY = 0.12;

const TARGET_BRIGHTNESS = 0.46;
const EXPOSURE_DAMPING = 0.6;
const BRIGHT_LIMIT = 0.9;
const MAX_BRIGHT_SHARE = 0.04;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const area = (b) => b.w * b.h;
const centre = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function sharedShare(a, b) {
  const both = overlapArea(a, b);
  return both / (area(a) + area(b) - both);
}

function union(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function clipToFrame(b) {
  const x = clamp(b.x, 0, 1);
  const y = clamp(b.y, 0, 1);
  return { x, y, w: clamp(b.x + b.w, 0, 1) - x, h: clamp(b.y + b.h, 0, 1) - y };
}

/** Brightness, edges and "what stands out" for a small image. */
function analyse({ rgba, width, height }) {
  const count = width * height;
  const light = new Float32Array(count);
  const redGreen = new Float32Array(count);
  const blueYellow = new Float32Array(count);
  for (let i = 0, p = 0; i < count; i++, p += 4) {
    const r = rgba[p] / 255;
    const g = rgba[p + 1] / 255;
    const b = rgba[p + 2] / 255;
    light[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    redGreen[i] = r - g;
    blueYellow[i] = b - (r + g) / 2;
  }

  const edges = new Float32Array(count);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      edges[i] = Math.hypot(light[i + 1] - light[i - 1], light[i + width] - light[i - width]);
    }
  }

  // Something stands out when its colour differs from the wide area around it.
  const wide = Math.round(Math.min(width, height) / 3);
  const contrast = new Float32Array(count);
  for (const [channel, gain] of [[light, 1], [redGreen, 1.5], [blueYellow, 1.5]]) {
    const near = boxBlur(channel, width, height, 1);
    const far = boxBlur(channel, width, height, wide);
    for (let i = 0; i < count; i++) contrast[i] += gain * Math.abs(near[i] - far[i]);
  }
  const texture = boxBlur(edges, width, height, 2);
  const raw = new Float32Array(count);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const fromCentre = Math.hypot((x + 0.5) / width - 0.5, (y + 0.5) / height - 0.5);
      raw[i] = (contrast[i] + texture[i]) * (1 - 0.6 * fromCentre);
    }
  }
  const attention = boxBlur(raw, width, height, 1);
  return {
    width, height, light, attention,
    attentionSums: integral(attention, width, height), edgeSums: integral(edges, width, height),
  };
}

/** The largest standout area, or null when nothing clearly stands out. */
function findStandout({ attention, width, height }) {
  let mean = 0;
  for (const v of attention) mean += v;
  mean /= attention.length;
  let spread = 0;
  for (const v of attention) spread += (v - mean) ** 2;
  spread = Math.sqrt(spread / attention.length);
  if (spread < 0.02) return null;
  const limit = mean + spread;

  const seen = new Uint8Array(attention.length);
  let best = null;
  let allMass = 0;
  for (let start = 0; start < attention.length; start++) {
    if (seen[start] || attention[start] < limit) continue;
    const stack = [start];
    seen[start] = 1;
    const blob = { mass: 0, left: width, right: 0, top: height, bottom: 0 };
    while (stack.length) {
      const i = stack.pop();
      const x = i % width;
      const y = (i - x) / width;
      blob.mass += attention[i] - mean;
      blob.left = Math.min(blob.left, x);
      blob.right = Math.max(blob.right, x + 1);
      blob.top = Math.min(blob.top, y);
      blob.bottom = Math.max(blob.bottom, y + 1);
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < attention.length && !seen[j] && attention[j] >= limit) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    allMass += blob.mass;
    if (!best || blob.mass > best.mass) best = blob;
  }
  if (!best) return null;
  const box = {
    x: best.left / width, y: best.top / height, w: (best.right - best.left) / width, h: (best.bottom - best.top) / height,
  };
  // Spread over the whole view, or one of many equal patches: that is a scene, not a subject.
  if (box.w > 0.8 || box.h > 0.8 || area(box) < MIN_SUBJECT_AREA || best.mass < 0.4 * allMass) return null;
  return box;
}

/** Height of a strong level line such as the horizon, 0..1, or null. */
function findHorizon({ light, width, height }) {
  const strength = new Float32Array(height);
  let mean = 0;
  for (let y = 2; y < height - 2; y++) {
    let sum = 0;
    // Signed, so a busy texture cancels out and one long edge adds up.
    for (let x = 0; x < width; x++) sum += light[(y + 1) * width + x] - light[(y - 1) * width + x];
    strength[y] = Math.abs(sum) / width;
    mean += strength[y] / height;
  }
  let best = 0;
  for (let y = 0; y < height; y++) if (strength[y] > strength[best]) best = y;
  const position = (best + 0.5) / height;
  // A real horizon runs across the view; a curve or a single object crosses only part of it.
  let columns = 0;
  for (let x = 0; x < width; x++) {
    let step = 0;
    for (let y = Math.max(1, best - 1); y <= Math.min(height - 2, best + 1); y++) {
      step = Math.max(step, Math.abs(light[(y + 1) * width + x] - light[(y - 1) * width + x]));
    }
    if (step > 0.5 * strength[best]) columns++;
  }
  const clear = strength[best] > 0.06 && strength[best] > 3.5 * mean && columns > 0.75 * width;
  return clear && position > 0.15 && position < 0.85 ? position : null;
}

function findPeople(found) {
  const people = found
    .filter((d) => d.name === 'person' && area(d.box) >= MIN_SUBJECT_AREA)
    .map((d) => ({ kind: 'person', box: d.box, face: null, interest: INTEREST.person }));
  for (const { name, box: face } of found) {
    if (name !== 'face' || area(face) < MIN_FACE_AREA) continue;
    const c = centre(face);
    const owner = people.find((p) => !p.face && c.x > p.box.x && c.x < p.box.x + p.box.w
      && c.y > p.box.y && c.y < p.box.y + p.box.h / 2);
    if (owner) {
      owner.face = face;
      continue;
    }
    // A face without a detected body: assume head and shoulders below it.
    const box = clipToFrame({ x: face.x - face.w, y: face.y - 0.5 * face.h, w: 3 * face.w, h: 4 * face.h });
    people.push({ kind: 'person', box, face, interest: INTEREST.person });
  }
  return people;
}

function findSubjects(detections, map) {
  const found = detections.map((d) => ({ name: d.name, box: clipToFrame(d.box) }));
  const people = findPeople(found);
  const subjects = [...people];

  const tallest = Math.max(0, ...people.map((p) => p.box.h));
  const group = people.filter((p) => p.box.h > 0.5 * tallest).map((p) => p.box);
  if (group.length > 1) {
    const box = group.reduce(union);
    const gaps = box.w - group.reduce((sum, b) => sum + b.w, 0);
    if (gaps < MAX_GROUP_GAP) subjects.push({ kind: 'group', box, face: null, interest: 1.1 });
  }

  for (const d of found) {
    if (d.name === 'face' || d.name === 'person' || area(d.box) < MIN_SUBJECT_AREA || area(d.box) > MAX_THING_AREA) continue;
    subjects.push({ kind: 'thing', box: d.box, face: null, interest: INTEREST[d.name] ?? OTHER_INTEREST });
  }

  const rank = ({ box, interest }) => {
    const c = centre(box);
    const fromCentre = Math.hypot(c.x - 0.5, c.y - 0.5);
    return interest * (0.35 + Math.sqrt(Math.min(area(box), 0.4))) * (1 - 0.5 * fromCentre);
  };
  subjects.sort((a, b) => rank(b) - rank(a));
  const strong = subjects.filter((s) => s.interest >= MIN_SUBJECT_INTEREST);
  if (strong.length) return strong.slice(0, MAX_SUBJECTS);

  const standout = findStandout(map);
  if (standout) return [{ kind: 'thing', box: standout, face: null, interest: 0.7 }];
  return subjects.slice(0, 1);
}

/**
 * Framing ideas for one subject. height: crop height wanted (0..1 of the view). anchor: the point to place.
 * keep: what must stay whole inside the crop. spots: where the anchor may go, with how good each is.
 */
function stylesFor(subject, shape) {
  const { box, face, kind } = subject;
  const sides = [{ x: THIRD, side: 'left' }, { x: 1 - THIRD, side: 'right' }];
  const heightToFit = (b, fill) => Math.max(b.h, b.w / shape) / fill;
  const styles = [];

  if (face) {
    const eyes = { x: face.x + face.w / 2, y: face.y + 0.4 * face.h };
    const head = { x: face.x - 0.2 * face.w, y: face.y - 0.4 * face.h, w: 1.4 * face.w, h: 1.6 * face.h };
    styles.push({
      name: 'Close portrait', height: heightToFit(head, 0.5), anchor: eyes, keep: head, value: 1,
      spots: [{ x: 0.5, y: 0.4, quality: 1 }],
      reason: () => 'Fills the frame with the face and keeps the eyes high.',
    }, {
      name: 'Half body', height: heightToFit(head, 0.26), anchor: eyes, keep: head, value: 0.97,
      spots: [...sides.map((s) => ({ ...s, y: THIRD, quality: 1 })), { x: 0.5, y: THIRD, quality: 0.93 }],
      reason: ({ side }) => (side
        ? `Puts the face on the ${side} third, with room beside it.`
        : 'Centres the person with the eyes on the upper third.'),
    });
  }
  if (kind === 'group') {
    styles.push({
      name: 'Everyone in', height: heightToFit(box, 0.8), anchor: centre(box), keep: box, value: 1,
      spots: [{ x: 0.5, y: 0.52, quality: 1 }],
      reason: () => 'Keeps everyone in the picture with even space around them.',
    });
  } else if (kind === 'person') {
    styles.push({
      name: 'Whole person', height: heightToFit(box, 0.8), anchor: centre(box), keep: box, value: 0.92,
      spots: [{ x: 0.5, y: 0.52, quality: 1 }],
      reason: () => 'Keeps the whole person in with a little space around them.',
    });
  } else {
    styles.push({
      name: 'Close detail', height: heightToFit(box, 0.72), anchor: centre(box), keep: box, value: 0.95,
      spots: [{ x: 0.5, y: 0.5, quality: 1 }],
      reason: () => 'Fills the frame with the subject and drops the clutter.',
    });
  }
  styles.push({
    name: kind === 'thing' ? 'Off to one side' : 'In the scene', height: heightToFit(box, 0.48),
    anchor: centre(box), keep: box, value: 0.9,
    spots: sides.flatMap((s) => [{ ...s, y: 0.5, quality: 0.95 }, { ...s, y: 1 - THIRD, quality: 1 }]),
    reason: ({ side }) => `Places the subject on the ${side} third, with space to breathe.`,
  });
  return styles;
}

/** A crop of the wanted height with the anchor on the spot, moved as needed to stay inside the view. */
function placeCrop(height, shape, anchor, spot) {
  const tallest = Math.min(1, 1 / shape);
  const smallest = Math.min(tallest, MIN_SIDE / Math.max(1, shape));
  const h = clamp(height, smallest, tallest);
  const w = h * shape;
  return { x: clamp(anchor.x - spot.x * w, 0, 1 - w), y: clamp(anchor.y - spot.y * h, 0, 1 - h), w, h };
}

/** 0..1, where 1 means nothing busy crosses the crop's edge. */
function edgeCalm(box, { width, height, edgeSums }) {
  const x0 = box.x * width;
  const x1 = (box.x + box.w) * width;
  const y0 = box.y * height;
  const y1 = (box.y + box.h) * height;
  const rim = 2;
  const all = sumRect(edgeSums, x0, y0, x1, y1);
  const inner = sumRect(edgeSums, x0 + rim, y0 + rim, x1 - rim, y1 - rim);
  const rimShare = 1 - ((x1 - x0 - 2 * rim) * (y1 - y0 - 2 * rim)) / ((x1 - x0) * (y1 - y0));
  const expected = all * rimShare;
  return expected < 1e-6 ? 1 : clamp(1.5 - (all - inner) / expected, 0, 1);
}

/** 0..1, how much of the view's interest the crop holds, compared with its size. */
function attentionShare(box, { width, height, attentionSums }) {
  const total = sumRect(attentionSums, 0, 0, width, height);
  if (total < 1e-6) return 0;
  const inside = sumRect(attentionSums, box.x * width, box.y * height, (box.x + box.w) * width, (box.y + box.h) * height);
  return clamp(inside / total / Math.sqrt(area(box)), 0, 1);
}

/** How far the anchor ended up from its spot, as a share of the crop. */
const missBy = (crop, anchor, spot) => Math.hypot(
  (anchor.x - crop.x) / crop.w - spot.x, (anchor.y - crop.y) / crop.h - spot.y,
);

function scoreCrop(crop, style, spot, subject, others, map) {
  const placement = spot.quality * clamp(1 - missBy(crop, style.anchor, spot) / 0.35, 0, 1);
  const keep = clipToFrame(style.keep);
  const whole = overlapArea(keep, crop) / area(keep);
  let score = WEIGHTS.placement * placement + WEIGHTS.whole * whole ** 3
    + WEIGHTS.calmEdges * edgeCalm(crop, map) + WEIGHTS.attention * attentionShare(crop, map);
  for (const other of others) {
    const share = overlapArea(other.box, crop) / area(other.box);
    if (share > 0.15 && share < 0.85) score -= CUT_OTHER_PENALTY / others.length;
  }
  score -= ZOOM_PENALTY * (1 - Math.max(crop.w, crop.h));
  return clamp(score * style.value * Math.min(1, 0.6 + 0.4 * subject.interest), 0, 1);
}

function subjectShots(subjects, shape, map) {
  const candidates = [];
  for (const subject of subjects) {
    const others = subjects.filter((s) => s !== subject && s.kind !== 'group' && subject.kind !== 'group'
      && overlapArea(s.box, subject.box) < 0.5 * area(s.box));
    for (const style of stylesFor(subject, shape)) {
      for (const spot of style.spots) {
        const box = placeCrop(style.height, shape, style.anchor, spot);
        if (spot.side && missBy(box, style.anchor, spot) > MAX_MISS) continue;
        const score = scoreCrop(box, style, spot, subject, others, map);
        candidates.push({ label: style.name, reason: style.reason(spot), box, subject, score });
      }
    }
  }
  return candidates;
}

function sceneShots(shape, map) {
  const middle = { x: 0.5, y: 0.5 };
  const candidates = [];
  const add = (label, reason, box, base) => candidates.push({
    label, reason, box, subject: null,
    score: clamp(base + 0.15 * edgeCalm(box, map) + 0.2 * attentionShare(box, map), 0, 1),
  });

  const horizon = findHorizon(map);
  if (horizon !== null) {
    for (const height of [1, 0.8, 0.62]) {
      for (const [y, where] of [[THIRD, 'upper'], [1 - THIRD, 'lower']]) {
        const box = placeCrop(height, shape, { x: 0.5, y: horizon }, { x: 0.5, y });
        if (Math.abs((horizon - box.y) / box.h - y) > 0.06) continue;
        add('Level horizon', `Sets the horizon on the ${where} third.`, box, 0.5 - 0.1 * (1 - height));
      }
    }
  }

  add('Wide view', 'Takes in the whole scene.', placeCrop(1, shape, middle, middle), 0.4);

  let tight = null;
  for (const x of [0, THIRD, 0.5, 1 - THIRD, 1]) {
    for (const y of [0, THIRD, 0.5, 1 - THIRD, 1]) {
      const size = placeCrop(0.6, shape, middle, middle);
      const box = { ...size, x: x * (1 - size.w), y: y * (1 - size.h) };
      const share = attentionShare(box, map);
      if (!tight || share > tight.share) tight = { box, share };
    }
  }
  add('Tighter view', 'Moves in on the part with the most going on.', tight.box, 0.35);
  return candidates;
}

function measureLight(box, { light, width, height }) {
  const x1 = Math.min(width, Math.ceil((box.x + box.w) * width));
  const y1 = Math.min(height, Math.ceil((box.y + box.h) * height));
  let sum = 0;
  let bright = 0;
  let n = 0;
  for (let y = Math.floor(box.y * height); y < y1; y++) {
    for (let x = Math.floor(box.x * width); x < x1; x++) {
      const v = light[y * width + x];
      sum += v;
      if (v > BRIGHT_LIMIT) bright++;
      n++;
    }
  }
  return { average: sum / n, brightShare: bright / n };
}

/** Suggested exposure change in stops for a crop. */
function suggestExposure(box, subject, map) {
  const whole = measureLight(box, map);
  const face = subject?.face;
  // Expose for the face when there is one, since a bright background would otherwise leave it dark.
  const light = face ? (whole.average + 2 * measureLight(clipToFrame(face), map).average) / 3 : whole.average;
  // Pixel values are gamma encoded, so one stop is a factor of about 2^(1/2.2).
  let stops = EXPOSURE_DAMPING * 2.2 * Math.log2(TARGET_BRIGHTNESS / Math.max(light, 0.02));
  if (whole.brightShare > MAX_BRIGHT_SHARE && !face) stops = Math.min(stops, 0);
  // "+ 0" turns -0 into 0.
  return Math.round(clamp(stops, -1, 1) * 10) / 10 + 0;
}

/**
 * @param image {{rgba:Uint8ClampedArray, width:number, height:number}} a small copy of the view
 * @param detections {{name:string, box:Box}[]} may be empty
 * @param aspect output width / height in pixels
 */
export function composeShots(image, detections, aspect) {
  if (!(aspect > 0 && Number.isFinite(aspect))) throw new Error('findShots needs an aspect greater than 0');
  // Crop width / height in 0..1 units, which differ from pixels because the view itself isn't square.
  const shape = aspect * image.height / image.width;
  const map = analyse(image);

  const subjects = findSubjects(detections, map);
  const scenes = sceneShots(shape, map);
  // People are exempt: someone who already fills the view well should be told so.
  const isFullView = (c) => Math.max(c.box.w, c.box.h) > FULL_VIEW_SIDE && (!c.subject || c.subject.kind === 'thing');
  // A large object leaves no room to move in on it, so such a view is treated as a scene.
  const onSubjects = subjectShots(subjects, shape, map).filter((c) => !isFullView(c));
  const candidates = onSubjects.length ? onSubjects : scenes;
  if (onSubjects.length) {
    const wide = scenes.find((s) => s.label === 'Wide view');
    candidates.push({ ...wide, score: wide.score * WIDE_WITH_SUBJECT });
  }
  for (const c of candidates) if (isFullView(c)) c.score *= FULL_VIEW_VALUE;
  candidates.sort((a, b) => b.score - a.score);

  const picked = [];
  for (const c of candidates) {
    if (picked.length === MAX_SHOTS || c.score < MIN_RELATIVE_SCORE * candidates[0].score) break;
    const repeat = picked.some((p) => sharedShare(p.box, c.box)
      > (p.label === c.label ? MAX_OVERLAP_SAME_STYLE : MAX_OVERLAP));
    if (!repeat) picked.push(c);
  }
  return picked.map(({ box, label, reason, subject, score }) => ({
    box, label, reason, exposure: suggestExposure(box, subject, map), score,
  }));
}
