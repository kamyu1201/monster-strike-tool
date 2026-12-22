import assert from 'node:assert/strict';
import test from 'node:test';
import { computeDisplayGuides } from '../src/lib/displayGuides.ts';
import { computeReflectionPath } from '../src/lib/reflectionGeometry.ts';

const stage = { x: 100, y: 100, width: 200, height: 200 };
const origin = { x: 200, y: 200 };
const lineX = (line) => [line.start.x, line.end.x];
const almost = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8);

test('horizontal yellow guides and the red centerline extend past both walls', () => {
  const { yellow, red } = computeDisplayGuides(stage, origin, 0, 1);
  assert.equal(yellow.length, 2);
  assert.deepEqual(yellow.map(lineX), [[80, 320], [80, 320]]);
  assert.deepEqual(yellow.map((leg) => leg.start.y), [100, 300]);
  assert.deepEqual(red, { start: { x: 80, y: 200 }, end: { x: 320, y: 200 } });
});

test('vertical guides extend past top and bottom by the same screen distance under scaling', () => {
  const { yellow, red } = computeDisplayGuides(stage, origin, 90, 0.5);
  assert.equal(yellow.length, 2);
  for (const leg of [...yellow, red]) {
    almost(leg.start.y, 340);
    almost(leg.end.y, 60);
    almost(leg.start.x, leg.end.x);
  }
});

test('diagonal guides stay collinear and tangent corner lines extend in both directions', () => {
  const { yellow, red } = computeDisplayGuides(stage, origin, 45, 1);
  assert.equal(yellow.length, 3);
  for (const leg of [...yellow, red]) {
    almost(leg.start.x + leg.start.y, leg.end.x + leg.end.y);
    assert.ok(leg.start.x <= 80 + 1e-8 || leg.start.y >= 320 - 1e-8);
    assert.ok(leg.end.x >= 320 - 1e-8 || leg.end.y <= 80 + 1e-8);
  }
  almost(red.start.x + red.start.y, origin.x + origin.y);
});

test('the reflection ends its first leg at the obstacle while the red line passes through', () => {
  const wall = { x: 240, y: 180, width: 20, height: 40 };
  const trajectory = computeReflectionPath(origin, 0, stage, 1, 500, [wall]);
  assert.equal(trajectory[0].end.x, 240);
  const { red } = computeDisplayGuides(stage, origin, 0, 1);
  assert.ok(red.start.x < stage.x);
  assert.ok(red.end.x > stage.x + stage.width);
  assert.equal(red.start.y, red.end.y);
});
