import assert from 'node:assert/strict';
import test from 'node:test';
import { blockRatiosToRects } from '../src/lib/blockUtils.ts';
import { computeReflectionPath } from '../src/lib/reflectionGeometry.ts';
import { findBlockRatios, scanBlocks } from '../src/lib/findBlocks.ts';
import { BLOCK_SIZE_RATIO } from '../src/constants.ts';
import { BLOCK_COLORS, BLOCK_SAMPLE_X, BLOCK_SAMPLE_Y } from '../src/lib/blockSignatures.ts';

const width = 480;
const height = 420;
const stage = { x: 20, y: 35, width: 440, height: 350 };
const scale = width / 709;

function render(tiles) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const shade = ((Math.floor(x / 37) + Math.floor(y / 39)) % 2) * 32;
      data.set([94 + shade, 113 + shade, 130 + shade, 255], (y * width + x) * 4);
    }
  }
  for (const {x, y, kind, cover} of tiles) {
    for (const [row, colors] of BLOCK_COLORS[kind].entries()) {
      for (const [col, hex] of colors.split(' ').entries()) {
        const dx = Math.round(BLOCK_SAMPLE_X[col] * scale);
        const dy = Math.round(BLOCK_SAMPLE_Y[row] * scale);
        const rgb = parseInt(hex, 16);
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const jitter = ((x + y + dx + dy) % 7) - 3;
            const masked = cover === 'wide' ? BLOCK_SAMPLE_Y[row] > -22 && BLOCK_SAMPLE_X[col] < 20
              : cover === 'top-only' ? BLOCK_SAMPLE_Y[row] > -22
              : cover && dx < 7;
            const color = masked ? [41, 170, 72] :
              [(rgb >> 16) + jitter, ((rgb >> 8) & 255) + jitter, (rgb & 255) + jitter];
            data.set([...color, 255], 4 * ((y + dy + oy) * width + x + dx + ox));
          }
        }
      }
    }
  }
  return data;
}

test('finds both faces and anchors at their upper face, not the pedestal', () => {
  const tiles = [{x: 180, y: 150, kind: 0}, {x: 240, y: 150, kind: 1}];
  const result = scanBlocks(render(tiles), width, height, stage);
  assert.equal(result.length, 2);
  for (const t of tiles) assert.ok(result.some((p) => p.kind === t.kind && Math.hypot(p.x - t.x, p.y - t.y) <= 2));
  assert.ok(result.every((p) => Math.abs(p.size - 88 * scale) < 3));
});

test('recovers a covered face next to a known tile, not a missing tile or a lone fragment', () => {
  const hidden = {x: 180, y: 150, kind: 1, cover: true};
  const visible = {x: 240, y: 150, kind: 0};
  const result = scanBlocks(render([hidden, visible]), width, height, stage);
  assert.equal(result.length, 2);
  assert.ok(result.some((p) => p.kind === 1 && Math.hypot(p.x - hidden.x, p.y - hidden.y) <= 3));
  assert.equal(scanBlocks(render([visible]), width, height, stage).length, 1);
  assert.deepEqual(scanBlocks(render([hidden]), width, height, stage), []);
});

test('recovers a mostly hidden dark block four tiles away without filling the gaps', () => {
  const visible = {x: 389, y: 150, kind: 1};
  const hidden = {x: 151, y: 150, kind: 1, cover: 'wide'};
  const scan = (tiles) => scanBlocks(render(tiles), width, height, stage);
  const actual = scan([visible, hidden]);
  const anchor = scan([visible]);
  assert.equal(anchor.length, 1);
  assert.equal(actual.length, 2);
  assert.deepEqual(actual.find((m) => m.x > 300), anchor[0]);
  assert.ok(actual.some((m) => m.kind === 1 && Math.hypot(m.x - hidden.x, m.y - hidden.y) <= 2));
  assert.deepEqual(scan([visible, {...hidden, cover: 'top-only'}]), anchor);
  assert.deepEqual(scan([hidden]), []);
});

