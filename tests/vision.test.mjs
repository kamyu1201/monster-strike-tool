import assert from 'node:assert/strict';
import test from 'node:test';
import { computeVisionPaths, findVisionAtPoint, visionRatiosToBases } from '../src/lib/visionGeometry.ts';
import { computeReflectionPath } from '../src/lib/reflectionGeometry.ts';

const bounds = { x: 0, y: 0, width: 100, height: 100 };
const point = (x, y) => ({ x, y });
const base = (x, y, radius = 5) => ({ x, y, radius });
const leg = (x, y, u, v) => ({ start: point(x, y), end: point(u, v) });

test('earliest circle entry wins regardless of placement order and fires only once', () => {
  const bases = [base(80, 50), base(55, 70), base(25, 50)];
  const result = computeVisionPaths([leg(10, 50, 100, 50), leg(100, 50, 0, 50)], bases, bounds, []);
  assert.equal(result.source, 2);
  assert.equal(result.paths.length, 2);
  assert.deepEqual(result.paths[0][0].start, point(80, 50));
  assert.deepEqual(result.paths[1][0].start, point(55, 70));
  assert.ok(result.paths.every((path) => path.length === 6), 'five reflections give six legs');
});

test('the first hit after a bounce uses the incoming segment direction; clones bounce off blocks', () => {
  const block = { x: 40, y: 60, width: 10, height: 20 };
  const result = computeVisionPaths([leg(80, 30, 100, 30), leg(100, 30, 0, 30)],
    [base(70, 30), base(75, 70)], bounds, [block]);
  assert.equal(result.source, 0);
  assert.ok(Math.abs(result.paths[0][0].end.y - 70) < 1e-6);
  assert.equal(result.paths[0][0].end.x, 50);
  assert.equal(result.paths[0][1].end.x, 100);
});

test('a near miss, a circle beyond the segment, and a lone base never spawn a clone', () => {
  const main = [leg(10, 10, 50, 10)];
  const other = base(50, 60);
  for (const bases of [[base(35, 16), other], [base(56, 10), other], [base(35, 10)]]) {
    assert.deepEqual(computeVisionPaths(main, bases, bounds, []), { source: null, paths: [] });
  }
});

test('the main path passes through the bases and starting inside one triggers immediately', () => {
  const main = computeReflectionPath(point(30, 20), 0, bounds, 0, 100);
  const result = computeVisionPaths(main, [base(30, 20), base(70, 20)], bounds, []);
  assert.equal(result.source, 0);
  assert.deepEqual(main, [leg(30, 20, 100, 20)]);
});

test('base placement scales with stage width and circle hit testing excludes its bounding-box corners', () => {
  const bases = visionRatiosToBases([point(0.5, 0.25)], { x: 10, y: 30, width: 200, height: 400 });
  assert.deepEqual(bases, [base(110, 130, 13)]);
  assert.equal(findVisionAtPoint(point(123, 130), bases), 0);
  assert.equal(findVisionAtPoint(point(124, 130), bases), -1);
  assert.equal(findVisionAtPoint(point(121, 141), bases), -1);
});
