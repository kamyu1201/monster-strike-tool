import { useRef, useEffect, useCallback } from 'react';
import type { Circle, PlacementTool, Point, Rect, ReflectionSegment, VisionBase } from '../types';
import { findBlockAtPoint } from '../lib/blockUtils';
import { enemyResizeHandle, findEnemyAtPoint } from '../lib/enemyGeometry';
import { findVisionAtPoint } from '../lib/visionGeometry';

interface Props {
  image: HTMLImageElement | null;
  stageBounds: Rect | null;
  characterPos: Point | null;
  segments: ReflectionSegment[];
  reverseSegments: ReflectionSegment[];
  blockRects: Rect[];
  visionBases: VisionBase[];
  enemyCircles: Circle[];
  selectedEnemy: number | null;
  onEnemyResize: (index: number, radius: number) => void;
  visionSource: number | null;
  visionPaths: ReflectionSegment[][];
  editMode: PlacementTool | null;
  onCanvasTap: (imagePoint: Point) => void;
  onPlacementDrag: (tool: PlacementTool, index: number, imagePoint: Point) => void;
  onCharacterDrag: (imagePoint: Point) => void;
}

function drawStyledLine(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  scale: number,
  color: string,
  glowColor: string,
) {
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x1 * scale, y1 * scale);
  ctx.lineTo(x2 * scale, y2 * scale);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1 * scale, y1 * scale);
  ctx.lineTo(x2 * scale, y2 * scale);
  ctx.stroke();
}

function drawGuideLines(
  ctx: CanvasRenderingContext2D,
  segments: ReflectionSegment[],
  stageBounds: Rect,
  characterPos: Point | null,
  scale: number,
) {
  if (segments.length === 0) return;

  const seg = segments[0];
  const dx = seg.end.x - seg.start.x;
  const dy = seg.end.y - seg.start.y;
  if (Math.abs(dx) < 0.001) return;

  const slope = dy / dx;
  const top = stageBounds.y;
  const bottom = stageBounds.y + stageBounds.height;
  const left = stageBounds.x;
  const right = stageBounds.x + stageBounds.width;

  ctx.setLineDash([10, 6]);

  // Parallel guide lines through all four corners
  const corners: Point[] = [
    { x: left, y: top },
    { x: left, y: bottom },
    { x: right, y: top },
    { x: right, y: bottom },
  ];

  for (const corner of corners) {
    const xAtTop = corner.x + (top - corner.y) / slope;
    const xAtBottom = corner.x + (bottom - corner.y) / slope;
    drawStyledLine(ctx, xAtTop, top, xAtBottom, bottom, scale,
      'rgba(255, 200, 0, 0.7)', 'rgba(255, 200, 0, 0.25)');
  }

  // Reverse guide line: from character, opposite direction to first wall hit
  if (characterPos) {
    const revDx = -dx;
    const revDy = -dy;
    const len = Math.sqrt(revDx * revDx + revDy * revDy);
    if (len > 0.001) {
      const ndx = revDx / len;
      const ndy = revDy / len;

      // Find intersection with stage boundary in reverse direction
      let minT = Infinity;
      const walls = [
        { value: left, axis: 'x' as const },
        { value: right, axis: 'x' as const },
        { value: top, axis: 'y' as const },
        { value: bottom, axis: 'y' as const },
      ];
      for (const w of walls) {
        const t = w.axis === 'x'
          ? (Math.abs(ndx) > 1e-10 ? (w.value - characterPos.x) / ndx : Infinity)
          : (Math.abs(ndy) > 1e-10 ? (w.value - characterPos.y) / ndy : Infinity);
        if (t > 0.1 && t < minT) minT = t;
      }

      if (isFinite(minT)) {
        const endX = characterPos.x + ndx * minT;
        const endY = characterPos.y + ndy * minT;
        drawStyledLine(ctx, characterPos.x, characterPos.y, endX, endY, scale,
          'rgba(255, 100, 100, 0.6)', 'rgba(255, 100, 100, 0.2)');
      }
    }
  }

  ctx.setLineDash([]);
}

