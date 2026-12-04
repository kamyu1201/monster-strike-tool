import assert from 'node:assert/strict';
import test from 'node:test';
import { detectTurnCardInHud } from '../src/lib/detectTurnCard.ts';
import { detectTurnBadge } from '../src/lib/detectTurnBadge.ts';

const width = 709;
const height = 278;
const red = [205, 30, 38];
const white = [240, 240, 240];
const gold = [251, 204, 58];
const cyan = [43, 210, 200];
const left = (slot) => 38 + slot * 133;

function sample(centers, { go, goldOk, spikedOk = [], glare, mark = 'number' } = {}) {
  const data = new Uint8ClampedArray(width * height * 4);
  const pixel = (x, y, color) => data.set([...color, 255], (y * width + x) * 4);
  for (let y = 142; y < 218; y++) {
    for (let x = 0; x < 554; x++) pixel(x, y, gold);
  }
  for (const [slot, y] of centers.entries()) {
    if (y === null) continue;
    const x = left(slot);
    for (let dy = -25; dy <= 25; dy++) {
      for (let dx = -25; dx <= 25; dx++) {
        const radius = Math.hypot(dx, dy);
        if (spikedOk.includes(slot)) {
          const ring = radius >= 21 && radius <= 23;
          const tip = Math.abs(dx) >= 16 && Math.abs(dy) >= 16 &&
            Math.max(Math.abs(dx), Math.abs(dy)) <= 24;
          const o = Math.hypot((dx + 10) / 6, dy / 9);
          const k = (Math.abs(dx - 3) <= 1 && Math.abs(dy) <= 9) ||
            (dx >= 4 && Math.abs(dy) <= 9 && Math.abs(dx - 5 - 0.8 * Math.abs(dy)) <= 2);
          if (ring || tip || (o >= 0.77 && o <= 1.28) || k) pixel(x + dx, y + dy, gold);
          else if (radius < 21) pixel(x + dx, y + dy, red);
          continue;
        }
        if (radius > 23) continue;
        const fill = radius >= 20 ? (goldOk === slot ? gold : white) : red;
        const glyph = Math.abs(dy) < 8 && (mark === 'OK'
          ? (dx > -14 && dx < -4) || (dx > 1 && dx < 12)
          : Math.abs(dx) < 3);
        pixel(x + dx, y + dy, glyph ? (goldOk === slot ? gold : white) : fill);
      }
    }
  }
  if (go !== undefined) {
    const x = left(go);
    for (let y = 152; y < 194; y++) {
      for (let dx = -24; dx < 30; dx++) {
        const glyph = y > 158 && y < 187 &&
          ((dx > -17 && dx < -5) || (dx > 2 && dx < 14));
        pixel(x + dx, y, glyph ? red : cyan);
      }
    }
  }
  if (glare !== undefined) {
    const x = left(glare);
    for (let y = 152; y < 194; y++) {
      for (let dx = -24; dx < 30; dx++) pixel(x + dx, y, white);
    }
  }
  return { width, height, data };
}

for (let slot = 0; slot < 4; slot++) {
  test(`detects the raised cooldown badge in slot ${slot + 1}`, () => {
    const centers = Array(4).fill(183);
    centers[slot] = 172;
    assert.equal(detectTurnBadge(sample(centers)), slot);
    assert.equal(detectTurnBadge(sample(centers, { mark: 'OK' })), slot);
  });

  test(`detects a GO badge replacing the circle in slot ${slot + 1}`, () => {
    const centers = Array(4).fill(183);
    centers[slot] = null;
    assert.equal(detectTurnBadge(sample(centers, { go: slot })), slot);
    assert.equal(detectTurnBadge(sample(centers)), null);
    assert.equal(detectTurnBadge(sample(centers, { glare: slot })), null);
  });
}

test('does not pick from aligned or doubly raised red badges', () => {
  assert.equal(detectTurnBadge(sample([183, 183, 183, 183])), null);
  assert.equal(detectTurnBadge(sample([172, 183, 183, 172])), null);
});

test('does not treat another OK rim style as GO', () => {
  assert.equal(detectTurnBadge(sample([183, 183, 183, 183], { goldOk: 1, mark: 'OK' })), null);
});

test('the HUD detector uses the raised badge when the frame is inconclusive', () => {
  assert.equal(detectTurnCardInHud(sample([183, 183, 183, 172])), 3);
});

test('counts a resting spiked gold OK when the other resting circles are slightly lower', () => {
  assert.equal(detectTurnBadge(sample([191, 183, 190, 171], { spikedOk: [1] })), 3);
});

test('can select the spiked gold OK itself in each slot', () => {
  for (let slot = 0; slot < 4; slot++) {
    const centers = Array(4).fill(183);
    centers[slot] = 170;
    assert.equal(detectTurnBadge(sample(centers, { spikedOk: [slot] })), slot);
  }
});

test('does not call a slightly higher gold OK a turn or force a GO result', () => {
  assert.equal(detectTurnBadge(sample([190, 183, 190, 191], { spikedOk: [1] })), null);
  assert.equal(detectTurnBadge(sample([183, 183, 183, null], { spikedOk: [1] })), null);
  assert.equal(detectTurnBadge(sample([183, 183, 183, null], { spikedOk: [1], go: 3 })), 3);
});
