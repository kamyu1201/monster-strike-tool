import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetPlacement, nudgePlacement, rememberPlacement } from '../src/lib/blockUtils.ts';

const bounds = { x: 10, y: 20, width: 200, height: 400 };

test('most recent drag takes priority over placement order', () => {
  let history = rememberPlacement(rememberPlacement([], 0), 1);
  history = rememberPlacement(history, 0);
  assert.deepEqual(history, [1, 0]);
  assert.equal(rememberPlacement(history, 0), history);
  const enemies = [{ x: 0.50, y: 0.50, radiusRatio: 0.2 }, { x: 0.25, y: 0.25, radiusRatio: 0.1 }];
  const result = nudgePlacement(enemies, history.at(-1), bounds, -1, 1);
  assert.deepEqual(result[0], { x: 0.495, y: 0.5025, radiusRatio: 0.2 });
  assert.equal(result[1], enemies[1]);
});

test('deleting remaps surviving indices and falls back to the previous target', () => {
  assert.deepEqual(forgetPlacement([2, 0, 1], 1), [1, 0]);
  assert.deepEqual(forgetPlacement([1, 2], 0), [0, 1]);
  assert.deepEqual(forgetPlacement([0], 0), []);
});

test('does nothing without a tracked placement and stops at the bounds', () => {
  const empty = [];
  assert.equal(nudgePlacement(empty, 0, bounds, 0, 1), empty);
  const edge = [{ x: 1, y: 0 }];
  assert.equal(nudgePlacement(edge, 0, bounds, 1, -1), edge);
  assert.deepEqual(nudgePlacement([{ x: 0.999, y: 0.001 }], 0, bounds, 1, -1), edge);
});
