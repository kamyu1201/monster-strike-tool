import type { Point, Rect, ReflectionSegment } from '../types';

const GUIDE_BLEED_CSS_PX = 20;
const EPSILON = 1e-10;

function clipLine(origin: Point, direction: Point, rect: Rect): ReflectionSegment | null {
  let enter = -Infinity;
  let exit = Infinity;
  for (const axis of ['x', 'y'] as const) {
    const low = rect[axis];
    const high = low + (axis === 'x' ? rect.width : rect.height);
    if (Math.abs(direction[axis]) < EPSILON) {
      if (origin[axis] < low || origin[axis] > high) return null;
      continue;
    }
    const a = (low - origin[axis]) / direction[axis];
    const b = (high - origin[axis]) / direction[axis];
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  if (exit <= enter) return null;
  const at = (t: number) => ({ x: origin.x + t * direction.x, y: origin.y + t * direction.y });
  return { start: at(enter), end: at(exit) };
}

/** Display-only lines; never pass this padded rectangle to collision logic. */
export function computeDisplayGuides(stage: Rect, origin: Point, angle: number, scale: number) {
  if (scale <= 0 || !Number.isFinite(scale) || !Number.isFinite(angle)) return { yellow: [], red: null };
  const radians = angle * Math.PI / 180;
  const direction = { x: Math.cos(radians), y: -Math.sin(radians) };
  const bleed = GUIDE_BLEED_CSS_PX / scale;
  const extended = {
    x: stage.x - bleed, y: stage.y - bleed,
    width: stage.width + bleed * 2, height: stage.height + bleed * 2,
  };
  const right = stage.x + stage.width;
  const bottom = stage.y + stage.height;
  const corners = [
    { x: stage.x, y: stage.y }, { x: stage.x, y: bottom },
    { x: right, y: stage.y }, { x: right, y: bottom },
  ];
  const offsets: number[] = [];
  const yellow: ReflectionSegment[] = [];
  for (const corner of corners) {
    const offset = (corner.x - stage.x) * direction.y - (corner.y - stage.y) * direction.x;
    if (offsets.some((seen) => Math.abs(seen - offset) * scale < 0.01)) continue;
    offsets.push(offset);
    const line = clipLine(corner, direction, extended);
    if (line) yellow.push(line);
  }
  return { yellow, red: clipLine(origin, direction, extended) };
}
