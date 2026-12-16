/**
 * 20 original pose guides, drawn as hollow stick-body outlines on a 300x400 canvas.
 * Each pose is a joint list; renderPose turns it into an SVG string (pure string work, no DOM).
 * "L" and "R" are the left and right of the picture, not of the person.
 */

export const CATEGORIES = ['Standing', 'Walking', 'Leaning', 'Sitting', 'Playful', 'Close up'];

const VIEW_W = 300;
const VIEW_H = 400;
const LIMB_WIDTH = 18;
const OUTLINE_WIDTH = 3; // visible outline thickness; the inside is cut out with a mask
const HAND_RADIUS = 9;
const DEFAULT_COLOR = '#ffffff';
const DEFAULT_OPACITY = 0.85;

// Joint helpers: p(x, y) keeps the data below short.
const p = (x, y) => [x, y];

// Shared standing skeleton; poses override only what differs.
const STAND = {
  head: [150, 58, 24],
  sh: [p(120, 102), p(180, 102)],
  hip: [p(132, 215), p(168, 215)],
  armL: [p(104, 160), p(100, 215)],
  armR: [p(196, 160), p(200, 215)],
  legL: [p(128, 300), p(126, 375)],
  legR: [p(172, 300), p(174, 375)],
};

const pose = (id, name, category, tip, overrides) => ({
  meta: { id, name, category, tip },
  joints: { ...STAND, ...overrides },
});

