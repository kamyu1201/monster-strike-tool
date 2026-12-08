import type { Circle, Point, Rect, ReflectionSegment, VisionBase } from '../types';
import { VISION_DIAMETER_RATIO, VISION_REFLECTION_COUNT } from '../constants.ts';
import { computeReflectionPath } from './reflectionGeometry.ts';

export function visionRatiosToBases(ratios: Point[], bounds: Rect): VisionBase[] {
  const radius = bounds.width * VISION_DIAMETER_RATIO / 2 + 1; // +2 screenshot pixels in diameter
  // Keep the center just inside the bounds so a clone can bounce at the edge.
  const clampRatio = (v: number) => Math.min(0.99999, Math.max(0.00001, v));
  return ratios.map(({ x, y }) => ({
    x: bounds.x + clampRatio(x) * bounds.width,
    y: bounds.y + clampRatio(y) * bounds.height,
    radius,
  }));
}

export function findVisionAtPoint(point: Point, bases: VisionBase[]): number {
  return bases.findIndex((base) => Math.hypot(point.x - base.x, point.y - base.y) <= base.radius);
}

function entryOnSegment(segment: ReflectionSegment, base: VisionBase): number | null {
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const x = segment.start.x - base.x;
  const y = segment.start.y - base.y;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return null;
  const c = x * x + y * y - base.radius * base.radius;
  if (c <= 0) return 0;
  const b = x * dx + y * dy;
  const discriminant = b * b - a * c;
  if (b >= 0 || discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / a;
  return t <= 1 ? t : null;
}

export function computeVisionPaths(
  segments: ReflectionSegment[],
  bases: VisionBase[],
  bounds: Rect,
  blocks: Rect[],
  enemies: Circle[] = [],
): { source: number | null; paths: ReflectionSegment[][] } {
  if (bases.length < 2) return { source: null, paths: [] };

  for (const segment of segments) {
    let source = -1;
    let first = Infinity;
    for (const [index, base] of bases.entries()) {
      const t = entryOnSegment(segment, base);
      if (t !== null && t < first) {
        source = index;
        first = t;
      }
    }
    if (source < 0) continue;

    // Use this leg's direction (not the launch angle), including after wall or block bounces.
    const angle = Math.atan2(segment.start.y - segment.end.y, segment.end.x - segment.start.x) * 180 / Math.PI;
    return {
      source,
      paths: bases.flatMap(({ x, y }, index) => index === source ? [] : [
        computeReflectionPath({ x, y }, angle, bounds, VISION_REFLECTION_COUNT, Infinity, blocks, enemies),
      ]),
    };
  }
  return { source: null, paths: [] };
}
