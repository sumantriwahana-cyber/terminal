import type { Candle, Timeframe } from '@/types/market';

export type SeriesStyle = 'line' | 'histogram' | 'area' | 'stepped';

export interface SeriesPoint {
  time: number;
  value: number | null;
}

export interface IndicatorSeries {
  id: string;
  label: string;
  style: SeriesStyle;
  pane: 'overlay' | 'pane';
  color: string;
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  data: SeriesPoint[];
  /** Price-scale id used when several indicators share one pane. */
  scaleId?: string;
}

export interface IndicatorMarker {
  time: number;
  position: 'aboveBar' | 'belowBar' | 'inBar';
  shape: 'circle' | 'square' | 'arrowUp' | 'arrowDown';
  color: string;
  text?: string;
}

export interface IndicatorLevel {
  price: number;
  label: string;
  color: string;
  style?: 'solid' | 'dashed' | 'dotted';
}

export interface IndicatorZone {
  fromTime: number;
  toTime: number;
  low: number;
  high: number;
  color: string;
  label?: string;
}

export interface IndicatorOutput {
  series: IndicatorSeries[];
  markers?: IndicatorMarker[];
  levels?: IndicatorLevel[];
  zones?: IndicatorZone[];
  /** Scalar snapshot used by scanner/AI/backtest (latest values only). */
  values?: Record<string, number | null>;
  /** Free-form notes surfaced in the UI (e.g. detected pattern names). */
  notes?: string[];
}

export type IndicatorCategory =
  | 'trend'
  | 'momentum'
  | 'volatility'
  | 'volume'
  | 'levels'
  | 'structure'
  | 'patterns'
  | 'mt5';

export type ParamType = 'number' | 'source' | 'boolean' | 'select' | 'color';

export interface IndicatorParam {
  key: string;
  label: string;
  type: ParamType;
  default: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
  hint?: string;
}

export type ParamValue = number | string | boolean;
export type IndicatorParams = Record<string, ParamValue>;

export interface IndicatorContext {
  candles: Candle[];
  symbol?: string;
  timeframe?: Timeframe;
}

export interface IndicatorDef {
  id: string;
  name: string;
  shortName: string;
  category: IndicatorCategory;
  description: string;
  /** overlay draws on the price axis, pane draws in its own pane. */
  placement: 'overlay' | 'pane';
  params: IndicatorParam[];
  /** MT5 built-in this indicator is validated against, when applicable. */
  mt5Equivalent?: string;
  calculate(ctx: IndicatorContext, params: IndicatorParams): IndicatorOutput;
}
