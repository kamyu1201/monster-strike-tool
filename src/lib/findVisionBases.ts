import type { Point, Rect } from '../types';

const SCAN_WIDTH = 420;
const REFERENCE_WIDTH = 709;
const SCALES = [0.92, 0.96, 1, 1.04, 1.08];
// Relative to the screenshot width. Ignore the center: attack counters can cover it.
const RINGS = [19, 25, 30, 35, 42, 46];
const DIRECTIONS = 16;
const COARSE_RING_SCORE = 650;
const MIN_RING_SCORE = 760;
const CLEAR_RING_SCORE = 1450;

export function scanVisionBases(data: Uint8ClampedArray, width: number, height: number, area: Rect): Point[] {
  const gray = new Uint8Array(width * height);
  const chroma = new Uint8Array(gray.length);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    const r = data[j], g = data[j + 1], b = data[j + 2];
    gray[i] = (r + g + b) / 3;
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  const patterns = SCALES.map((scale) => Array.from({ length: DIRECTIONS }, (_, i) => {
    const angle = (i + 0.5) * 2 * Math.PI / DIRECTIONS;
    return RINGS.map((r) => {
      const radius = r * scale * width / REFERENCE_WIDTH;
      return Math.round(radius * Math.sin(angle)) * width + Math.round(radius * Math.cos(angle));
    });
  }));
  const radius = Math.ceil(46 * SCALES[SCALES.length - 1] * width / REFERENCE_WIDTH);
  const minX = Math.max(radius, Math.ceil(area.x));
  const maxX = Math.min(width - radius - 1, Math.floor(area.x + area.width));
  const minY = Math.max(radius, Math.ceil(area.y));
  const maxY = Math.min(height - radius - 1, Math.floor(area.y + area.height));

  const scoreAt = (at: number, pattern: number[][]) => {
    let count = 0, contrast = 0;
    for (const [a, b, c, d, e, f] of pattern) {
      if (chroma[at + a] > 52 || chroma[at + c] > 52 || chroma[at + e] > 52) continue;
      const gradient = Math.min(
        gray[at + a] - gray[at + b], gray[at + c] - gray[at + d],
        gray[at + e] - gray[at + d], gray[at + e] - gray[at + f],
      );
      if (gradient < 18) continue;
      count++;
      contrast += Math.min(gradient, 100);
    }
    return count * 100 + contrast;
  };

  const peaks: Array<Point & { score: number }> = [];
  const minSeparation = width * 0.09;
  for (let y = minY; y <= maxY; y += 2) {
    for (let x = minX; x <= maxX; x += 2) {
      for (const pattern of patterns) {
        const score = scoreAt(y * width + x, pattern);
        if (score < COARSE_RING_SCORE) continue;
        const nearby = peaks.find((p) => Math.hypot(p.x - x, p.y - y) < minSeparation);
        if (!nearby) peaks.push({ x, y, score });
        else if (score > nearby.score) Object.assign(nearby, { x, y, score });
      }
    }
  }
  for (const p of peaks) {
    const { x, y } = p;
    for (let yy = Math.max(minY, y - 1); yy <= Math.min(maxY, y + 1); yy++) {
      for (let xx = Math.max(minX, x - 1); xx <= Math.min(maxX, x + 1); xx++) {
        for (const pattern of patterns) {
          const score = scoreAt(yy * width + xx, pattern);
          if (score > p.score) Object.assign(p, { x: xx, y: yy, score });
        }
      }
    }
  }
  // One good ring can corroborate a second partially hidden by an attack timer,
  // but isolated or entirely ambiguous matches should not populate a layout.
  const confirmed = peaks.filter((p) => p.score >= MIN_RING_SCORE);
  return confirmed.length >= 2 && confirmed.some((p) => p.score >= CLEAR_RING_SCORE)
    ? confirmed.map(({ x, y }) => ({ x, y }))
    : [];
}

/** Read the screenshot locally and return detected centers as stage-relative coordinates. */
export function findVisionBaseRatios(image: HTMLImageElement, stage: Rect): Point[] {
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth || !naturalHeight || stage.width <= 0 || stage.height <= 0) return [];
  const scale = SCAN_WIDTH / naturalWidth;
  // Keep room for the ring around a center near the calibrated boundary.
  const margin = Math.ceil(naturalWidth * 0.08);
  const y0 = Math.max(0, stage.y - margin);
  const span = Math.min(naturalHeight, stage.y + stage.height + margin) - y0;
  const height = Math.round(span * scale);
  if (height <= 0 || height > SCAN_WIDTH * 3) return [];
  const canvas = document.createElement('canvas');
  canvas.width = SCAN_WIDTH;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return [];
  context.drawImage(image, 0, y0, naturalWidth, span, 0, 0, SCAN_WIDTH, height);
  const sy = height / span;
  return scanVisionBases(context.getImageData(0, 0, SCAN_WIDTH, height).data, SCAN_WIDTH, height, {
    x: stage.x * scale, y: (stage.y - y0) * sy, width: stage.width * scale, height: stage.height * sy,
  }).map(({ x, y }) => ({
    x: (x / scale - stage.x) / stage.width,
    y: (y / sy + y0 - stage.y) / stage.height,
  }));
}
