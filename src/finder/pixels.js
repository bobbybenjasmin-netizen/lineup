// Small image helpers shared by tracking and composition. Only the canvas functions touch the DOM.
// Coordinates are continuous: the centre of pixel i is i + 0.5, so moving between pyramid levels is a plain scale.

export function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Returns a reader that shrinks a source onto one reused canvas and gives back its RGBA pixels. */
export function createReader() {
  const canvas = makeCanvas(1, 1);
  // Keeps the canvas in main memory; otherwise every read waits for the GPU.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not create a 2D canvas to read the camera image');
  return (source, width, height) => {
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      // Resizing a canvas resets this.
      context.imageSmoothingQuality = 'medium';
    }
    context.drawImage(source, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  };
}

/** Size with the given short side and the source's shape. */
export function fitShortSide(width, height, shortSide) {
  if (!(width > 0 && height > 0)) throw new Error('The camera image has no size yet');
  const scale = shortSide / Math.min(width, height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export function toGray(rgba, width, height) {
  const data = new Float32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return { data, width, height };
}

export function halve(image) {
  const width = image.width >> 1;
  const height = image.height >> 1;
  const data = new Float32Array(width * height);
  const src = image.data;
  for (let y = 0; y < height; y++) {
    let a = 2 * y * image.width;
    let b = a + image.width;
    for (let x = 0; x < width; x++, a += 2, b += 2) {
      data[y * width + x] = (src[a] + src[a + 1] + src[b] + src[b + 1]) / 4;
    }
  }
  return { data, width, height };
}

/** Bilinear sample at a continuous position, held at the edges. */
export function sample(image, x, y) {
  const { data, width, height } = image;
  const px = Math.min(Math.max(x - 0.5, 0), width - 1.001);
  const py = Math.min(Math.max(y - 0.5, 0), height - 1.001);
  const x0 = px | 0;
  const y0 = py | 0;
  const fx = px - x0;
  const i = y0 * width + x0;
  const top = data[i] + (data[i + 1] - data[i]) * fx;
  const bottom = data[i + width] + (data[i + width + 1] - data[i + width]) * fx;
  return top + (bottom - top) * (py - y0);
}

/** Summed-area table, one row and column larger than the image. */
export function integral(data, width, height) {
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += data[y * width + x];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }
  return { sums, stride, width, height };
}

/** Sum over whole pixels x0..x1, y0..y1 (end not included), clipped to the image. */
export function sumRect({ sums, stride, width, height }, x0, y0, x1, y1) {
  const left = Math.min(Math.max(Math.round(x0), 0), width);
  const right = Math.min(Math.max(Math.round(x1), left), width);
  const top = Math.min(Math.max(Math.round(y0), 0), height);
  const bottom = Math.min(Math.max(Math.round(y1), top), height);
  return sums[bottom * stride + right] - sums[top * stride + right] - sums[bottom * stride + left] + sums[top * stride + left];
}

export function boxBlur(data, width, height, radius) {
  const { sums, stride } = integral(data, width, height);
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius) * stride;
    const bottom = Math.min(height, y + radius + 1) * stride;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius);
      const right = Math.min(width, x + radius + 1);
      const count = (right - left) * ((bottom - top) / stride);
      out[y * width + x] = (sums[bottom + right] - sums[top + right] - sums[bottom + left] + sums[top + left]) / count;
    }
  }
  return out;
}
