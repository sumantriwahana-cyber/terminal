import type { Candle } from '@/types/market';
import type { IndicatorCategory, IndicatorDef, IndicatorOutput, IndicatorParams, ParamValue } from './types';
import { MOVING_AVERAGE_INDICATORS } from './movingAverages';
import { MOMENTUM_INDICATORS } from './momentum';
import { VOLATILITY_INDICATORS } from './volatility';
import { VOLUME_INDICATORS } from './volume';
import { LEVEL_INDICATORS } from './levels';
import { TREND_INDICATORS } from './trend';
import { candlePatternsIndicator } from './patterns';

/**
 * Indicator registry — the single source of truth for what the platform can
 * compute. Adding an indicator = create an IndicatorDef and append it here;
 * nothing else in the app needs to change.
 */
export const INDICATORS: IndicatorDef[] = [
  ...MOVING_AVERAGE_INDICATORS,
  ...TREND_INDICATORS,
  ...MOMENTUM_INDICATORS,
  ...VOLATILITY_INDICATORS,
  ...VOLUME_INDICATORS,
  ...LEVEL_INDICATORS,
  candlePatternsIndicator,
];

const BY_ID = new Map(INDICATORS.map((i) => [i.id, i]));

export function getIndicator(id: string): IndicatorDef | undefined {
  return BY_ID.get(id);
}

export function requireIndicator(id: string): IndicatorDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`Unknown indicator: ${id}`);
  return def;
}

export function defaultParams(def: IndicatorDef): IndicatorParams {
  const out: IndicatorParams = {};
  for (const p of def.params) out[p.key] = p.default as ParamValue;
  return out;
}

export function resolveParams(def: IndicatorDef, overrides: IndicatorParams = {}): IndicatorParams {
  const out = defaultParams(def);
  for (const [k, v] of Object.entries(overrides)) {
    if (k in out && v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

export interface IndicatorInstance {
  id: string;
  params?: IndicatorParams;
  /** Stable key for the chart layer (id + params signature). */
  key?: string;
}

export function instanceKey(inst: IndicatorInstance): string {
  const params = inst.params ? JSON.stringify(inst.params) : '';
  return `${inst.id}${params ? `:${params}` : ''}`;
}

export function computeIndicator(
  inst: IndicatorInstance | string,
  candles: Candle[],
  extra: { symbol?: string; timeframe?: import('@/types/market').Timeframe } = {},
): { def: IndicatorDef; params: IndicatorParams; output: IndicatorOutput } {
  const id = typeof inst === 'string' ? inst : inst.id;
  const def = requireIndicator(id);
  const params = resolveParams(def, typeof inst === 'string' ? {} : inst.params ?? {});
  const output = def.calculate({ candles, symbol: extra.symbol, timeframe: extra.timeframe }, params);
  return { def, params, output };
}

/** Compute many indicators, isolating failures so one bad config cannot break a chart. */
export function computeMany(
  instances: IndicatorInstance[],
  candles: Candle[],
  extra: { symbol?: string; timeframe?: import('@/types/market').Timeframe } = {},
): Array<{ key: string; def: IndicatorDef; params: IndicatorParams; output: IndicatorOutput; error?: string }> {
  return instances.map((inst) => {
    const key = instanceKey(inst);
    try {
      const { def, params, output } = computeIndicator(inst, candles, extra);
      return { key, def, params, output };
    } catch (err) {
      const def = getIndicator(inst.id);
      return {
        key,
        def: def as IndicatorDef,
        params: {},
        output: { series: [] },
        error: err instanceof Error ? err.message : 'indicator failed',
      };
    }
  });
}

export interface IndicatorCatalogEntry {
  id: string;
  name: string;
  shortName: string;
  category: IndicatorCategory;
  description: string;
  placement: 'overlay' | 'pane';
  params: IndicatorDef['params'];
  mt5Equivalent?: string;
}

export function indicatorCatalog(): IndicatorCatalogEntry[] {
  return INDICATORS.map((d) => ({
    id: d.id,
    name: d.name,
    shortName: d.shortName,
    category: d.category,
    description: d.description,
    placement: d.placement,
    params: d.params,
    mt5Equivalent: d.mt5Equivalent,
  }));
}

export const INDICATOR_COUNT = INDICATORS.length;

/** MT5 parity matrix surfaced in the docs / status page. */
export function mt5Parity(): Array<{ name: string; indicatorId: string | null }> {
  return INDICATORS.filter((i) => i.mt5Equivalent).map((i) => ({ name: i.mt5Equivalent as string, indicatorId: i.id }));
}

export type { IndicatorDef, IndicatorOutput, IndicatorParams, Candle };
