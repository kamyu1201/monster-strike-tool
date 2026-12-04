import assert from 'node:assert/strict';
import test from 'node:test';
import { scanVisionBases } from '../src/lib/findVisionBases.ts';

const width = 280;
const height = 220;
const area = { x: 12, y: 12, width: 256, height: 196 };
const centers = [{ x: 83, y: 72 }, { x: 194, y: 158 }];

function render(discs, occluded = false) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      // Blue background and purple circles should be ignored.
      const decoration = Math.abs(Math.hypot(x - 140, y - 108) - 20) < 4;
      pixels.set(decoration ? [101, 40, 181, 255] : [110, 160, 207, 255], i);
      for (const [n, center] of discs.entries()) {
        const dx = x - center.x;
        const dy = y - center.y;
        const r = Math.hypot(dx, dy) * 709 / width;
        if (r > 48) continue;
        if (n === 1 && occluded && dy < 0 && Math.abs(dx) > 4) {
          pixels.set([235, 18, 18, 255], i);
          continue;
        }
        const light = (r >= 16 && r < 22) || (r >= 28 && r < 32) || (r >= 39 && r < 45);
        const value = light ? 170 : 45;
        pixels.set([value, value + 3, value + 5, 255], i);
      }
    }
  }
  return pixels;
}

test('locates both centers with a colored counter partially covering one ring', () => {
  const result = scanVisionBases(render(centers, true), width, height, area);
  assert.equal(result.length, 2);
  for (const center of centers) assert.ok(result.some((p) => Math.hypot(p.x - center.x, p.y - center.y) <= 2));
});

test('background circles and an isolated candidate do not populate a layout', () => {
  assert.deepEqual(scanVisionBases(render([]), width, height, area), []);
  assert.deepEqual(scanVisionBases(render(centers.slice(0, 1)), width, height, area), []);
});
