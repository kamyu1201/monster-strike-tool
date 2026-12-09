import type { Rect, BlockRatio, Point } from '../types';
import { BLOCK_SIZE_RATIO } from '../constants.ts';

/** Convert block ratios (relative to stage) to pixel Rects */
export function blockRatiosToRects(
  blockRatios: BlockRatio[],
  stageBounds: Rect,
): Rect[] {
  const blockSize = stageBounds.width * BLOCK_SIZE_RATIO;

  return blockRatios.map((b) => ({
    x: stageBounds.x + b.x * stageBounds.width - blockSize / 2,
    y: stageBounds.y + b.y * stageBounds.height - blockSize / 2,
    width: blockSize,
    height: blockSize,
  }));
}

/** Convert a tap point (image coords) to a block ratio relative to stage */
export function pointToBlockRatio(
  point: { x: number; y: number },
  stageBounds: Rect,
): BlockRatio {
  return {
    x: (point.x - stageBounds.x) / stageBounds.width,
    y: (point.y - stageBounds.y) / stageBounds.height,
  };
}

/** Check if a point is near a block (for deletion) */
export function findBlockAtPoint(
  point: { x: number; y: number },
  blockRects: Rect[],
): number {
  for (let i = 0; i < blockRects.length; i++) {
    const b = blockRects[i];
    if (
      point.x >= b.x &&
      point.x <= b.x + b.width &&
      point.y >= b.y &&
      point.y <= b.y + b.height
    ) {
      return i;
    }
  }
  return -1;
}

export function rememberPlacement(history: number[], index: number): number[] {
  return history.at(-1) === index ? history : [...history.filter((i) => i !== index), index];
}

export function forgetPlacement(history: number[], index: number): number[] {
  return history.filter((i) => i !== index).map((i) => i > index ? i - 1 : i);
}

/** Move a tracked placement by source-image pixels without changing its order or size. */
export function nudgePlacement<T extends Point>(
  placements: T[], index: number, bounds: Rect, dx: number, dy: number,
): T[] {
  const target = placements[index];
  if (!target || bounds.width <= 0 || bounds.height <= 0) return placements;
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const x = dx === 0 ? target.x : clamp(target.x + dx / bounds.width);
  const y = dy === 0 ? target.y : clamp(target.y + dy / bounds.height);
  if (x === target.x && y === target.y) return placements;
  const next = [...placements];
  next[index] = { ...target, x, y };
  return next;
}
