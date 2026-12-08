import { useMemo } from 'react';
import type { Circle, Point, Rect, ReflectionSegment } from '../types';
import { computeReflectionPath } from '../lib/reflectionGeometry';

export function useReflectionLine(
  origin: Point | null,
  angle: number,
  stageBounds: Rect | null,
  reflectionCount: number,
  lineLength: number,
  blocks: Rect[] = [],
  enemies: Circle[] = [],
): ReflectionSegment[] {
  return useMemo(() => {
    if (!origin || !stageBounds) return [];
    return computeReflectionPath(origin, angle, stageBounds, reflectionCount, lineLength, blocks, enemies);
  }, [origin, angle, stageBounds, reflectionCount, lineLength, blocks, enemies]);
}
