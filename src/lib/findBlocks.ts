import type { BlockRatio, Point, Rect } from '../types';
import { BLOCK_COLORS, BLOCK_SAMPLE_X, BLOCK_SAMPLE_Y } from './blockSignatures.ts';

const REFERENCE_WIDTH = 709;
const SCAN_WIDTH = 480;
const TILE = 88;
// Match anchors are on the artwork; collision centers sit lower. These offsets
// are measured at REFERENCE_WIDTH, separately for the red and dark signatures.
const BLOCK_CENTER_Y_OFFSETS = [8, 9.5];
const SCALES = [0.94, 0.98, 1, 1.04, 1.09];
const FULL_LIMIT = 31;
const PART_LIMIT = 20;
const PART_FULL_LIMIT = 51;
const OCCLUDED_TOP_LIMIT = 16;
const OCCLUDED_EDGE_LIMIT = 19;
const OCCLUDED_BASE_LIMIT = 15;
const MAX_OCCLUDED_GAP = 4;

const signatures = BLOCK_COLORS.map((rows) => rows.flatMap((row, j) =>
  row.split(' ').map((hex, i) => {
    const rgb = parseInt(hex, 16);
    return { dx: BLOCK_SAMPLE_X[i], dy: BLOCK_SAMPLE_Y[j], r: rgb >> 16, g: (rgb >> 8) & 255, b: rgb & 255 };
  }),
));

type Sample = { pixel: number; r: number; g: number; b: number };
type Match = Point & { score: number; size: number; kind: number };

function scoreAt(data: Uint8ClampedArray, at: number, samples: Sample[], limit: number) {
  let score = 0;
  const stop = 3 * samples.length * limit;
  for (const { pixel, r, g, b } of samples) {
    const p = at + pixel;
    const error = Math.abs(data[p] - r) + Math.abs(data[p + 1] - g) + Math.abs(data[p + 2] - b);
    score += Math.min(error, 186) + (error > 75 ? 42 : 0);
    if (score > stop) return Infinity;
  }
  return score / (3 * samples.length);
}

