import assert from 'node:assert/strict';
import test from 'node:test';
import { computeReflectionPath } from '../src/lib/reflectionGeometry.ts';
import { computeVisionPaths } from '../src/lib/visionGeometry.ts';
import { enemyPlacementsToCircles, enemyResizeHandle, findEnemyAtPoint } from '../src/lib/enemyGeometry.ts';

const stage = { x: 0, y: 0, width: 100, height: 100 };
const enemy = { x: 55, y: 50, radius: 10 };
const shot = (origin, enemies, blocks = []) => computeReflectionPath(origin, 0, stage, 2, 1000, blocks, enemies);
const near = (a, b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6, JSON.stringify(a));

test('reflects head on and again after bouncing off the wall', () => {
  const path = shot({ x: 10, y: 50 }, [enemy]);
  near(path[0].end, { x: 45, y: 50 });
  near(path[1].end, { x: 0, y: 50 });
  near(path[2].end, { x: 45, y: 50 });
});

test('reflects at an off-center angle using the circle normal', () => {
  const path = shot({ x: 10, y: 56 }, [enemy]);
  near(path[0].end, { x: 47, y: 56 });
  near(path[1].end, { x: 47 - 44 * 0.28 / 0.96, y: 100 });
});

test('an exact graze or a launch inside the circle is not a zero-length reflection', () => {
  near(shot({ x: 10, y: 40 }, [enemy])[0].end, { x: 100, y: 40 });
  const path = shot({ x: 55, y: 50 }, [enemy]);
  near(path[0].end, { x: 100, y: 50 });
  near(path[1].end, { x: 65, y: 50 });
});

test('a nearer block wins and the route still obeys its length budget', () => {
  const block = { x: 35, y: 40, width: 5, height: 20 };
  near(shot({ x: 10, y: 50 }, [enemy], [block])[0].end, { x: 35, y: 50 });
  const path = computeReflectionPath({ x: 10, y: 50 }, 0, stage, 3, 20, [], [enemy]);
  assert.equal(path.length, 1);
  near(path[0].end, { x: 30, y: 50 });
});

test('Vision clones also reflect on enemies', () => {
  const result = computeVisionPaths(
    [{ start: { x: 10, y: 20 }, end: { x: 80, y: 20 } }],
    [{ x: 30, y: 20, radius: 4 }, { x: 15, y: 50, radius: 4 }], stage, [], [enemy]
  );
  near(result.paths[0][0].end, { x: 45, y: 50 });
  near(result.paths[0][1].end, { x: 0, y: 50 });
});

test('placement resizing keeps center fixed and changes the hit point', () => {
  const [small] = enemyPlacementsToCircles([{ x: .55, y: .5, radiusRatio: .10 }], stage);
  const [large] = enemyPlacementsToCircles([{ x: .55, y: .5, radiusRatio: .20 }], stage);
  near(small, large);
  near(shot({ x: 10, y: 50 }, [large])[0].end, { x: 35, y: 50 });
  near(enemyResizeHandle(large), { x: 55 + 20 * Math.SQRT1_2, y: 50 + 20 * Math.SQRT1_2 });
  assert.equal(findEnemyAtPoint({ x: 55, y: 65 }, [small]), -1);
  assert.equal(findEnemyAtPoint({ x: 55, y: 65 }, [large]), 0);
});
