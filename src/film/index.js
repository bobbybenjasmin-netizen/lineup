import { BORDERS, fitScale, getLayout } from './layout.js';
import { DEFAULT_SETTINGS, LOOKS, getLook } from './looks.js';
import { BLUR, BRIGHT, FINISH, VERTEX } from './shaders.js';
import { drawStamp } from './stamp.js';

export { BORDERS, DEFAULT_SETTINGS, LOOKS };

const MAX_PIXELS = 4096 * 4096; // iPhone Safari leaves a canvas blank above this area.
const DEFAULT_QUALITY = 0.92;
// Blur sizes are fixed, not tied to the output, so glow looks the same in preview and export.
const TIGHT_BLUR = { size: 512, sigma: 4 };
const WIDE_BLUR = { size: 128, sigma: 5 };
// Fractions of the photo's short side.
const STAMP_HEIGHT = 0.036;
const STAMP_MARGIN = 0.06;

const SLIDERS = [
  'strength', 'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'fade', 'temperature', 'tint',
  'saturation', 'grain', 'halation', 'glow', 'leak', 'dust', 'vignette',
];

function createProgram(gl, fragment) {
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // Freed together with the program.
  }
  gl.bindAttribLocation(program, 0, 'position');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program).map((s) => gl.getShaderInfoLog(s));
    throw new Error(`Film shader failed: ${[...logs, gl.getProgramInfoLog(program)].filter(Boolean).join('\n')}`);
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i);
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}

function createTexture(gl, minFilter) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // Start with one empty pixel: drawing with a texture that has no data makes browsers warn.
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return texture;
}

function createResources(gl) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return {
    buffer,
    framebuffer: gl.createFramebuffer(),
    bright: createProgram(gl, BRIGHT),
    blur: createProgram(gl, BLUR),
    finish: createProgram(gl, FINISH),
    image: createTexture(gl, gl.LINEAR_MIPMAP_LINEAR),
    tight: createTexture(gl, gl.LINEAR),
    wide: createTexture(gl, gl.LINEAR),
    scratch: createTexture(gl, gl.LINEAR),
    stamp: createTexture(gl, gl.LINEAR),
  };
}

