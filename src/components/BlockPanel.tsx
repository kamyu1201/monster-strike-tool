import { useState, type ReactNode } from 'react';
import type { BlockRatio, EnemyPlacement, BlockPreset, PlacementTool, Point } from '../types';
import { loadPresets, addPreset, deletePreset } from '../lib/blockPresets';

interface Props {
  blocks: BlockRatio[];
  visions: Point[];
  enemies: EnemyPlacement[];
  hasSelectedEnemy: boolean;
  onEnemiesChange: (enemies: EnemyPlacement[]) => void;
  onDeleteEnemy: () => void;
  editMode: PlacementTool | null;
  onEditModeChange: (mode: PlacementTool | null) => void;
  onBlocksChange: (blocks: BlockRatio[]) => void;
  onVisionsChange: (visions: Point[]) => void;
  onDetectBlocks: () => void;
  blockNotice: string;
  onDetectVision: () => void;
  visionNotice: string;
  rightActions?: ReactNode;
}

export function BlockPanel({
  blocks,
  visions,
  enemies,
  hasSelectedEnemy,
  onEnemiesChange,
  onDeleteEnemy,
  editMode,
  onEditModeChange,
  onBlocksChange,
  onVisionsChange,
  onDetectBlocks,
  blockNotice,
  onDetectVision,
  visionNotice,
  rightActions,
}: Props) {
  const [presets, setPresets] = useState<BlockPreset[]>(loadPresets);
  const [showPresets, setShowPresets] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [showSave, setShowSave] = useState(false);

  const editingVision = editMode === 'vision';
  const editingEnemy = editMode === 'enemy';
  const activeCount = editingEnemy ? enemies.length : editingVision ? visions.length : blocks.length;
  const hasLayout = blocks.length > 0 || visions.length > 0 || enemies.length > 0;
  const actionClass = 'px-1 min-[430px]:px-1.5 h-8 bg-gray-700 rounded text-gray-300 text-[10px] min-[430px]:text-xs active:bg-gray-600 select-none';

  const handleSave = () => {
    if (!saveName.trim() || !hasLayout) return;
    const preset: BlockPreset = { name: saveName.trim(), blocks: [...blocks], visions: [...visions], enemies: [...enemies] };
    const updated = addPreset(saveName.trim(), preset);
    setPresets(updated);
    setSaveName('');
    setShowSave(false);
  };

  const handleLoad = (preset: BlockPreset) => {
    onBlocksChange(preset.blocks.map(({ x, y }) => ({ x, y })));
    onVisionsChange([...(preset.visions ?? [])]);
    onEnemiesChange([...(preset.enemies ?? [])]);
    setShowPresets(false);
  };

  const handleDelete = (name: string) => {
    const updated = deletePreset(name);
    setPresets(updated);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 whitespace-nowrap">
          <button
            onClick={() => onEditModeChange(editMode === 'block' ? null : 'block')}
            aria-pressed={editMode === 'block'}
            className={`${actionClass} ${editMode === 'block' ? '!bg-orange-600 !text-white' : ''}`}
          >
            {editMode === 'block' ? 'block' : 'Block'}
          </button>
          <button
            onClick={() => onEditModeChange(editingVision ? null : 'vision')}
            aria-pressed={editingVision}
            className={`${actionClass} ${editingVision ? '!bg-fuchsia-700 !text-white' : ''}`}
          >
            Vision
          </button>

          <button
            type="button"
            onClick={() => onEditModeChange(editingEnemy ? null : 'enemy')}
            aria-pressed={editingEnemy}
            aria-label="敵配置"
            className={`${actionClass} ${editingEnemy ? '!bg-rose-700 !text-white' : ''}`}
          >
            敵
          </button>

          {activeCount > 0 && (
            <button onClick={() => editingEnemy ? onEnemiesChange([]) : editingVision ? onVisionsChange([]) : onBlocksChange([])} className={actionClass}>
              全削除
            </button>
          )}
          <button onClick={() => { setShowPresets((v) => !v); setShowSave(false); }} className={actionClass}>
            読込
          </button>
          {hasLayout && (
            <button onClick={() => { setShowSave((v) => !v); setShowPresets(false); }} className={actionClass}>
              保存
            </button>
          )}
          {activeCount > 0 && (
            <span className="hidden min-[390px]:inline text-gray-500 text-[10px]">{activeCount}個</span>
          )}
        </div>
        {rightActions}
      </div>

      {editingVision && (
        <div className="flex items-center gap-2 text-fuchsia-300 text-xs">
          <button type="button" onClick={onDetectVision} className={actionClass}>
            自動配置
          </button>
          <span role="status">{visionNotice || 'タップで追加・削除、ドラッグで移動'}</span>
        </div>
      )}

      {editingEnemy && (
        <div className="flex items-center gap-2 text-rose-300 text-xs">
          {hasSelectedEnemy && (
            <button type="button" onClick={onDeleteEnemy} className={actionClass}>選択中の敵を削除</button>
          )}
          <span>タップで追加・選択、右下の丸でサイズ調整</span>
        </div>
      )}

      {editMode === 'block' && (
        <div className="flex items-center gap-2 text-orange-400 text-xs">
          <button type="button" onClick={onDetectBlocks} className={actionClass}>
            自動配置
          </button>
          <span role="status">{blockNotice || 'タップで追加・削除、ドラッグで移動'}</span>
        </div>
      )}

      {showSave && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder="プリセット名（例: ペグイル4）"
            className="flex-1 h-8 px-2 bg-gray-800 border border-gray-600 rounded text-white text-xs"
          />
          <button
            onClick={handleSave}
            className="px-3 h-8 bg-blue-600 rounded text-white text-xs font-medium active:bg-blue-700 select-none"
          >
            保存
          </button>
        </div>
      )}

      {showPresets && (
        <div className="space-y-1">
          {presets.length === 0 ? (
            <p className="text-gray-500 text-xs">保存済みプリセットがありません</p>
          ) : (
            presets.map((p) => (
              <div key={p.name} className="flex items-center gap-2">
                <button
                  onClick={() => handleLoad(p)}
                  className="flex-1 text-left h-8 px-2 bg-gray-800 rounded text-white text-xs hover:bg-gray-700 active:bg-gray-700"
                >
                  {p.name}（Block {p.blocks.length}・Vision {p.visions?.length ?? 0}・敵 {p.enemies?.length ?? 0}）
                </button>
                <button
                  onClick={() => handleDelete(p.name)}
                  className="px-2 h-8 bg-red-900 rounded text-red-300 text-xs active:bg-red-800 select-none"
                >
                  削除
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