// Conservative local matching: recover an obscured face from an intact half only
// next to a confirmed tile, never infer unobserved tiles from the row alone.
export function scanBlocks(data: Uint8ClampedArray, width: number, height: number, stage: Rect): Match[] {
  if (width < 80 || height < 80 || data.length !== width * height * 4) return [];
  const unit = width / REFERENCE_WIDTH;
  const margin = (v: number) => Math.ceil(v * unit * SCALES[SCALES.length - 1]);
  const minX = Math.max(margin(37), Math.ceil(stage.x));
  const maxX = Math.min(width - 1 - margin(37), Math.floor(stage.x + stage.width));
  const minY = Math.max(margin(26), Math.ceil(stage.y));
  const maxY = Math.min(height - 1 - margin(58), Math.floor(stage.y + stage.height));
  const fits = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  const patterns = SCALES.flatMap((scale) => signatures.map((signature, kind) => {
    const factor = unit * scale;
    const full = signature.map(({dx, dy, ...rgb}) => ({
      ...rgb, pixel: 4 * (Math.round(dy * factor) * width + Math.round(dx * factor)),
    }));
    return {
      kind, size: TILE * factor, full,
      top: full.filter((_, i) => signature[i].dy <= -22),
      exposedSides: [-1, 1].map((side) => ({
        edge: full.filter((_, i) => side * signature[i].dx >= 20 &&
          signature[i].dy >= -8 && signature[i].dy <= 34),
        base: full.filter((_, i) => side * signature[i].dx >= 20 &&
          signature[i].dy >= 40 && signature[i].dy <= 53),
      })),
      left: full.filter((_, i) => signature[i].dx <= -12),
      right: full.filter((_, i) => signature[i].dx >= 12),
    };
  }));
  const candidates: Match[] = [];
  for (let y = minY; y <= maxY; y += 2) {
    for (let x = minX; x <= maxX; x += 2) {
      const at = 4 * (y * width + x);
      for (const p of patterns) {
        const score = scoreAt(data, at, p.full, FULL_LIMIT + 4);
        if (score !== Infinity) candidates.push({ x, y, score, size: p.size, kind: p.kind });
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const matches: Match[] = [];
  const near = (x: number, y: number) => matches.some((m) => Math.hypot(m.x - x, m.y - y) < TILE * unit * 0.68);
  for (const c of candidates) {
    if (near(c.x, c.y)) continue;
    let best = c;
    for (let y = c.y - 1; y <= c.y + 1; y++) {
      for (let x = c.x - 1; x <= c.x + 1; x++) {
        if (!fits(x, y)) continue;
        for (const p of patterns) {
          const score = scoreAt(data, 4 * (y * width + x), p.full, Math.min(FULL_LIMIT, best.score));
          if (score < best.score) best = { x, y, score, size: p.size, kind: p.kind };
        }
      }
    }
    if (best.score <= FULL_LIMIT && !near(best.x, best.y)) matches.push(best);
  }

  const confirmed = matches.filter((m) => m.score < 30);
  for (const neighbor of confirmed) {
    for (const direction of [-1, 1]) {
      const x0 = Math.round(neighbor.x + direction * neighbor.size);
      if (near(x0, neighbor.y)) continue;
      let best: Match | undefined;
      for (let y = neighbor.y - 2; y <= neighbor.y + 2; y++) {
        for (let x = x0 - 3; x <= x0 + 3; x++) {
          if (!fits(x, y)) continue;
          const at = 4 * (y * width + x);
          for (const p of patterns) {
            if (Math.abs(p.size - neighbor.size) > 0.05 * neighbor.size) continue;
            const score = Math.min(scoreAt(data, at, p.left, PART_LIMIT), scoreAt(data, at, p.right, PART_LIMIT));
            if (score >= (best?.score ?? Infinity) || scoreAt(data, at, p.full, PART_FULL_LIMIT) === Infinity) continue;
            best = { x, y, score, size: p.size, kind: p.kind };
          }
        }
      }
      if (best && !near(best.x, best.y)) matches.push(best);
    }
  }
  // A character may cover more than half a dark block. Search the same
  // tile row from a confirmed dark block, but require the top, one side,
  // and the base of that same side to agree. Never fill a gap by position alone.
  for (const anchor of confirmed.filter((m) => m.kind === 1)) {
    for (const direction of [-1, 1]) {
      for (let gap = 1; gap <= MAX_OCCLUDED_GAP; gap++) {
        const x0 = Math.round(anchor.x + direction * gap * TILE * unit);
        if (near(x0, anchor.y)) continue;
        const tolerance = Math.ceil(2 + gap * 1.2);
        let best: Match | undefined;
        for (let y = anchor.y - 2; y <= anchor.y + 2; y++) {
          for (let x = x0 - tolerance; x <= x0 + tolerance; x++) {
            if (!fits(x, y) || near(x, y)) continue;
            const at = 4 * (y * width + x);
            for (const p of patterns) {
              if (p.kind !== anchor.kind || Math.abs(p.size - anchor.size) > anchor.size * 0.11) continue;
              const top = scoreAt(data, at, p.top, OCCLUDED_TOP_LIMIT);
              if (top === Infinity) continue;
              for (const { edge, base } of p.exposedSides) {
                const side = scoreAt(data, at, edge, OCCLUDED_EDGE_LIMIT);
                const foot = scoreAt(data, at, base, OCCLUDED_BASE_LIMIT);
                const score = (top + side + foot) / 3;
                if (score < (best?.score ?? Infinity) &&
                    scoreAt(data, at, p.full, PART_FULL_LIMIT) !== Infinity) {
                  best = { x, y, score, size: p.size, kind: p.kind };
                }
              }
            }
          }
        }
        if (best) matches.push(best);
      }
    }
  }
  return matches;
}

/** Read only the playfield and a padding band for the tile signatures. */
export function findBlockRatios(image: HTMLImageElement, stage: Rect): BlockRatio[] {
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth || !naturalHeight || stage.width <= 0 || stage.height <= 0) return [];
  const scale = SCAN_WIDTH / naturalWidth;
  const padding = Math.ceil(naturalWidth * 0.1);
  const top = Math.max(0, Math.floor(stage.y - padding));
  const bottom = Math.min(naturalHeight, Math.ceil(stage.y + stage.height + padding));
  const span = bottom - top;
  const height = Math.round(span * scale);
  if (height < 80 || height > SCAN_WIDTH * 3) return [];
  const canvas = document.createElement('canvas');
  canvas.width = SCAN_WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(image, 0, top, naturalWidth, span, 0, 0, SCAN_WIDTH, height);
  const yScale = height / span;
  const area = { x: stage.x * scale, y: (stage.y - top) * yScale, width: stage.width * scale, height: stage.height * yScale };
  return scanBlocks(ctx.getImageData(0, 0, SCAN_WIDTH, height).data, SCAN_WIDTH, height, area)
    .map(({x, y, kind}) => ({
      x: (x - area.x) / area.width,
      y: (y - area.y + BLOCK_CENTER_Y_OFFSETS[kind] * naturalWidth / REFERENCE_WIDTH * yScale) / area.height,
    }));
}
