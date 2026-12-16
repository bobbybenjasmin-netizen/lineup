// Camera access. Zoom is done by cropping, so the tracker always sees the whole frame.

const IDEAL_LONG_SIDE = 3840;
const IDEAL_SHORT_SIDE = 2160;

export class Camera {
  #video;
  #stream = null;
  facing = 'environment';

  constructor(video) { this.#video = video; }

  get width() { return this.#video.videoWidth; }
  get height() { return this.#video.videoHeight; }
  get ready() { return this.#stream !== null && this.#video.readyState >= 2 && this.width > 0; }
  get mirrored() { return this.facing === 'user'; }
  /** True when iOS ended the stream, which it does when the app goes to the background. */
  get ended() { return this.#stream !== null && this.#stream.getTracks().some((t) => t.readyState === 'ended'); }

  async start(facing = this.facing) {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera access here', 'NotSupportedError');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: facing, width: { ideal: IDEAL_LONG_SIDE }, height: { ideal: IDEAL_SHORT_SIDE } },
    });
    this.facing = facing;
    this.#stream = stream;
    this.#video.srcObject = stream;
    await this.#video.play();
  }

  stop() {
    this.#stream?.getTracks().forEach((t) => t.stop());
    this.#stream = null;
    this.#video.srcObject = null;
  }

  /** Draw part of the frame (normalised rect) into a canvas, at most maxWidth wide. */
  draw(canvas, rect, maxWidth = Infinity, mirrored = false) {
    const sw = rect.w * this.width;
    const sh = rect.h * this.height;
    const scale = Math.min(1, maxWidth / sw);
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const ctx = canvas.getContext('2d', { willReadFrequently: maxWidth !== Infinity });
    ctx.setTransform(mirrored ? -1 : 1, 0, 0, 1, mirrored ? w : 0, 0);
    ctx.drawImage(this.#video, rect.x * this.width, rect.y * this.height, sw, sh, 0, 0, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }
}
