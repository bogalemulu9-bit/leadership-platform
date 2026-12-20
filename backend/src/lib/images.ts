import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { AppError } from './errors';

export interface Rgba {
  width: number;
  height: number;
  data: Buffer; // RGBA, 4 bytes per pixel
}

export function decodeImage(buf: Buffer, mime: string): Rgba {
  try {
    if (mime === 'image/png') {
      const p = PNG.sync.read(buf);
      return { width: p.width, height: p.height, data: p.data };
    }
    if (mime === 'image/jpeg') {
      const j = jpeg.decode(buf, { useTArray: false, formatAsRGBA: true, maxMemoryUsageInMB: 100, maxResolutionInMP: 20 });
      return { width: j.width, height: j.height, data: j.data as Buffer };
    }
  } catch {
    throw new AppError('VALIDATION_ERROR', 'This picture could not be read. Try another photo.', { file: 'Unreadable' });
  }
  throw new AppError('VALIDATION_ERROR', 'Use a PNG or JPG picture', { file: 'PNG or JPG only' });
}

export const encodePng = (img: Rgba): Buffer => {
  const p = new PNG({ width: img.width, height: img.height });
  img.data.copy(p.data);
  return PNG.sync.write(p);
};

/** Shrink by averaging blocks so the longest side is at most `max` pixels. */
export function downscale(img: Rgba, max: number): Rgba {
  const f = Math.ceil(Math.max(img.width, img.height) / max);
  if (f <= 1) return img;
  const w = Math.floor(img.width / f);
  const h = Math.floor(img.height / f);
  const out = Buffer.alloc(w * h * 4);
  const n = f * f;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let dy = 0; dy < f; dy++) {
        let i = ((y * f + dy) * img.width + x * f) * 4;
        for (let dx = 0; dx < f; dx++, i += 4) {
          r += img.data[i];
          g += img.data[i + 1];
          b += img.data[i + 2];
          a += img.data[i + 3];
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = a / n;
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Make the paper transparent and keep the ink. Works on phone photos with uneven light:
 * the paper brightness is estimated per block (90th percentile) and interpolated.
 * Then the picture is cropped to the ink with a small margin.
 */
export function removePaper(src: Rgba): Rgba {
  const { width: w, height: h, data } = src;
  const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; p < w * h; p++, i += 4) {
    const a = data[i + 3] / 255;
    // Already-transparent pixels count as white paper.
    lum[p] = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * a + 255 * (1 - a);
  }
  const B = Math.max(16, Math.round(Math.max(w, h) / 16));
  const bw = Math.ceil(w / B);
  const bh = Math.ceil(h / B);
  const bg = new Float32Array(bw * bh);
  const sample: number[] = [];
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      sample.length = 0;
      for (let y = by * B; y < Math.min(h, (by + 1) * B); y += 2) for (let x = bx * B; x < Math.min(w, (bx + 1) * B); x += 2) sample.push(lum[y * w + x]);
      sample.sort((a, b) => a - b);
      bg[by * bw + bx] = sample[Math.floor(sample.length * 0.9)] ?? 255;
    }
  }
  // A block that is almost all ink would look like dark paper; never let paper be darker than the overall paper level minus a margin.
  const sorted = Array.from(bg).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.5)] - 40;
  for (let i = 0; i < bg.length; i++) bg[i] = Math.max(bg[i], floor);

  const bgAt = (x: number, y: number) => {
    const fx = Math.min(bw - 1, Math.max(0, x / B - 0.5));
    const fy = Math.min(bh - 1, Math.max(0, y / B - 0.5));
    const x0 = Math.floor(fx),
      y0 = Math.floor(fy);
    const x1 = Math.min(bw - 1, x0 + 1),
      y1 = Math.min(bh - 1, y0 + 1);
    const tx = fx - x0,
      ty = fy - y0;
    const top = bg[y0 * bw + x0] * (1 - tx) + bg[y0 * bw + x1] * tx;
    const bot = bg[y1 * bw + x0] * (1 - tx) + bg[y1 * bw + x1] * tx;
    return top * (1 - ty) + bot * ty;
  };

  const out = Buffer.alloc(w * h * 4);
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      const paper = bgAt(x, y);
      const diff = paper - lum[p];
      // Within 18 of the paper: transparent. 70 darker or more: solid ink. Smooth in between.
      const alpha = Math.max(0, Math.min(1, (diff - 18) / 52));
      if (alpha <= 0) continue;
      // Deepen the ink a little so faint pen strokes print clearly.
      out[i] = data[i] * 0.85;
      out[i + 1] = data[i + 1] * 0.85;
      out[i + 2] = data[i + 2] * 0.85;
      out[i + 3] = Math.round(alpha * 255);
      if (alpha > 0.35) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0)
    throw new AppError('VALIDATION_ERROR', 'No ink found in this picture. Sign with a dark pen on white paper and try again.', { file: 'No ink found' });
  const pad = Math.round(Math.max(w, h) * 0.02) + 2;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad);
  maxY = Math.min(h - 1, maxY + pad);
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const crop = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.copy(crop, y * cw * 4, ((minY + y) * w + minX) * 4, ((minY + y) * w + maxX + 1) * 4);
  return { width: cw, height: ch, data: crop };
}