const DEFS = [
  pose('stand-tall', 'Stand tall', 'Standing', 'Feet under your hips, shoulders back, chin level.', {}),
  pose('one-pocket', 'One hand in pocket', 'Standing', 'Slide one hand in, shift your weight to the other leg.', {
    armR: [p(200, 165), p(170, 208)],
    legR: [p(180, 300), p(190, 372)],
  }),
  pose('both-pockets', 'Both pockets', 'Standing', 'Thumbs out, elbows slightly away from your sides.', {
    armL: [p(98, 165), p(130, 208)],
    armR: [p(202, 165), p(170, 208)],
  }),
  pose('hand-on-hip', 'Hand on hip', 'Standing', 'Push the hip out a little and keep the elbow back.', {
    hip: [p(130, 218), p(170, 212)],
    armR: [p(216, 160), p(176, 205)],
    legL: [p(124, 300), p(120, 375)],
    legR: [p(176, 296), p(190, 372)],
  }),
  pose('hands-clasped', 'Soft look away', 'Standing', 'Clasp your hands low, tilt your head and look off to the side.', {
    head: [162, 62, 24],
    armL: [p(110, 165), p(145, 205)],
    armR: [p(190, 165), p(155, 205)],
  }),
  pose('arms-crossed', 'Arms crossed', 'Standing', 'Relax your shoulders so it looks easy, not stiff.', {
    armL: [p(112, 172), p(172, 150)],
    armR: [p(188, 174), p(128, 152)],
  }),
  pose('hand-in-hair', 'Hand in hair', 'Standing', 'Brush your hair back slowly and let the other arm hang loose.', {
    armR: [p(214, 95), p(178, 48)],
  }),
  pose('hands-behind-head', 'Hands behind head', 'Standing', 'Open your elbows wide and breathe out.', {
    head: [150, 64, 24],
    armL: [p(88, 88), p(130, 48)],
    armR: [p(212, 88), p(170, 48)],
  }),
  pose('mid-step', 'Mid step', 'Walking', 'Walk past the camera, swing the arms, look ahead.', {
    legL: [p(112, 295), p(92, 372)],
    legR: [p(176, 300), p(198, 372)],
    armL: [p(100, 165), p(90, 212)],
    armR: [p(198, 160), p(216, 205)],
  }),
  pose('glance-back', 'Glance back', 'Walking', 'Keep walking, turn only your head back towards the camera.', {
    head: [170, 60, 24],
    legL: [p(120, 298), p(106, 372)],
    legR: [p(174, 300), p(190, 372)],
    armL: [p(104, 165), p(98, 215)],
    armR: [p(196, 165), p(204, 218)],
  }),
  pose('collar-touch', 'Touch the collar', 'Standing', 'Turn your body a little and rest your fingers at your collar.', {
    head: [156, 58, 24],
    sh: [p(128, 102), p(176, 102)],
    armR: [p(202, 150), p(166, 112)],
  }),
  pose('wall-lean', 'Lean on a wall', 'Leaning', 'Let the wall hold your shoulders, cross one foot over the other.', {
    rot: 10,
    armL: [p(110, 165), p(128, 215)],
    legL: [p(132, 300), p(162, 375)],
    legR: [p(168, 300), p(138, 375)],
    guide: [[250, 20, 250, 395]],
  }),
  pose('ledge-sit', 'Sit on a ledge', 'Sitting', 'Sit tall, hands resting on your legs, look past the lens.', {
    head: [140, 70, 24],
    sh: [p(138, 108), p(138, 108)],
    hip: [p(128, 238), p(128, 238)],
    armL: [p(150, 180), p(190, 225)],
    armR: [p(158, 182), p(196, 230)],
    legL: [p(215, 235), p(222, 335)],
    legR: [p(222, 242), p(232, 338)],
    guide: [[60, 262, 250, 262]],
  }),
  pose('cross-legged', 'Cross-legged', 'Sitting', 'Sit on the floor, rest your hands on your knees and lean in a bit.', {
    head: [150, 110, 24],
    sh: [p(120, 150), p(180, 150)],
    hip: [p(132, 260), p(168, 260)],
    armL: [p(100, 215), p(86, 312)],
    armR: [p(200, 215), p(214, 312)],
    legL: [p(78, 320), p(165, 345)],
    legR: [p(222, 320), p(135, 345)],
  }),
  pose('hug-knees', 'Hug your knees', 'Sitting', 'Pull your knees in and rest your cheek towards one side.', {
    head: [158, 122, 24],
    sh: [p(120, 165), p(180, 165)],
    hip: [p(130, 310), p(170, 310)],
    armL: [p(92, 220), p(165, 255)],
    armR: [p(208, 220), p(135, 255)],
    legL: [p(112, 240), p(128, 348)],
    legR: [p(188, 240), p(172, 348)],
  }),
  pose('crouch', 'Low crouch', 'Playful', 'Drop into a squat and let your forearms rest on your knees.', {
    head: [150, 118, 24],
    sh: [p(120, 160), p(180, 160)],
    hip: [p(132, 315), p(168, 315)],
    armL: [p(100, 225), p(88, 290)],
    armR: [p(200, 225), p(212, 290)],
    legL: [p(72, 300), p(115, 375)],
    legR: [p(228, 300), p(185, 375)],
  }),
  pose('jump', 'Jump', 'Playful', 'Bend your knees first, then spring up with your arms wide.', {
    head: [150, 44, 24],
    sh: [p(120, 88), p(180, 88)],
    hip: [p(132, 195), p(168, 195)],
    armL: [p(92, 58), p(76, 18)],
    armR: [p(208, 58), p(224, 18)],
    legL: [p(104, 258), p(84, 322)],
    legR: [p(196, 258), p(216, 322)],
  }),
  pose('arms-wide', 'Arms wide', 'Playful', 'Spin or tilt your head back with your arms open.', {
    head: [150, 55, 24],
    armL: [p(70, 100), p(22, 92)],
    armR: [p(230, 100), p(278, 92)],
    legL: [p(125, 300), p(112, 372)],
    legR: [p(175, 300), p(192, 372)],
  }),
  pose('chin-rest', 'Chin on hand', 'Close up', 'Rest your chin lightly on your hand and look just past the lens.', {
    head: [140, 178, 52],
    sh: [p(36, 300), p(244, 300)],
    hip: [p(70, 520), p(210, 520)],
    armL: [p(30, 400), p(30, 480)],
    armR: [p(252, 390), p(170, 252)],
    legL: [p(70, 620), p(70, 700)],
    legR: [p(210, 620), p(210, 700)],
    hands: [[170, 252]],
  }),
  pose('peace-sign', 'Peace sign', 'Close up', 'Hold the hand beside your face, palm to the camera.', {
    head: [140, 178, 52],
    sh: [p(36, 300), p(244, 300)],
    hip: [p(70, 520), p(210, 520)],
    armL: [p(30, 400), p(30, 480)],
    armR: [p(262, 390), p(230, 200)],
    legL: [p(70, 620), p(70, 700)],
    legR: [p(210, 620), p(210, 700)],
    hands: [[230, 200]],
    guide: [[224, 188, 216, 146], [236, 188, 246, 148]],
  }),
];

