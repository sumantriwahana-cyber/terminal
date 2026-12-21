'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Timeframe } from '@/types/market';

export type ChartTypeId =
  | 'candles'
  | 'bars'
  | 'line'
  | 'area'
  | 'baseline'
  | 'heikin-ashi'
  | 'renko'
  | 'range-bars'
  | 'line-break';

export const CHART_TYPES: Array<{ id: ChartTypeId; label: string; implemented: boolean; note?: string }> = [
  { id: 'candles', label: 'Candlestick', implemented: true },
  { id: 'bars', label: 'OHLC Bars', implemented: true },
  { id: 'line', label: 'Line', implemented: true },
  { id: 'area', label: 'Area', implemented: true },
  { id: 'baseline', label: 'Baseline', implemented: true },
  { id: 'heikin-ashi', label: 'Heikin Ashi', implemented: true },
  { id: 'renko', label: 'Renko', implemented: true },
  { id: 'range-bars', label: 'Range Bars', implemented: true },
  { id: 'line-break', label: 'Line Break', implemented: true },
  { id: 'hollow', label: 'Hollow Candles', implemented: false, note: 'Requires a custom series renderer' },
  { id: 'kagi', label: 'Kagi', implemented: false, note: 'Requires a custom series renderer' },
  { id: 'pnf', label: 'Point & Figure', implemented: false, note: 'Requires a custom series renderer' },
] as unknown as Array<{ id: ChartTypeId; label: string; implemented: boolean; note?: string }>;

export interface IndicatorInstance {
  /** Client-side unique instance id. */
  uid: string;
  indicatorId: string;
  params: Record<string, number | string | boolean>;
  visible: boolean;
  color?: string;
}

export interface DrawingShape {
  id: string;
  tool: string;
  points: Array<{ time: number; price: number }>;
  color: string;
  payload?: Record<string, unknown>;
  label?: string;
}

export type RightPanel = 'watchlist' | 'scanner' | 'signals' | 'ai' | 'news' | 'info' | 'alerts';
export type BottomPanel = 'backtest' | 'paper' | 'journal' | 'logs';

export interface SavedLayout {
  charts: Array<{ symbol: string; timeframe: Timeframe; indicators: IndicatorInstance[] }>;
  chartType: ChartTypeId;
  drawings?: DrawingShape[];
}

interface TerminalState {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartTypeId;
  indicators: IndicatorInstance[];
  drawings: DrawingShape[];
  activeTool: string;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  magnet: boolean;
  drawingColor: string;
  rightPanel: RightPanel;
  bottomPanel: BottomPanel | 'none';
  showSidebar: boolean;
  showBottom: boolean;
  favoriteTimeframes: Timeframe[];
  setSymbol: (symbol: string) => void;
  setTimeframe: (tf: Timeframe) => void;
  setChartType: (type: ChartTypeId) => void;
  addIndicator: (indicatorId: string, params?: Record<string, number | string | boolean>) => void;
  removeIndicator: (uid: string) => void;
  updateIndicator: (uid: string, params: Record<string, number | string | boolean>) => void;
  toggleIndicator: (uid: string) => void;
  setActiveTool: (tool: string) => void;
  addDrawing: (drawing: DrawingShape) => void;
  removeDrawing: (id: string) => void;
  clearDrawings: () => void;
  setDrawings: (drawings: DrawingShape[]) => void;
  setDrawingColor: (color: string) => void;
  toggleSidebar: () => void;
  toggleBottom: () => void;
  setDrawingsLocked: (v: boolean) => void;
  setDrawingsHidden: (v: boolean) => void;
  setMagnet: (v: boolean) => void;
  setRightPanel: (panel: TerminalState['rightPanel']) => void;
  setBottomPanel: (panel: TerminalState['bottomPanel']) => void;
  applyLayout: (layout: SavedLayout) => void;
  toggleFavoriteTimeframe: (tf: Timeframe) => void;
}

const newUid = () => Math.random().toString(36).slice(2, 10);

export const useTerminalStore = create<TerminalState>()(
  persist(
    (set, get) => ({
      symbol: 'XAUUSD',
      timeframe: 'M5',
      chartType: 'candles',
      indicators: [
        { uid: 'default-ema', indicatorId: 'ema', params: { period: 21, source: 'close' }, visible: true },
        { uid: 'default-rsi', indicatorId: 'rsi', params: { period: 14, source: 'close' }, visible: true },
      ],
      drawings: [],
      activeTool: 'cursor',
      drawingsLocked: false,
      drawingsHidden: false,
      magnet: false,
      drawingColor: '#22d3ee',
      rightPanel: 'watchlist',
      bottomPanel: 'backtest',
      showSidebar: true,
      showBottom: true,
      favoriteTimeframes: ['M5', 'M15', 'H1', 'H4', 'D1'],
      setSymbol: (symbol) => set({ symbol: symbol.toUpperCase() }),
      setTimeframe: (timeframe) => set({ timeframe }),
      setChartType: (chartType) => set({ chartType }),
      addIndicator: (indicatorId, params = {}) =>
        set((state) => ({
          indicators: [...state.indicators, { uid: newUid(), indicatorId, params, visible: true }],
        })),
      removeIndicator: (uid) => set((state) => ({ indicators: state.indicators.filter((i) => i.uid !== uid) })),
      updateIndicator: (uid, params) =>
        set((state) => ({ indicators: state.indicators.map((i) => (i.uid === uid ? { ...i, params: { ...i.params, ...params } } : i)) })),
      toggleIndicator: (uid) =>
        set((state) => ({ indicators: state.indicators.map((i) => (i.uid === uid ? { ...i, visible: !i.visible } : i)) })),
      setActiveTool: (activeTool) => set({ activeTool }),
      addDrawing: (drawing) => set((state) => ({ drawings: [...state.drawings, drawing] })),
      removeDrawing: (id) => set((state) => ({ drawings: state.drawings.filter((d) => d.id !== id) })),
      clearDrawings: () => set({ drawings: [] }),
      setDrawings: (drawings) => set({ drawings }),
      setDrawingColor: (drawingColor) => set({ drawingColor }),
      toggleSidebar: () => set((state) => ({ showSidebar: !state.showSidebar })),
      toggleBottom: () => set((state) => ({ showBottom: !state.showBottom })),
      setDrawingsLocked: (drawingsLocked) => set({ drawingsLocked }),
      setDrawingsHidden: (drawingsHidden) => set({ drawingsHidden }),
      setMagnet: (magnet) => set({ magnet }),
      setRightPanel: (rightPanel) => set({ rightPanel, showSidebar: true }),
      setBottomPanel: (bottomPanel) => set({ bottomPanel, showBottom: true }),
      applyLayout: (layout) =>
        set(() => {
          const first = layout.charts[0];
          return {
            symbol: first?.symbol ?? get().symbol,
            timeframe: first?.timeframe ?? get().timeframe,
            indicators: first?.indicators ?? get().indicators,
            chartType: layout.chartType ?? get().chartType,
            drawings: layout.drawings ?? get().drawings,
          };
        }),
      toggleFavoriteTimeframe: (tf) =>
        set((state) => ({
          favoriteTimeframes: state.favoriteTimeframes.includes(tf)
            ? state.favoriteTimeframes.filter((t) => t !== tf)
            : [...state.favoriteTimeframes, tf],
        })),
    }),
    { name: 'quantum-terminal-v1', version: 1 },
  ),
);