export function createEditor(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error('This browser cannot run the film effects (WebGL 2 is missing)');
  const maxSide = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  // Our own copy of the photo: it fixes rotation and size, and lets us redraw after iOS drops the
  // WebGL context, which it can do while the app is in the background.
  const photo = document.createElement('canvas');
  let resources = createResources(gl);
  let hasImage = false;
  let stampKey = '';
  let stampSize = null;
  let lastRender = null;

  function bindTexture(unit, texture) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  }

  function drawInto(texture, width, height) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function buildGlow(target, { size, sigma }) {
    const scale = size / Math.max(photo.width, photo.height);
    const width = Math.max(1, Math.round(photo.width * scale));
    const height = Math.max(1, Math.round(photo.height * scale));
    for (const texture of [target, resources.scratch]) {
      bindTexture(0, texture);
      // sRGB storage keeps dim glow smooth with 8 bits and still blurs in linear light.
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.useProgram(resources.bright.program);
    bindTexture(0, resources.image);
    drawInto(target, width, height);
    const { program, uniforms } = resources.blur;
    gl.useProgram(program);
    gl.uniform1f(uniforms.sigma, sigma);
    gl.uniform2f(uniforms.stepUv, 1 / width, 0);
    bindTexture(0, target);
    drawInto(resources.scratch, width, height);
    gl.uniform2f(uniforms.stepUv, 0, 1 / height);
    bindTexture(0, resources.scratch);
    drawInto(target, width, height);
  }

  function uploadPhoto() {
    bindTexture(0, resources.image);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, photo);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, resources.framebuffer);
    buildGlow(resources.tight, TIGHT_BLUR);
    buildGlow(resources.wide, WIDE_BLUR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Returns the stamp's place in output pixels, redrawing its texture only when it changed. */
  function placeStamp(text, { x, y, w, h }) {
    if (!text.trim()) return [0, 0, 0, 0];
    const short = Math.min(w, h);
    const margin = short * STAMP_MARGIN;
    const key = `${w}x${h} ${text}`;
    if (key !== stampKey) {
      const { canvas: drawn, pad } = drawStamp(text, short * STAMP_HEIGHT, w - margin * 2);
      bindTexture(3, resources.stamp);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, drawn);
      stampSize = { w: drawn.width, h: drawn.height, pad };
      stampKey = key;
    }
    const { w: sw, h: sh, pad } = stampSize;
    return [Math.round(x + w - margin - sw + pad), Math.round(y + h - margin - sh + pad), sw, sh];
  }

  function draw(settings, limit = Infinity) {
    const s = { ...DEFAULT_SETTINGS, ...settings };
    const look = getLook(s.look);
    const layout = getLayout(photo.width, photo.height, s.border, {
      maxSide: Math.min(limit, maxSide), maxPixels: MAX_PIXELS,
    });
    // Setting the size clears the canvas and is slow, so skip it while a slider moves.
    if (canvas.width !== layout.width) canvas.width = layout.width;
    if (canvas.height !== layout.height) canvas.height = layout.height;
    const stampRect = placeStamp(s.dateStamp, layout.photo);

    const { program, uniforms: u } = resources.finish;
    gl.useProgram(program);
    [resources.image, resources.tight, resources.wide, resources.stamp].forEach((t, unit) => bindTexture(unit, t));
    gl.uniform1i(u.image, 0);
    gl.uniform1i(u.tightGlow, 1);
    gl.uniform1i(u.wideGlow, 2);
    gl.uniform1i(u.stamp, 3);
    gl.uniform2f(u.outputSize, layout.width, layout.height);
    gl.uniform4f(u.photoRect, layout.photo.x, layout.photo.y, layout.photo.w, layout.photo.h);
    gl.uniform4fv(u.stampRect, stampRect);
    gl.uniform1i(u.borderShape, layout.shape);
    for (const name of SLIDERS) gl.uniform1f(u[name], s[name]);
    // Each row of the mix is uploaded as a column; the shader puts the colour on the left to match.
    gl.uniformMatrix3fv(u.lookMix, false, look.mix);
    gl.uniform3fv(u.lookGamma, look.gamma);
    gl.uniform3fv(u.lookLift, look.lift);
    gl.uniform3fv(u.lookGain, look.gain);
    gl.uniform1f(u.lookContrast, look.contrast);
    gl.uniform1f(u.lookSaturation, look.saturation);
    gl.viewport(0, 0, layout.width, layout.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function requireImage() {
    if (!hasImage) throw new Error('Call setImage before drawing');
  }

  const onLost = (event) => event.preventDefault(); // Without this the browser never restores it.
  const onRestored = () => {
    resources = createResources(gl);
    stampKey = '';
    if (!hasImage) return;
    uploadPhoto();
    if (lastRender) draw(lastRender.settings, lastRender.maxSize);
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    setImage(source, width, height) {
      if (!(width > 0 && height > 0)) throw new Error(`Bad image size ${width} x ${height}`);
      const scale = fitScale(width, height, { maxSide, maxPixels: MAX_PIXELS });
      photo.width = Math.max(1, Math.floor(width * scale));
      photo.height = Math.max(1, Math.floor(height * scale));
      const ctx = photo.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Not enough memory to open this photo');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, photo.width, photo.height);
      hasImage = true;
      if (!gl.isContextLost()) uploadPhoto();
    },

    render(settings, { maxSize } = {}) {
      requireImage();
      lastRender = { settings: { ...settings }, maxSize };
      if (!gl.isContextLost()) draw(settings, maxSize); // Otherwise drawn once it is restored.
    },

    async exportBlob(settings, { quality = DEFAULT_QUALITY, maxSize } = {}) {
      requireImage();
      if (gl.isContextLost()) throw new Error('The photo is still loading. Try again in a moment');
      draw(settings, maxSize);
      const complete = gl.drawingBufferWidth === canvas.width && gl.drawingBufferHeight === canvas.height;
      // Copy, then put the preview back in the same step, so the big version never shows on screen.
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      const ctx = copy.getContext('2d', { alpha: false });
      ctx?.drawImage(canvas, 0, 0);
      if (lastRender) draw(lastRender.settings, lastRender.maxSize);
      if (!ctx || !complete) throw new Error('Not enough memory to save at this size');
      const blob = await new Promise((resolve) => copy.toBlob(resolve, 'image/jpeg', quality));
      copy.width = copy.height = 0; // Safari holds canvas memory until the size is zero.
      if (!blob) throw new Error('Could not create the JPEG');
      return blob;
    },

    destroy() {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      const { buffer, framebuffer, bright, blur, finish, ...textures } = resources;
      gl.deleteBuffer(buffer);
      gl.deleteFramebuffer(framebuffer);
      for (const { program } of [bright, blur, finish]) gl.deleteProgram(program);
      for (const texture of Object.values(textures)) gl.deleteTexture(texture);
      photo.width = photo.height = 0;
      hasImage = false;
    },
  };
}