function getImagePoint(
  e: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent,
  canvas: HTMLCanvasElement,
  scale: number,
): Point {
  const rect = canvas.getBoundingClientRect();
  let clientX: number, clientY: number;
  if ('touches' in e && e.touches.length > 0) {
    clientX = e.touches[0].clientX;
    clientY = e.touches[0].clientY;
  } else if ('changedTouches' in e && e.changedTouches.length > 0) {
    clientX = e.changedTouches[0].clientX;
    clientY = e.changedTouches[0].clientY;
  } else if ('clientX' in e) {
    clientX = e.clientX;
    clientY = e.clientY;
  } else {
    return { x: 0, y: 0 };
  }
  return {
    x: (clientX - rect.left) / scale,
    y: (clientY - rect.top) / scale,
  };
}

export function StageCanvas({
  image,
  stageBounds,
  characterPos,
  segments,
  reverseSegments,
  blockRects,
  visionBases,
  enemyCircles,
  selectedEnemy,
  onEnemyResize,
  visionSource,
  visionPaths,
  editMode,
  onCanvasTap,
  onPlacementDrag,
  onCharacterDrag,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scaleRef = useRef(1);
  const hasScrolled = useRef(false);
  const draggingRef = useRef<
    { type: PlacementTool; index: number; offset?: Point } | { type: 'character' } |
    { type: 'resizeEnemy'; index: number; origin: Point; radius: number } | null
  >(null);
  const hasDragged = useRef(false);

  // Auto-scroll to show stage area after image loads
  useEffect(() => {
    if (!image || !stageBounds || hasScrolled.current) return;
    hasScrolled.current = true;

    const canvas = canvasRef.current;
    if (!canvas) return;

    requestAnimationFrame(() => {
      const scale = canvas.clientWidth / image.naturalWidth;
      const stageTopOnScreen = stageBounds.y * scale;
      const canvasRect = canvas.getBoundingClientRect();
      const scrollTarget = window.scrollY + canvasRect.top + stageTopOnScreen - 30;
      window.scrollTo({ top: scrollTarget, behavior: 'smooth' });
    });
  }, [image, stageBounds]);

  useEffect(() => {
    hasScrolled.current = false;
  }, [image]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;

    const dpr = window.devicePixelRatio || 1;
    const displayWidth = canvas.clientWidth;
    const scale = displayWidth / image.naturalWidth;
    const displayHeight = image.naturalHeight * scale;

    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    canvas.style.height = `${displayHeight}px`;

    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    scaleRef.current = scale;

    ctx.drawImage(image, 0, 0, displayWidth, displayHeight);

    if (stageBounds) {
      ctx.strokeStyle = 'rgba(0, 255, 128, 0.6)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(
        stageBounds.x * scale, stageBounds.y * scale,
        stageBounds.width * scale, stageBounds.height * scale,
      );
      ctx.setLineDash([]);
    }

    // Draw blocks
    for (const block of blockRects) {
      const bx = block.x * scale;
      const by = block.y * scale;
      const bw = block.width * scale;
      const bh = block.height * scale;

      ctx.fillStyle = 'rgba(120, 120, 120, 0.6)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(200, 200, 200, 0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, bw, bh);

      // Diagonals to highlight the center
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + bw, by + bh);
      ctx.moveTo(bx + bw, by);
      ctx.lineTo(bx, by + bh);
      ctx.stroke();

      // Inner square (half the side length), centered
      const innerW = bw / 2;
      const innerH = bh / 2;
      const innerX = bx + (bw - innerW) / 2;
      const innerY = by + (bh - innerH) / 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(innerX, innerY, innerW, innerH);
    }

    if (stageBounds && segments.length > 0) {
      drawGuideLines(ctx, segments, stageBounds, characterPos, scale);
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([6, 5]);
    for (const path of visionPaths) {
      if (!path.length) continue;
      ctx.beginPath();
      ctx.moveTo(path[0].start.x * scale, path[0].start.y * scale);
      for (const leg of path) ctx.lineTo(leg.end.x * scale, leg.end.y * scale);
      ctx.strokeStyle = '#4a044e';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#f0abfc';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();

    for (const [index, vision] of visionBases.entries()) {
      const x = vision.x * scale;
      const y = vision.y * scale;
      const radius = vision.radius * scale;
      const color = index === visionSource ? '#fef08a' : '#f0abfc';
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = '#4a044e';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      const arm = radius * 0.75;
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(x - arm, y);
      ctx.lineTo(x + arm, y);
      ctx.moveTo(x, y - arm);
      ctx.lineTo(x, y + arm);
      ctx.strokeStyle = '#4a044e';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    if (reverseSegments.length > 0) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.strokeStyle = 'rgba(255, 220, 0, 0.3)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(reverseSegments[0].start.x * scale, reverseSegments[0].start.y * scale);
      for (const seg of reverseSegments) {
        ctx.lineTo(seg.end.x * scale, seg.end.y * scale);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 220, 0, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(reverseSegments[0].start.x * scale, reverseSegments[0].start.y * scale);
      for (const seg of reverseSegments) {
        ctx.lineTo(seg.end.x * scale, seg.end.y * scale);
      }
      ctx.stroke();

      for (let i = 0; i < reverseSegments.length - 1; i++) {
        const pt = reverseSegments[i].end;
        ctx.beginPath();
        ctx.arc(pt.x * scale, pt.y * scale, 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 180, 0, 0.9)';
        ctx.fill();
      }
    }

    if (segments.length > 0) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.strokeStyle = 'rgba(0, 255, 255, 0.3)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(segments[0].start.x * scale, segments[0].start.y * scale);
      for (const seg of segments) {
        ctx.lineTo(seg.end.x * scale, seg.end.y * scale);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(0, 255, 255, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(segments[0].start.x * scale, segments[0].start.y * scale);
      for (const seg of segments) {
        ctx.lineTo(seg.end.x * scale, seg.end.y * scale);
      }
      ctx.stroke();
    }

    for (const [index, enemy] of enemyCircles.entries()) {
      const selected = editMode === 'enemy' && index === selectedEnemy;
      ctx.beginPath();
      ctx.arc(enemy.x * scale, enemy.y * scale, enemy.radius * scale, 0, Math.PI * 2);
      ctx.strokeStyle = '#4c0519';
      ctx.lineWidth = selected ? 5 : 4;
      ctx.stroke();
      ctx.strokeStyle = selected ? '#fda4af' : '#fb7185';
      ctx.lineWidth = selected ? 2.5 : 2;
      ctx.stroke();
    }

    if (editMode === 'enemy' && selectedEnemy !== null && enemyCircles[selectedEnemy]) {
      const { x, y } = enemyResizeHandle(enemyCircles[selectedEnemy]);
      ctx.beginPath();
      ctx.arc(x * scale, y * scale, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#9f1239';
      ctx.fill();
      ctx.strokeStyle = '#fff1f2';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Keep the unfilled marker legible over both the screenshot and the routes.
    if (characterPos) {
      const x = characterPos.x * scale;
      const y = characterPos.y * scale;
      const radius = 8;
      const outlineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffeeab';
      ctx.lineWidth = outlineWidth;
      ctx.stroke();
      ctx.strokeStyle = '#422206';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Each axis spans twice the visible outside diameter of the ring.
      const halfCrossLength = radius * 2 + outlineWidth;
      ctx.beginPath();
      ctx.moveTo(x - halfCrossLength, y);
      ctx.lineTo(x + halfCrossLength, y);
      ctx.moveTo(x, y - halfCrossLength);
      ctx.lineTo(x, y + halfCrossLength);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }, [image, stageBounds, characterPos, segments, reverseSegments, blockRects, visionBases, visionSource, visionPaths, enemyCircles, editMode, selectedEnemy]);

  useEffect(() => {
    draw();
  }, [draw]);

  // Touch/mouse drag handling for blocks and character
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const CHAR_HIT_RADIUS = 30; // pixels in image coords

    const isNearCharacter = (point: Point): boolean => {
      if (!characterPos) return false;
      const dx = point.x - characterPos.x;
      const dy = point.y - characterPos.y;
      return Math.sqrt(dx * dx + dy * dy) < CHAR_HIT_RADIUS;
    };

    const handleStart = (e: TouchEvent | MouseEvent) => {
      if (!image) return;
      hasDragged.current = false;
      const scale = scaleRef.current;
      const point = getImagePoint(e, canvas, scale);

      if (editMode === 'enemy' && selectedEnemy !== null && enemyCircles[selectedEnemy]) {
        const enemy = enemyCircles[selectedEnemy];
        const handle = enemyResizeHandle(enemy);
        const insideOtherThanHandle = Math.hypot(point.x - enemy.x, point.y - enemy.y) * scale < 4;
        if (!insideOtherThanHandle && Math.hypot(point.x - handle.x, point.y - handle.y) * scale <= 17) {
          e.preventDefault();
          hasDragged.current = true;
          draggingRef.current = { type: 'resizeEnemy', index: selectedEnemy, origin: point, radius: enemy.radius };
          return;
        }
      }

      if (editMode) {
        const hitIndex = editMode === 'enemy' ? findEnemyAtPoint(point, enemyCircles) : editMode === 'block'
          ? findBlockAtPoint(point, blockRects) : findVisionAtPoint(point, visionBases);
        if (hitIndex >= 0) {
          e.preventDefault();
          const enemy = editMode === 'enemy' ? enemyCircles[hitIndex] : undefined;
          const offset = enemy ? { x: enemy.x - point.x, y: enemy.y - point.y } : undefined;
          draggingRef.current = { type: editMode, index: hitIndex, offset };
          hasDragged.current = false;
        }
      } else if (isNearCharacter(point)) {
        e.preventDefault();
        draggingRef.current = { type: 'character' };
        hasDragged.current = false;
      }
    };

    const handleMove = (e: TouchEvent | MouseEvent) => {
      if (!draggingRef.current || !image) return;
      e.preventDefault();
      const scale = scaleRef.current;
      const point = getImagePoint(e, canvas, scale);
      hasDragged.current = true;

      const drag = draggingRef.current;
      if (drag.type === 'resizeEnemy') {
        const delta = (point.x - drag.origin.x + point.y - drag.origin.y) * Math.SQRT1_2;
        onEnemyResize(drag.index, drag.radius + delta);
      } else if (drag.type !== 'character') {
        const target = drag.offset ? { x: point.x + drag.offset.x, y: point.y + drag.offset.y } : point;
        onPlacementDrag(drag.type, drag.index, target);
      } else {
        onCharacterDrag(point);
      }
    };

    const handleEnd = () => {
      draggingRef.current = null;
    };

    canvas.addEventListener('touchstart', handleStart, { passive: false });
    canvas.addEventListener('touchmove', handleMove, { passive: false });
    canvas.addEventListener('touchend', handleEnd);
    canvas.addEventListener('touchcancel', handleEnd);
    canvas.addEventListener('mousedown', handleStart);
    canvas.addEventListener('mousemove', handleMove);
    canvas.addEventListener('mouseup', handleEnd);
    canvas.addEventListener('mouseleave', handleEnd);

    return () => {
      canvas.removeEventListener('touchstart', handleStart);
      canvas.removeEventListener('touchmove', handleMove);
      canvas.removeEventListener('touchend', handleEnd);
      canvas.removeEventListener('touchcancel', handleEnd);
      canvas.removeEventListener('mousedown', handleStart);
      canvas.removeEventListener('mousemove', handleMove);
      canvas.removeEventListener('mouseup', handleEnd);
      canvas.removeEventListener('mouseleave', handleEnd);
    };
  }, [editMode, blockRects, visionBases, enemyCircles, selectedEnemy, characterPos, image, onPlacementDrag, onCharacterDrag, onEnemyResize]);

  const handleTap = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    // Skip if we just finished a drag
    if (hasDragged.current) {
      hasDragged.current = false;
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || !image) return;

    e.preventDefault();
    const scale = scaleRef.current;
    const point = getImagePoint(e, canvas, scale);
    onCanvasTap(point);
  };

  return (
    <canvas
      ref={canvasRef}
      className="w-full block"
      onClick={handleTap}
      onTouchEnd={handleTap}
    />
  );
}
