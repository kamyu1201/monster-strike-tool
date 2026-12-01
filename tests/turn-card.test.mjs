import assert from 'node:assert/strict';
import test from 'node:test';
import { detectTurnCardInHud } from '../src/lib/detectTurnCard.ts';

function hud({ raised = [], crests = [], ornaments = [], unevenOrnaments = [], compactOrnaments = [], softEdges = [], wideOrnaments = [], glare = false, edge = 40 } = {}) {
  const width = 709;
  const height = 80;
  const data = new Uint8ClampedArray(width * height * 4);
  const paint = (left, right, top, bottom, color) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) data.set(color, (y * width + x) * 4);
    }
  };
  paint(0, 560, edge - 15, edge + 10, [246, 194, 24, 255]);
  if (glare) paint(555, 556, edge - 15, edge + 10, [255, 255, 255, 255]);
  for (let slot = 0; slot < 4; slot++) {
    const left = 12 + slot * 134;
    const top = edge - (raised.includes(slot) ? 6 : 0);
    paint(left, left + 134, top, edge + 10, [25, 20, 17, 255]);
    if (softEdges.includes(slot)) {
      paint(left + 18, left + 40, top, edge + 10, [246, 194, 24, 255]);
    }
    if (wideOrnaments.includes(slot)) {
      paint(left + 18, left + 56, top, edge + 10, [246, 194, 24, 255]);
    }
    if (compactOrnaments.includes(slot)) {
      paint(left + 18, left + 46, top, edge + 10, [246, 194, 24, 255]);
    }
    if (unevenOrnaments.includes(slot)) {
      paint(left + 18, left + 46, top, top + 1, [246, 194, 24, 255]);
      paint(left + 18, left + 54, top + 1, edge + 10, [246, 194, 24, 255]);
    }
    if (ornaments.includes(slot)) {
      paint(left + 18, left + 50, top, edge + 10, [246, 194, 24, 255]);
    }
    if (crests.includes(slot)) {
      paint(left + 56, left + 78, top - 5, top, [90, 65, 36, 255]);
    }
  }
  return { width, height, data };
}

test('detects any raised slot, with or without a crest, when HUD height shifts', () => {
  for (const edge of [28, 40, 55]) {
    for (let slot = 0; slot < 4; slot++) {
      assert.equal(detectTurnCardInHud(hud({ raised: [slot], edge })), slot);
      assert.equal(detectTurnCardInHud(hud({ raised: [slot], crests: [0, 1, 2, 3], edge })), slot);
    }
  }
});

test('does not mistake an idle crest or two raised slots for a unique turn', () => {
  assert.equal(detectTurnCardInHud(hud({ crests: [2] })), null);
  assert.equal(detectTurnCardInHud(hud({ raised: [0, 3] })), null);
});

test('does not select a slot when there is no HUD', () => {
  assert.equal(detectTurnCardInHud({ width: 709, height: 80, data: new Uint8ClampedArray(709 * 80 * 4) }), null);
});

test('finds a raised portrait beside one gold ornament crossing the top edge', () => {
  for (let slot = 0; slot < 4; slot++) {
    assert.equal(detectTurnCardInHud(hud({ raised: [slot], ornaments: [(slot + 3) % 4] })), slot);
  }
});

test('does not guess from ornaments or two obstructed normal edges', () => {
  assert.equal(detectTurnCardInHud(hud({ ornaments: [3] })), null);
  assert.equal(detectTurnCardInHud(hud({ raised: [0], ornaments: [2, 3] })), null);
  assert.equal(detectTurnCardInHud(hud({ raised: [0, 1], ornaments: [3] })), null);
});

test('handles a gold ornament that is wider on one scan row', () => {
  assert.equal(detectTurnCardInHud(hud({ raised: [2], unevenOrnaments: [3] })), 2);
});

test('finds the HUD despite glare on one margin pixel without guessing a turn', () => {
  assert.equal(detectTurnCardInHud(hud({ raised: [3], glare: true })), 3);
  assert.equal(detectTurnCardInHud(hud({ glare: true })), null);
});

test('allows two gold frame edges only with a clearly raised card and a clean edge', () => {
  for (let slot = 0; slot < 4; slot++) {
    const compactOrnaments = [(slot + 1) % 4, (slot + 2) % 4];
    assert.equal(detectTurnCardInHud(hud({ raised: [slot], compactOrnaments })), slot);
  }
  assert.equal(detectTurnCardInHud(hud({ compactOrnaments: [0, 2] })), null);
  assert.equal(detectTurnCardInHud(hud({ raised: [1], compactOrnaments: [0, 2, 3] })), null);
});

test('uses aligned drops when resampling blurs gold along one strong edge', () => {
  assert.equal(detectTurnCardInHud(hud({ raised: [2], softEdges: [1], wideOrnaments: [3] })), 2);
  assert.equal(detectTurnCardInHud(hud({ softEdges: [1], wideOrnaments: [3] })), null);
  assert.equal(detectTurnCardInHud(hud({ raised: [0, 2], softEdges: [1], wideOrnaments: [3] })), null);
});
