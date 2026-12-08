import type { Circle, EnemyPlacement, Point, Rect } from '../types';

export const DEFAULT_ENEMY_RADIUS_RATIO = 0.075;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function clampEnemyRadiusRatio(ratio: number) {
  return clamp(ratio, 0.015, 0.5);
}

export function enemyPlacementsToCircles(placements: EnemyPlacement[], bounds: Rect): Circle[] {
  return placements.map(({ x, y, radiusRatio }) => ({
    x: bounds.x + x * bounds.width,
    y: bounds.y + y * bounds.height,
    radius: bounds.width * clampEnemyRadiusRatio(radiusRatio),
  }));
}

export function findEnemyAtPoint(point: Point, enemies: Circle[]): number {
  return enemies.findLastIndex(({ x, y, radius }) => Math.hypot(point.x - x, point.y - y) <= radius);
}

export function enemyResizeHandle({ x, y, radius }: Circle): Point {
  return { x: x + radius * Math.SQRT1_2, y: y + radius * Math.SQRT1_2 };
}
