import { useState, useMemo, useCallback, useRef } from 'react';
import type { Point, BlockRatio, EnemyPlacement, Rect, PlacementTool } from './types';
import { detectTurnCard } from './lib/detectTurnCard';
import { PLAYER_LABELS, findPlayerLabels } from './lib/findPlayerLabels';
import { findVisionBaseRatios } from './lib/findVisionBases';
import { findBlockRatios } from './lib/findBlocks';
import { calcStageBounds, type StageRatios } from './lib/stageBounds';
import {
  blockRatiosToRects, pointToBlockRatio, findBlockAtPoint, nudgePlacement, rememberPlacement, forgetPlacement,
} from './lib/blockUtils';
import { computeVisionPaths, findVisionAtPoint, visionRatiosToBases } from './lib/visionGeometry';
import {
  clampEnemyRadiusRatio, DEFAULT_ENEMY_RADIUS_RATIO, enemyPlacementsToCircles, findEnemyAtPoint,
} from './lib/enemyGeometry';
import { useReflectionLine } from './hooks/useReflectionLine';
import { StageCanvas } from './components/StageCanvas';
import { ControlPanel } from './components/ControlPanel';
import { BoundsAdjuster } from './components/BoundsAdjuster';
import {
  STAGE_LEFT_RATIO,
  STAGE_RIGHT_RATIO,
  STAGE_TOP_RATIO,
  STAGE_BOTTOM_RATIO,
  DEFAULT_ANGLE,
  DEFAULT_REFLECTION_COUNT,
  DEFAULT_LINE_LENGTH_RATIO,
  REVERSE_SHOT_REFLECTION_COUNT,
} from './constants';

const DEFAULT_RATIOS: StageRatios = {
  left: STAGE_LEFT_RATIO,
  right: STAGE_RIGHT_RATIO,
  top: STAGE_TOP_RATIO,
  bottom: STAGE_BOTTOM_RATIO,
};

const STAGE_RATIOS_KEY = 'monstrike-stage-ratios';

