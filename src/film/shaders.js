// Texture row 0 is the top of the picture everywhere, so only the pass that draws to the screen flips.
export const VERTEX = `#version 300 es
in vec2 position;
out vec2 uv;
void main() {
  uv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 toDisplay(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// Only light that is close to clipping spills over on film.
vec3 brightPart(vec3 lin) {
  return lin * smoothstep(0.45, 0.95, max(lin.r, max(lin.g, lin.b)));
}`;

export const BRIGHT = `${COMMON}
uniform sampler2D image;
in vec2 uv;
out vec4 color;
void main() { color = vec4(brightPart(toLinear(texture(image, uv).rgb)), 1.0); }`;

export const BLUR = `${COMMON}
uniform sampler2D image;
uniform vec2 stepUv;
uniform float sigma;
in vec2 uv;
out vec4 color;
void main() {
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = -12; i <= 12; i++) {
    float w = exp(-0.5 * float(i * i) / (sigma * sigma));
    sum += w * texture(image, uv + float(i) * stepUv).rgb;
    total += w;
  }
  color = vec4(sum / total, 1.0);
}`;

export const FINISH = `${COMMON}
uniform sampler2D image, tightGlow, wideGlow, stamp;
uniform vec2 outputSize;
uniform vec4 photoRect;  // x, y, w, h in output pixels, from the top left
uniform vec4 stampRect;  // same; zero width when there is no stamp
uniform int borderShape;
uniform float strength, exposure, contrast, highlights, shadows, whites, blacks, fade;
uniform float temperature, tint, saturation, grain, halation, glow, leak, dust, vignette;
uniform mat3 lookMix;
uniform vec3 lookGamma, lookLift, lookGain;
uniform float lookContrast, lookSaturation;
out vec4 color;

// Whole-number hashing gives the same pattern on every GPU; the usual sin() trick does not.
float hash(vec2 cell, uint seed) {
  uvec2 q = uvec2(ivec2(cell)) * uvec2(1597334677u, 3812015801u);
  uint n = (q.x ^ q.y ^ (seed * 2654435769u)) * 1597334677u;
  n = (n ^ (n >> 15)) * 2246822519u;
  n ^= n >> 13;
  return float(n >> 8) / 16777215.0;
}
float noise(vec2 p, uint seed) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i, seed), hash(i + vec2(1, 0), seed), f.x),
             mix(hash(i + vec2(0, 1), seed), hash(i + vec2(1, 1), seed), f.x), f.y);
}
float luma(vec3 c) { return dot(c, LUMA); }
vec3 sCurve(vec3 c, float amount) {
  c = clamp(c, 0.0, 1.0);
  return mix(c, c * c * (3.0 - 2.0 * c), amount);
}

vec3 adjustLight(vec3 lin) {
  float gain = exp2(exposure * 2.0);
  lin *= gain;
  // Roll off towards white instead of clipping when brightening; does nothing at gain 1.
  if (gain > 1.0) lin /= 1.0 + (gain - 1.0) * lin / gain;
  vec3 balance = exp2(vec3(0.45 * temperature + 0.12 * tint, -0.3 * tint, -0.55 * temperature + 0.12 * tint));
  return lin * balance / luma(balance);
}

// Every curve here stays rising over the whole slider range, so tones never swap order.
vec3 adjustTone(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 r = 1.0 - c;
  c += shadows * (shadows > 0.0 ? 1.8 : 0.95) * c * r * r * r;
  r = 1.0 - c;
  c += highlights * (highlights > 0.0 ? 0.95 : 1.8) * c * c * c * r;
  c *= 1.0 + 0.2 * whites;
  c = 1.0 - (1.0 - c) * (1.0 - 0.13 * blacks);
  c = contrast > 0.0 ? sCurve(c, contrast * 0.85) : mix(c, vec3(0.5), -contrast * 0.5);
  c = mix(c, 0.14 + c * 0.74, fade);
  float grey = luma(c);
  // Strong colours get a smaller boost so skin and reds don't blow out.
  float spread = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  return mix(vec3(grey), c, 1.0 + saturation * (saturation > 0.0 ? 1.0 - 0.6 * clamp(spread, 0.0, 1.0) : 1.0));
}

vec3 applyLook(vec3 c) {
  vec3 l = toDisplay(clamp(toLinear(clamp(c, 0.0, 1.0)) * lookMix, 0.0, 1.0));
  l = sCurve(l, lookContrast);
  l = lookLift + (lookGain - lookLift) * pow(l, lookGamma);
  l = mix(vec3(luma(l)), l, lookSaturation);
  return mix(c, l, strength);
}

vec3 leakLight(vec2 uv) {
  float wobble = noise(uv * vec2(1.5, 3.0) + 7.0, 11u);
  float side = 1.0 - smoothstep(0.0, 0.42, (1.0 - uv.x) + 0.35 * abs(uv.y - 0.32) - 0.22 * (wobble - 0.5));
  float corner = 1.0 - smoothstep(0.0, 0.5, length((uv - vec2(-0.05, 1.05)) * vec2(1.0, 1.3)));
  return side * side * mix(vec3(1.0, 0.12, 0.02), vec3(1.0, 0.55, 0.16), side)
    + 0.45 * corner * corner * vec3(1.0, 0.22, 0.05);
}

// Specks sit one to a grid cell, hairs are short arcs on a coarser grid. p is in short sides.
float dustMask(vec2 p, float pixel) {
  float mask = 0.0;
  vec2 cell = floor(p * 11.0);
  if (hash(cell, 21u) < 0.5 * dust) {
    vec2 at = (cell + 0.2 + 0.6 * vec2(hash(cell, 22u), hash(cell, 23u))) / 11.0;
    float size = mix(0.0007, 0.0028, pow(hash(cell, 24u), 3.0));
    float shape = length(p - at) + size * 0.8 * (noise(p * 500.0, 25u) - 0.5);
    mask = (1.0 - smoothstep(size - pixel * 0.5, size + pixel, shape)) * mix(0.45, 0.95, hash(cell, 26u));
  }
  cell = floor(p * 3.0);
  if (hash(cell, 31u) < 0.45 * dust) {
    vec2 at = (cell + 0.5) / 3.0;
    float radius = mix(0.03, 0.09, hash(cell, 32u));
    float turn = 6.2832 * hash(cell, 33u);
    vec2 towards = vec2(cos(turn), sin(turn));
    // Shift the circle so the visible arc, not the circle's middle, is what sits inside the cell.
    vec2 q = p - at + radius * towards;
    float away = max(length(q), 1e-5);
    float off = abs(away - radius * (1.0 + 0.12 * (noise(p * 40.0, 34u) - 0.5)));
    float bend = acos(clamp(dot(q / away, towards), -1.0, 1.0));
    float arc = 1.0 - smoothstep(0.6, 0.75, bend);
    mask = max(mask, 0.6 * arc * (1.0 - smoothstep(0.0003, 0.0007 + pixel, off)));
  }
  return mask;
}

vec3 developPhoto(vec2 uv, vec2 p, float pixel, vec2 outPx) {
  // The small bias keeps the shrunken preview crisp; it has no effect at full size.
  vec3 lin = toLinear(texture(image, uv, -0.5).rgb);
  vec3 halo = max(texture(tightGlow, uv).rgb - brightPart(lin), 0.0);
  lin += halation * 1.6 * max(halo.r, max(halo.g, halo.b)) * vec3(1.0, 0.2, 0.04);
  vec3 mist = texture(wideGlow, uv).rgb;
  lin = mix(lin, 1.0 - (1.0 - min(lin, 1.0)) * (1.0 - min(mist * 0.9, 1.0)), glow);
  lin = adjustLight(lin);
  vec2 fromCentre = (uv - 0.5) * 1.41421;
  lin *= mix(1.0, 0.16, vignette * smoothstep(0.35, 1.1, length(fromCentre)));
  vec3 spill = leak * 0.9 * leakLight(uv);
  lin = 1.0 - (1.0 - min(lin, 1.0)) * (1.0 - min(spill, 1.0));

  vec3 c = applyLook(adjustTone(toDisplay(lin)));

  if (dust > 0.0) c = mix(c, vec3(0.96, 0.95, 0.91), dustMask(p, pixel));
  if (stampRect.z > 0.0) {
    vec2 s = (outPx - stampRect.xy) / stampRect.zw;
    if (all(greaterThan(s, vec2(0.0))) && all(lessThan(s, vec2(1.0)))) {
      vec4 ink = textureLod(stamp, s, 0.0);
      c = c * (1.0 - ink.a) + ink.rgb;
    }
  }
  if (grain > 0.0) {
    // Grain is sized against the photo, so a full-size export looks like the preview.
    vec2 g = mat2(0.8, 0.6, -0.6, 0.8) * p * 900.0;
    float n = 0.6 * noise(g, 41u) + 0.4 * noise(g * 1.9 + 50.0, 42u) - 0.5;
    float l = clamp(luma(c), 0.0, 1.0);
    c += n * grain * 0.42 * mix(0.35, 1.0, 4.0 * l * (1.0 - l));
  }
  return c;
}

float boxDistance(vec2 p, vec2 centre, vec2 halfSize, float radius) {
  vec2 q = abs(p - centre) - halfSize + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

// p and size are in short sides, measured from the photo's top left corner.
vec3 addBorder(vec3 photo, vec2 p, vec2 size, float pixel) {
  float radius = borderShape == 2 ? 0.045 : 0.0;
  float d = boxDistance(p, size * 0.5, size * 0.5, radius);
  float outside = smoothstep(-0.5 * pixel, 0.5 * pixel, d);
  if (borderShape == 1) return mix(photo, vec3(0.985), outside);
  if (borderShape == 2) return mix(photo, vec3(0.965, 0.945, 0.905), outside);
  if (borderShape == 3) {
    vec3 card = vec3(0.953, 0.947, 0.925) + 0.018 * (noise(p * 420.0, 51u) - 0.5);
    card *= 1.0 - 0.16 * exp(-max(d, 0.0) / 0.004);
    return mix(photo, card, outside);
  }
  if (borderShape == 4) {
    bool upright = size.y >= size.x;
    vec2 q = upright ? p : p.yx;
    vec2 s = upright ? size : size.yx;
    float count = max(1.0, floor(s.y / 0.088));
    float pitch = s.y / count;
    // Clamped so no cut-off hole peeks in past either end of the photo.
    float index = clamp(floor(q.y / pitch), 0.0, count - 1.0);
    vec2 hole = vec2(q.x < s.x * 0.5 ? -0.065 : s.x + 0.065, (index + 0.5) * pitch);
    float h = boxDistance(q, hole, vec2(0.031, 0.022), 0.008);
    vec3 film = mix(vec3(0.93, 0.92, 0.89), vec3(0.04, 0.034, 0.03), smoothstep(-0.5 * pixel, 0.5 * pixel, h));
    return mix(photo, film, outside);
  }
  float rag = 0.5 * noise(p * 14.0 + 9.0, 61u) + 0.32 * noise(p * 75.0, 62u) + 0.18 * noise(p * 260.0, 63u) - 0.5;
  float inner = smoothstep(-pixel, pixel, d + 0.006 + 0.012 * rag);
  float outer = smoothstep(-pixel, pixel, d - 0.024 + 0.018 * rag);
  return mix(mix(photo, vec3(0.035), inner), vec3(0.975, 0.97, 0.955), outer);
}

void main() {
  vec2 outPx = vec2(gl_FragCoord.x, outputSize.y - gl_FragCoord.y);
  vec2 px = outPx - photoRect.xy;
  float shortSide = min(photoRect.z, photoRect.w);
  vec2 p = px / shortSide;
  float pixel = 1.0 / shortSide;
  vec3 c = developPhoto(px / photoRect.zw, p, pixel, outPx);
  if (borderShape > 0) c = addBorder(clamp(c, 0.0, 1.0), p, photoRect.zw / shortSide, pixel);
  // Less than one step of noise hides banding in smooth skies without changing flat colours.
  c += (hash(floor(outPx), 71u) - 0.5) * 0.9 / 255.0;
  color = vec4(c, 1.0);
}`;