test('ignores square scenery and faces outside the playfield', () => {
  assert.deepEqual(scanBlocks(render([{x: 240, y: 360, kind: 1}]), width, height,
    {...stage, height: 300}), []);
});

test('uses the fixed calibrated collision size even for a saved detected block with a smaller face', () => {
  const bounds = { x: 10, y: 20, width: 200, height: 300 };
  const center = { x: 0.5, y: 0.5 };
  const saved = { ...center, sizeRatio: 0.12 };
  const [rect] = blockRatiosToRects([saved], bounds);
  assert.deepEqual(rect, { x: 86, y: 146, width: 48, height: 48 });
  assert.deepEqual(blockRatiosToRects([center], bounds), [rect]);
  // This shot misses the visible face but clips the larger collision box.
  const path = computeReflectionPath({ x: 30, y: 155 }, 0, bounds, 1, 400, [rect]);
  assert.deepEqual(path[0].end, { x: 86, y: 155 });
});

test('detected placements preserve x and scale the artwork-to-center correction', () => {
  const imageData = render([{x: 180, y: 150, kind: 0}, {x: 300, y: 150, kind: 1}]);
  const scanArea = { x: 20, y: 35, width: 440, height: 385 };
  const matches = scanBlocks(imageData, width, height, scanArea);
  assert.equal(matches.length, 2);
  const documentBefore = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => ({
      drawImage() {},
      getImageData: () => ({ data: imageData }),
    }) }) },
  });
  try {
    for (const factor of [1, 2]) {
      const bounds = Object.fromEntries(Object.entries(scanArea).map(([k, v]) => [k, v * factor]));
      const placements = findBlockRatios({ naturalWidth: width * factor, naturalHeight: height * factor }, bounds);
      assert.equal(placements.length, 2);
      for (const [i, match] of matches.entries()) {
        const placement = placements[i];
        const offset = (match.kind === 0 ? 8 : 9.5) * width * factor / 709;
        assert.ok(Math.abs(placement.x * bounds.width + bounds.x - match.x * factor) < 1e-6);
        assert.ok(Math.abs(placement.y * bounds.height + bounds.y - match.y * factor - offset) < 1e-6);
      }
    }
  } finally {
    if (documentBefore) Object.defineProperty(globalThis, 'document', documentBefore);
    else delete globalThis.document;
  }
});

test('replays a top hit, a side hit, and the two shots straddling the lower corner', () => {
  // Measured on 709 × 1536 captures; these are geometric fixtures, not image files.
  const bounds = { x: 28, y: 292, width: 653, height: 745 };
  const centers = [[76.81, 406.10], [310.19, 872.50], [398.81, 872.50], [630.71, 406.10]];
  const blocks = blockRatiosToRects(centers.map(([x, y]) => ({
    x: (x - bounds.x) / bounds.width, y: (y - bounds.y) / bounds.height,
  })), bounds);
  assert.ok(blocks.every(b => Math.abs(b.width - bounds.width * BLOCK_SIZE_RATIO) < 1e-6));
  const trace = (x, intercept, slope) => computeReflectionPath(
    { x, y: intercept + slope * x }, -Math.atan(slope) * 180 / Math.PI, bounds, 1, 2000, blocks,
  );
  const [top, topBounce] = trace(300, 108, 1.59);
  assert.ok(Math.abs(top.end.y - 795) < 1.5);
  assert.ok(topBounce.end.y < top.end.y);
  const [side, sideBounce] = trace(420, 560.94, -0.2905);
  assert.ok(Math.abs(side.end.x - 552) < 1.5);
  assert.ok(sideBounce.end.x < side.end.x);
  const [hitsCorner] = trace(37, 681.24, 1.1458);
  const [missesCorner] = trace(37, 687.94, 1.1403);
  assert.ok(Math.abs(hitsCorner.end.x - 232) < 1.5);
  assert.equal(missesCorner.end.y, bounds.y + bounds.height);
  const [passesBelowUpperBlock] = trace(350, 490.79, -0.0074);
  assert.equal(passesBelowUpperBlock.end.x, bounds.x + bounds.width);
});
