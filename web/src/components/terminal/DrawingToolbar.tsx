'use client';

import {
  ArrowUpRight,
  Circle,
  Eraser,
  Eye,
  EyeOff,
  Grip,
  Lock,
  Magnet,
  Minus,
  MousePointer2,
  MoveVertical,
  Octagon,
  Ruler,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
  Type,
  Unlock,
} from 'lucide-react';
import { useTerminalStore } from '@/stores/terminal';
import { toast } from '@/components/ui/primitives';

interface ToolDef {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  implemented: boolean;
}

/** Only tools that are actually implemented are enabled — no placebo buttons. */
export const DRAWING_TOOLS: ToolDef[] = [
  { id: 'cursor', label: 'Cursor', icon: MousePointer2, implemented: true },
  { id: 'crosshair', label: 'Crosshair', icon: Grip, implemented: true },
  { id: 'trend-line', label: 'Trend line', icon: TrendingUp, implemented: true },
  { id: 'ray', label: 'Ray', icon: ArrowUpRight, implemented: true },
  { id: 'horizontal', label: 'Horizontal line', icon: Minus, implemented: true },
  { id: 'vertical', label: 'Vertical line', icon: MoveVertical, implemented: true },
  { id: 'rectangle', label: 'Rectangle', icon: Square, implemented: true },
  { id: 'fib-retracement', label: 'Fibonacci retracement', icon: Octagon, implemented: true },
  { id: 'measure', label: 'Measure', icon: Ruler, implemented: true },
  { id: 'long-position', label: 'Long position', icon: TrendingUp, implemented: true },
  { id: 'short-position', label: 'Short position', icon: TrendingDown, implemented: true },
  { id: 'text', label: 'Text', icon: Type, implemented: true },
  { id: 'eraser', label: 'Eraser (click a drawing)', icon: Eraser, implemented: true },
  { id: 'ellipse', label: 'Ellipse', icon: Circle, implemented: false },
];

export function DrawingToolbar({ onClear }: { onClear: () => void }) {
  const {
    activeTool, setActiveTool, magnet, setMagnet, drawingsLocked, setDrawingsLocked,
    drawingsHidden, setDrawingsHidden, drawings, removeDrawing,
  } = useTerminalStore();

  const handleTool = (tool: string) => {
    setActiveTool(tool);
    if (tool === 'eraser' && drawings.length === 0) toast('Nothing to erase yet — draw something first.');
  };

  return (
    <aside className="flex w-10 shrink-0 flex-col items-center gap-0.5 border-r border-[#252d3a] bg-[#0d1219] py-1.5">
      {DRAWING_TOOLS.map((tool) => {
        const Icon = tool.icon;
        const active = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            title={tool.implemented ? tool.label : `${tool.label} — not implemented yet`}
            disabled={!tool.implemented}
            onClick={() => handleTool(tool.id)}
            className={`grid h-7 w-7 place-items-center rounded transition ${
              active ? 'bg-cyan-500/20 text-cyan-300' : tool.implemented ? 'text-slate-400 hover:bg-white/5 hover:text-slate-200' : 'cursor-not-allowed text-slate-700'
            }`}
          >
            <Icon size={14} />
          </button>
        );
      })}

      <div className="my-1 h-px w-6 bg-[#252d3a]" />

      <button
        type="button"
        title="Magnet mode (crosshair snapping)"
        onClick={() => setMagnet(!magnet)}
        className={`grid h-7 w-7 place-items-center rounded ${magnet ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-white/5'}`}
      >
        <Magnet size={14} />
      </button>
      <button
        type="button"
        title={drawingsLocked ? 'Unlock drawings' : 'Lock drawings'}
        onClick={() => setDrawingsLocked(!drawingsLocked)}
        className={`grid h-7 w-7 place-items-center rounded ${drawingsLocked ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:bg-white/5'}`}
      >
        {drawingsLocked ? <Lock size={14} /> : <Unlock size={14} />}
      </button>
      <button
        type="button"
        title={drawingsHidden ? 'Show drawings' : 'Hide drawings'}
        onClick={() => setDrawingsHidden(!drawingsHidden)}
        className={`grid h-7 w-7 place-items-center rounded ${drawingsHidden ? 'bg-slate-500/20 text-slate-300' : 'text-slate-400 hover:bg-white/5'}`}
      >
        {drawingsHidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
      <button
        type="button"
        title={drawings.length ? `Remove all drawings (${drawings.length})` : 'No drawings to remove'}
        onClick={() => {
          if (!drawings.length) return;
          drawings.forEach((d) => removeDrawing(d.id));
          onClear();
          toast('All drawings removed', 'success');
        }}
        className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"
      >
        <Trash2 size={14} />
      </button>
      <span className="mt-auto rotate-180 text-[8.5px] uppercase tracking-widest text-slate-600" style={{ writingMode: 'vertical-rl' }}>
        {drawings.length} drawings
      </span>
    </aside>
  );
}