export const POSES = DEFS.map((d) => ({ ...d.meta }));

const BY_ID = new Map(DEFS.map((d) => [d.meta.id, d]));

const num = (n) => Math.round(n * 10) / 10;
const pts = (list) => list.map(([x, y]) => `${num(x)},${num(y)}`).join(' ');

/**
 * Body parts back to front. Each part gets a white thick pass then a black thin pass, so a part in
 * front hides the outline of whatever is behind it and arms read clearly over the torso.
 */
function parts(j, stroke, width, fill) {
  const open = `fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
  const closed = `fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"`;
  const [hx, hy, hr] = j.head;
  const neckBase = [(j.sh[0][0] + j.sh[1][0]) / 2, (j.sh[0][1] + j.sh[1][1]) / 2];
  const line = (list) => `<polyline points="${pts(list)}" ${open}/>`;
  return [
    line([j.hip[0], ...j.legL]),
    line([j.hip[1], ...j.legR]),
    line([[hx, hy], neckBase]),
    `<polygon points="${pts([j.sh[0], j.sh[1], j.hip[1], j.hip[0]])}" ${closed}/>`,
    `<circle cx="${num(hx)}" cy="${num(hy)}" r="${hr}" ${closed}/>`,
    line([j.sh[0], ...j.armL]),
    line([j.sh[1], ...j.armR]),
    ...(j.hands || []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${HAND_RADIUS * 1.6}" ${closed}/>`),
  ];
}

/** Props and fingers: thin solid lines, outside the body rotation. */
function guides(j) {
  return (j.guide || [])
    .map(([x1, y1, x2, y2]) =>
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="white" stroke-width="${OUTLINE_WIDTH + 1}" stroke-linecap="round"/>`)
    .join('');
}

/**
 * @param {string} id
 * @param {{color?:string, opacity?:number, mirror?:boolean}} [options]
 * @returns {string} a complete <svg> string, viewBox "0 0 300 400", transparent background
 */
export function renderPose(id, { color = DEFAULT_COLOR, opacity = DEFAULT_OPACITY, mirror = false } = {}) {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`Unknown pose id: ${id}`);
  const j = def.joints;
  const maskId = `lineup-pose-${id}`;
  const rot = j.rot ? ` transform="rotate(${j.rot} 150 375)"` : '';
  // Per part: white pass draws it thick, black pass cuts the inside out, leaving only an outline.
  const outer = parts(j, 'white', LIMB_WIDTH, 'white');
  const inner = parts(j, 'black', LIMB_WIDTH - 2 * OUTLINE_WIDTH, 'black');
  const body = outer.map((part, i) => part + inner[i]).join('');
  const flip = mirror ? ` transform="translate(${VIEW_W} 0) scale(-1 1)"` : '';
  const safeColor = String(color).replace(/[^#\w(),.%\s-]/g, '');
  const safeOpacity = Math.min(1, Math.max(0, Number(opacity)));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="img" aria-label="${def.meta.name}">` +
    `<defs><mask id="${maskId}" maskUnits="userSpaceOnUse" x="-300" y="-300" width="900" height="1100">` +
    `<g${rot}>${body}</g>${guides(j)}</mask></defs>` +
    `<g${flip} opacity="${safeOpacity}">` +
    `<rect x="-300" y="-300" width="900" height="1100" fill="${safeColor}" mask="url(#${maskId})"/></g></svg>`
  );
}