function loadSavedRatios(): StageRatios {
  try {
    const saved = localStorage.getItem(STAGE_RATIOS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (
        typeof parsed.left === 'number' &&
        typeof parsed.right === 'number' &&
        typeof parsed.top === 'number' &&
        typeof parsed.bottom === 'number'
      ) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_RATIOS;
}

function App() {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [characterPos, setCharacterPos] = useState<Point | null>(null);
  const [angle, setAngle] = useState(DEFAULT_ANGLE);
  const [reflectionCount, setReflectionCount] = useState(DEFAULT_REFLECTION_COUNT);
  const [lineLengthRatio, setLineLengthRatio] = useState(DEFAULT_LINE_LENGTH_RATIO);
  const [stageRatios, setStageRatios] = useState<StageRatios>(loadSavedRatios);
  const [blockRatios, setRenderedBlockRatios] = useState<BlockRatio[]>([]);
  const [blockNotice, setBlockNotice] = useState('');
  const [visionRatios, setRenderedVisionRatios] = useState<Point[]>([]);
  const currentVisionRatios = useRef<Point[]>([]);
  const [visionNotice, setVisionNotice] = useState('');
  const [enemyPlacements, setEnemyPlacements] = useState<EnemyPlacement[]>([]);
  const [selectedEnemy, setSelectedEnemy] = useState<number | null>(null);
  const placementHistory = useRef<Record<PlacementTool, number[]>>({ block: [], vision: [], enemy: [] });
  const [editMode, setEditMode] = useState<PlacementTool | null>(null);
  const [reverseShotMode, setReverseShotMode] = useState(false);
  const [showBounds, setShowBounds] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedLabel, setSelectedLabel] = useState<number | null>(null);
  const imageLoadVersion = useRef(0);
  const [labelStatus, setLabelStatus] = useState('');
  const detectionVersion = useRef(0);
  const detectionCache = useRef<{
    image: HTMLImageElement;
    stage: Rect;
    promise: ReturnType<typeof findPlayerLabels>;
  } | null>(null);

  const setBlockRatios = useCallback((update: BlockRatio[] | ((current: BlockRatio[]) => BlockRatio[])) => {
    if (Array.isArray(update)) placementHistory.current.block = [];
    setRenderedBlockRatios(update);
    setBlockNotice('');
  }, []);

  const setVisionRatios = useCallback((update: Point[] | ((current: Point[]) => Point[])) => {
    // File decoding may finish after the user has changed the layout.
    if (Array.isArray(update)) placementHistory.current.vision = [];
    const next = typeof update === 'function' ? update(currentVisionRatios.current) : update;
    currentVisionRatios.current = next;
    setRenderedVisionRatios(next);
  }, []);

  const cancelLabelSelection = useCallback(() => {
    detectionVersion.current++;
    setLabelStatus('');
  }, []);

  const stageBounds = useMemo(() => {
    if (!image) return null;
    return calcStageBounds(image.naturalWidth, image.naturalHeight, stageRatios);
  }, [image, stageRatios]);

  const stageDiagonal = useMemo(() => {
    if (!stageBounds) return 1000;
    return Math.sqrt(stageBounds.width ** 2 + stageBounds.height ** 2);
  }, [stageBounds]);

  const lineLength = stageDiagonal * lineLengthRatio;

  const blockRects = useMemo(() => {
    if (!stageBounds) return [];
    return blockRatiosToRects(blockRatios, stageBounds);
  }, [blockRatios, stageBounds]);

  const enemyCircles = useMemo(() => stageBounds
    ? enemyPlacementsToCircles(enemyPlacements, stageBounds) : [], [enemyPlacements, stageBounds]);

  const segments = useReflectionLine(
    characterPos,
    angle,
    stageBounds,
    reflectionCount,
    lineLength,
    blockRects,
    enemyCircles,
  );

  const visionBases = useMemo(() =>
    stageBounds ? visionRatiosToBases(visionRatios, stageBounds) : [], [stageBounds, visionRatios]);
  const vision = useMemo(() => stageBounds
    ? computeVisionPaths(segments, visionBases, stageBounds, blockRects, enemyCircles)
    : { source: null, paths: [] }, [segments, visionBases, stageBounds, blockRects, enemyCircles]);

  const reverseSegments = useReflectionLine(
    reverseShotMode ? characterPos : null,
    angle + 180,
    stageBounds,
    REVERSE_SHOT_REFLECTION_COUNT,
    lineLength,
    blockRects,
    enemyCircles,
  );

  const selectLabel = useCallback(async (image: HTMLImageElement, stage: Rect, index: number) => {
    const request = ++detectionVersion.current;
    const label = PLAYER_LABELS[index];
    setLabelStatus(`${label} を検索中…`);
    let cache = detectionCache.current;
    if (!cache || cache.image !== image || cache.stage.x !== stage.x || cache.stage.y !== stage.y ||
        cache.stage.width !== stage.width || cache.stage.height !== stage.height) {
      cache = { image, stage, promise: findPlayerLabels(image, stage) };
      detectionCache.current = cache;
    }
    try {
      const positions = await cache.promise;
      if (request !== detectionVersion.current) return;
      const position = positions[index];
      if (position) {
        setCharacterPos(position);
        setSelectedLabel(index);
        setLabelStatus(`${label} を検出`);
      } else {
        setLabelStatus(`${label} が見つかりません`);
      }
    } catch {
      if (detectionCache.current === cache) detectionCache.current = null;
      if (request === detectionVersion.current) setLabelStatus('検出できませんでした');
    }
  }, []);

  const handleImageLoad = useCallback((img: HTMLImageElement) => {
    cancelLabelSelection();
    detectionCache.current = null;
    setImage(img);
    setCharacterPos(null);
    setSelectedLabel(null);
    setAngle(DEFAULT_ANGLE);
    setReflectionCount(DEFAULT_REFLECTION_COUNT);
    setLineLengthRatio(DEFAULT_LINE_LENGTH_RATIO);
    const stage = calcStageBounds(img.naturalWidth, img.naturalHeight, stageRatios);
    if (currentVisionRatios.current.length === 0) {
      const matches = findVisionBaseRatios(img, stage);
      setVisionRatios(matches);
      setVisionNotice(matches.length ? `Visionを${matches.length}個検出` : '');
    } else {
      setVisionNotice('');
    }
    setBlockNotice('');
    const index = detectTurnCard(img);
    if (index !== null) {
      setSelectedLabel(index);
      void selectLabel(img, stage, index);
    }
  }, [cancelLabelSelection, selectLabel, setVisionRatios, stageRatios]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    cancelLabelSelection();
    const load = ++imageLoadVersion.current;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        if (load === imageLoadVersion.current) handleImageLoad(img);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    // Reset so same file can be selected again
    e.target.value = '';
  };

  const handleDetectBlocks = useCallback(() => {
    if (!image || !stageBounds) return;
    const matches = findBlockRatios(image, stageBounds);
    if (!matches.length) {
      setBlockNotice('Blockが見つかりません');
      return;
    }
    setBlockRatios(matches);
    setBlockNotice(`Blockを${matches.length}個検出`);
  }, [image, setBlockRatios, stageBounds]);

  const handleDetectVision = useCallback(() => {
    if (!image || !stageBounds) return;
    const matches = findVisionBaseRatios(image, stageBounds);
    if (!matches.length) {
      setVisionNotice('Visionが見つかりません');
      return;
    }
    setVisionRatios(matches);
    setVisionNotice(`Visionを${matches.length}個検出`);
  }, [image, setVisionRatios, stageBounds]);

  const handleVisionsChange = useCallback((visions: Point[]) => {
    setVisionRatios(visions);
    setVisionNotice('');
  }, [setVisionRatios]);

  const handleCanvasTap = useCallback((point: Point) => {
    if (!stageBounds) return;
    const { x, y, width, height } = stageBounds;
    if (point.x < x || point.x > x + width || point.y < y || point.y > y + height) return;

    if (editMode === 'enemy') {
      const hit = findEnemyAtPoint(point, enemyCircles);
      if (hit >= 0) {
        setSelectedEnemy(hit);
      } else {
        const ratio = pointToBlockRatio(point, stageBounds);
        setEnemyPlacements((prev) => [...prev, { ...ratio, radiusRatio: DEFAULT_ENEMY_RADIUS_RATIO }]);
        placementHistory.current.enemy = rememberPlacement(placementHistory.current.enemy, enemyPlacements.length);
        setSelectedEnemy(enemyPlacements.length);
      }
      return;
    }

    if (editMode) {
      if (editMode === 'vision') setVisionNotice('');
      const hitIndex = editMode === 'block'
        ? findBlockAtPoint(point, blockRects)
        : findVisionAtPoint(point, visionBases);
      const setRatios = editMode === 'block' ? setBlockRatios : setVisionRatios;
      const history = placementHistory.current[editMode];
      const count = editMode === 'block' ? blockRects.length : visionBases.length;
      placementHistory.current[editMode] = hitIndex >= 0
        ? forgetPlacement(history, hitIndex) : rememberPlacement(history, count);
      const ratio = pointToBlockRatio(point, stageBounds);
      setRatios((prev: BlockRatio[]) => {
        if (hitIndex >= 0) return prev.filter((_, i) => i !== hitIndex);
        return [...prev, ratio];
      });
      return;
    }

    cancelLabelSelection();
    setSelectedLabel(null);
    setCharacterPos(point);
  }, [stageBounds, editMode, blockRects, visionBases, enemyCircles, enemyPlacements.length, cancelLabelSelection, setBlockRatios, setVisionRatios]);

  const handleCharacterDrag = useCallback((point: Point) => {
    cancelLabelSelection();
    setCharacterPos(point);
  }, [cancelLabelSelection]);

  const handlePlacementDrag = useCallback((tool: PlacementTool, index: number, point: Point) => {
    if (!stageBounds) return;
    const ratio = pointToBlockRatio(point, stageBounds);
    placementHistory.current[tool] = rememberPlacement(placementHistory.current[tool], index);
    if (tool === 'enemy') {
      setSelectedEnemy(index);
      setEnemyPlacements((prev) => prev.map((enemy, i) => i === index ? {
        ...enemy,
        x: Math.max(0, Math.min(1, ratio.x)),
        y: Math.max(0, Math.min(1, ratio.y)),
      } : enemy));
      return;
    }
    if (tool === 'vision') setVisionNotice('');
    const setRatios = tool === 'block' ? setBlockRatios : setVisionRatios;
    setRatios((prev: BlockRatio[]) => {
      if (!prev[index]) return prev;
      const next = [...prev];
      next[index] = tool === 'vision'
        ? { x: Math.max(0, Math.min(1, ratio.x)), y: Math.max(0, Math.min(1, ratio.y)) }
        : ratio;
      return next;
    });
  }, [stageBounds, setBlockRatios, setVisionRatios]);

  const handleEnemyResize = useCallback((index: number, radius: number) => {
    if (!stageBounds) return;
    const radiusRatio = clampEnemyRadiusRatio(radius / stageBounds.width);
    setEnemyPlacements((prev) => prev.map((enemy, i) => i === index ? { ...enemy, radiusRatio } : enemy));
  }, [stageBounds]);

  const handleEnemiesChange = useCallback((enemies: EnemyPlacement[]) => {
    placementHistory.current.enemy = [];
    setSelectedEnemy(null);
    setEnemyPlacements(enemies);
  }, []);

  const handleDeleteEnemy = useCallback(() => {
    if (selectedEnemy === null) return;
    placementHistory.current.enemy = forgetPlacement(placementHistory.current.enemy, selectedEnemy);
    setEnemyPlacements((prev) => prev.filter((_, index) => index !== selectedEnemy));
    setSelectedEnemy(null);
  }, [selectedEnemy]);

  const handleStageRatiosChange = useCallback((ratios: StageRatios) => {
    cancelLabelSelection();
    detectionCache.current = null;
    setStageRatios(ratios);
    try {
      localStorage.setItem(STAGE_RATIOS_KEY, JSON.stringify(ratios));
    } catch {
      // ignore
    }
  }, [cancelLabelSelection]);

  const handlePosDelta = useCallback((dx: number, dy: number) => {
    if (editMode) {
      const target = placementHistory.current[editMode].at(-1);
      if (!stageBounds || target === undefined) return;
      if (editMode === 'block') {
        setBlockRatios((prev) => nudgePlacement(prev, target, stageBounds, dx, dy));
      } else if (editMode === 'vision') {
        setVisionRatios((prev) => nudgePlacement(prev, target, stageBounds, dx, dy));
        setVisionNotice('');
      } else {
        setSelectedEnemy(target);
        setEnemyPlacements((prev) => nudgePlacement(prev, target, stageBounds, dx, dy));
      }
      return;
    }
    cancelLabelSelection();
    setCharacterPos((prev) => {
      if (!prev) return prev;
      return { x: prev.x + dx, y: prev.y + dy };
    });
  }, [cancelLabelSelection, editMode, setBlockRatios, setVisionRatios, stageBounds]);

  const handleLabelSelect = (index: number) => {
    if (!image || !stageBounds || editMode) return;
    void selectLabel(image, stageBounds, index);
  };

  const handleEditModeChange = useCallback((mode: PlacementTool | null) => {
    cancelLabelSelection();
    setEditMode(mode);
  }, [cancelLabelSelection]);

  const handleAngleDelta = useCallback((delta: number) => {
    setAngle((prev) => prev + delta);
  }, []);

  const handleFlipVertical = useCallback(() => {
    setAngle((prev) => 180 - prev);
  }, []);

  const handleFlipHorizontal = useCallback(() => {
    setAngle((prev) => -prev);
  }, []);

  return (
    <div className="min-h-svh flex flex-col bg-gray-950">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/heic"
        onChange={handleFileChange}
        className="hidden"
      />
      {!image ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 gap-6">
          <h1 className="text-white text-xl font-bold">モンスト反射シミュレーター</h1>
          <p className="text-gray-400 text-sm text-center">
            ゲームのスクリーンショットをアップロードして、
            反射ルートをシミュレーションします
          </p>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-4 px-6 bg-indigo-600 text-white rounded-xl text-lg font-medium active:bg-indigo-700 transition-colors"
          >
            スクリーンショットを選択
          </button>
        </div>
      ) : (
        <div className="flex flex-col pb-48">
          <StageCanvas
            image={image}
            stageBounds={stageBounds}
            characterPos={characterPos}
            angle={angle}
            segments={segments}
            reverseSegments={reverseSegments}
            blockRects={blockRects}
            editMode={editMode}
            onCanvasTap={handleCanvasTap}
            visionBases={visionBases}
            enemyCircles={enemyCircles}
            selectedEnemy={selectedEnemy}
            onEnemyResize={handleEnemyResize}
            visionSource={vision.source}
            visionPaths={vision.paths}
            onPlacementDrag={handlePlacementDrag}
            onCharacterDrag={handleCharacterDrag}
          />
          {!characterPos && !editMode && (
            <div className="text-center text-yellow-400 text-sm py-2 bg-gray-900/80">
              1st〜4thで検出、または画面をタップして位置を指定
            </div>
          )}
          <div className="px-4 py-3 space-y-3 border-t border-gray-800 bg-gray-950">
            <button
              onClick={() => setShowBounds((v) => !v)}
              className={`px-2 h-8 rounded text-xs font-medium transition-colors select-none ${
                showBounds ? 'bg-green-600 text-white' : 'bg-gray-700 text-gray-300'
              }`}
            >
              枠調整
            </button>
            {showBounds && (
              <BoundsAdjuster ratios={stageRatios} onChange={handleStageRatiosChange} />
            )}
          </div>
          <ControlPanel
            reflectionCount={reflectionCount}
            blocks={blockRatios}
            visions={visionRatios}
            enemies={enemyPlacements}
            hasSelectedEnemy={selectedEnemy !== null}
            onEnemiesChange={handleEnemiesChange}
            onDeleteEnemy={handleDeleteEnemy}
            editMode={editMode}
            reverseShotMode={reverseShotMode}
            onFlipVertical={handleFlipVertical}
            onFlipHorizontal={handleFlipHorizontal}
            onAngleDelta={handleAngleDelta}
            onPosDelta={handlePosDelta}
            labelStatus={labelStatus}
            selectedLabel={selectedLabel}
            onLabelSelect={handleLabelSelect}
            onReflectionCountChange={setReflectionCount}
            onBlocksChange={setBlockRatios}
            onVisionsChange={handleVisionsChange}
            onDetectBlocks={handleDetectBlocks}
            blockNotice={blockNotice}
            onDetectVision={handleDetectVision}
            visionNotice={visionNotice}
            onEditModeChange={handleEditModeChange}
            onReverseShotModeChange={setReverseShotMode}
            onImageSelect={() => fileInputRef.current?.click()}
          />
        </div>
      )}
    </div>
  );
}

export default App;
