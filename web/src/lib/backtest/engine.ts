import type { Candle, Timeframe } from '@/types/market';
import { atr, ema, rma } from '../indicators/math';
import { supertrend } from '../indicators/trend';
import { rsiSafe } from '../analysis/mathBridge';

/**
 * Event-driven historical backtester.
 *
 * Anti-bias design notes:
 *  • Signals are evaluated on a bar's CLOSE and executed at the NEXT bar's open.
 *  • Stop and target are checked only on bars after the entry bar.
 *  • When a bar's range touches both stop and target, the stop is assumed to
 *    be hit first (conservative).
 *  • Spread, slippage and commission are charged on every fill.
 */

export type StrategyRuleType =
  | 'ema-cross-up'
  | 'ema-cross-down'
  | 'rsi-below'
  | 'rsi-above'
  | 'macd-cross-up'
  | 'macd-cross-down'
  | 'supertrend-up'
  | 'supertrend-down'
  | 'price-above-ema'
  | 'price-below-ema'
  | 'structure-bullish'
  | 'structure-bearish';

export interface StrategyRule {
  type: StrategyRuleType;
  /** Numeric parameter, e.g. RSI threshold or EMA period. */
  value?: number;
}

export interface StrategyConfig {
  name: string;
  direction: 'long' | 'short' | 'both';
  entryMode: 'all' | 'any';
  entryRules: StrategyRule[];
  exitOnOppositeSignal: boolean;
  maxBarsInTrade: number | null;
  stopAtrMultiple: number;
  targetAtrMultiple: number;
  trailingEnabled: boolean;
  trailingAtrMultiple: number;
  breakevenAtR: number | null;
  riskPercent: number;
  initialBalance: number;
  spreadPoints: number;
  slippagePoints: number;
  commissionPerTrade: number;
  pointSize: number;
}

export const DEFAULT_STRATEGY: StrategyConfig = {
  name: 'EMA trend + MACD confirmation',
  direction: 'both',
  entryMode: 'all',
  entryRules: [
    { type: 'ema-cross-up' },
    { type: 'rsi-above', value: 50 },
  ],
  exitOnOppositeSignal: true,
  maxBarsInTrade: null,
  stopAtrMultiple: 1.8,
  targetAtrMultiple: 3,
  trailingEnabled: true,
  trailingAtrMultiple: 2,
  breakevenAtR: 1,
  riskPercent: 1,
  initialBalance: 10000,
  spreadPoints: 2,
  slippagePoints: 0.5,
  commissionPerTrade: 0,
  pointSize: 0.00001,
};

export interface Trade {
  id: number;
  direction: 'long' | 'short';
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  size: number;
  stopLoss: number;
  takeProfit: number;
  exitReason: 'stop' | 'target' | 'trailing' | 'signal' | 'max-bars' | 'end-of-data';
  pnl: number;
  pnlPercent: number;
  rMultiple: number;
  bars: number;
  commission: number;
}

export interface EquityPoint {
  time: number;
  equity: number;
  balance: number;
  drawdownPercent: number;
}

export interface BacktestMetrics {
  initialBalance: number;
  finalBalance: number;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  winRate: number | null;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  averageWin: number;
  averageLoss: number;
  expectancy: number;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  sharpe: number | null;
  sortino: number | null;
  recoveryFactor: number | null;
  averageBarsHeld: number;
  largestWin: number;
  largestLoss: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  totalCommission: number;
  exposurePercent: number;
}

export interface BacktestResult {
  config: StrategyConfig;
  symbol: string;
  timeframe: Timeframe;
  candleCount: number;
  from: number;
  to: number;
  trades: Trade[];
  equityCurve: EquityPoint[];
  metrics: BacktestMetrics;
  warnings: string[];
  ranAt: number;
}

interface PreparedSeries {
  emaFast: Array<number | null>;
  emaSlow: Array<number | null>;
  emaTrend: Array<number | null>;
  rsi: Array<number | null>;
  macd: Array<number | null>;
  macdSignal: Array<number | null>;
  atr: Array<number | null>;
  supertrendDir: Array<1 | -1 | null>;
  structureBias: Array<1 | -1 | 0>;
  adx: Array<number | null>;
}

function prepare(candles: Candle[], config: StrategyConfig): PreparedSeries {
  const closes = candles.map((c) => c.close);
  const emaFast = ema(closes, 20);
  const emaSlow = ema(closes, 50);
  const emaTrend = ema(closes, 200);
  const ema12 = ema(closes, 12);
  const ema26 = ema(closes, 26);
  const macd = closes.map((_, i) =>
    ema12[i] === null || ema26[i] === null ? null : (ema12[i] as number) - (ema26[i] as number),
  );
  const macdSignal = ema(macd, 9);
  const st = supertrend(candles, 10, 3);

  // Structure bias from a 20-bar swing (no future data).
  const structureBias: Array<1 | -1 | 0> = candles.map((_, i) => {
    if (i < 20) return 0;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - 20; j < i; j++) {
      hi = Math.max(hi, candles[j].high);
      lo = Math.min(lo, candles[j].low);
    }
    const close = closes[i];
    if (close > hi) return 1;
    if (close < lo) return -1;
    return 0;
  });

  void config;
  return {
    emaFast,
    emaSlow,
    emaTrend,
    rsi: rsiSafe(closes, 14),
    macd,
    macdSignal,
    atr: atr(candles, 14),
    supertrendDir: st.direction,
    structureBias,
    adx: (() => {
      const plusDM: Array<number | null> = candles.map((c, i) =>
        i === 0 ? null : Math.max(0, c.high - candles[i - 1].high) > Math.max(0, candles[i - 1].low - c.low)
          ? Math.max(0, c.high - candles[i - 1].high)
          : 0,
      );
      const minusDM: Array<number | null> = candles.map((c, i) =>
        i === 0 ? null : Math.max(0, candles[i - 1].low - c.low) > Math.max(0, c.high - candles[i - 1].high)
          ? Math.max(0, candles[i - 1].low - c.low)
          : 0,
      );
      const tr: number[] = candles.map((c, i) =>
        i === 0
          ? c.high - c.low
          : Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close)),
      );
      const trRma = rma(tr, 14);
      const pDI = rma(plusDM, 14).map((v, i) => (v === null || trRma[i] === null || trRma[i] === 0 ? null : (v / (trRma[i] as number)) * 100));
      const mDI = rma(minusDM, 14).map((v, i) => (v === null || trRma[i] === null || trRma[i] === 0 ? null : (v / (trRma[i] as number)) * 100));
      const dx = pDI.map((p, i) => {
        const m = mDI[i];
        if (p === null || m === null || p + m === 0) return null;
        return (Math.abs(p - m) / (p + m)) * 100;
      });
      return rma(dx, 14);
    })(),
  };
}

type RuleDirection = 'long' | 'short' | 'both' | 'none';

/**
 * Evaluate one rule on bar `i` (closed bar). Rules return the side they point
 * to; neutral filters such as `rsi-above` return 'both' when satisfied.
 */
function evaluateRule(rule: StrategyRule, i: number, s: PreparedSeries, closes: number[]): RuleDirection {
  const c = closes[i];
  switch (rule.type) {
    case 'ema-cross-up': {
      const f0 = s.emaFast[i - 1], f1 = s.emaFast[i], s0 = s.emaSlow[i - 1], s1 = s.emaSlow[i];
      if ([f0, f1, s0, s1].some((v) => v === null)) return 'none';
      return (f0 as number) <= (s0 as number) && (f1 as number) > (s1 as number) ? 'long' : 'none';
    }
    case 'ema-cross-down': {
      const f0 = s.emaFast[i - 1], f1 = s.emaFast[i], s0 = s.emaSlow[i - 1], s1 = s.emaSlow[i];
      if ([f0, f1, s0, s1].some((v) => v === null)) return 'none';
      return (f0 as number) >= (s0 as number) && (f1 as number) < (s1 as number) ? 'short' : 'none';
    }
    case 'rsi-below': {
      const v = s.rsi[i];
      return v === null ? 'none' : v < (rule.value ?? 30) ? 'both' : 'none';
    }
    case 'rsi-above': {
      const v = s.rsi[i];
      return v === null ? 'none' : v > (rule.value ?? 70) ? 'both' : 'none';
    }
    case 'macd-cross-up': {
      const m0 = s.macd[i - 1], m1 = s.macd[i], g0 = s.macdSignal[i - 1], g1 = s.macdSignal[i];
      if ([m0, m1, g0, g1].some((v) => v === null)) return 'none';
      return (m0 as number) <= (g0 as number) && (m1 as number) > (g1 as number) ? 'long' : 'none';
    }
    case 'macd-cross-down': {
      const m0 = s.macd[i - 1], m1 = s.macd[i], g0 = s.macdSignal[i - 1], g1 = s.macdSignal[i];
      if ([m0, m1, g0, g1].some((v) => v === null)) return 'none';
      return (m0 as number) >= (g0 as number) && (m1 as number) < (g1 as number) ? 'short' : 'none';
    }
    case 'supertrend-up':
      return s.supertrendDir[i] === 1 && s.supertrendDir[i - 1] === -1 ? 'long' : 'none';
    case 'supertrend-down':
      return s.supertrendDir[i] === -1 && s.supertrendDir[i - 1] === 1 ? 'short' : 'none';
    case 'price-above-ema':
      return s.emaFast[i] === null || c === undefined ? 'none' : c > (s.emaFast[i] as number) ? 'both' : 'none';
    case 'price-below-ema':
      return s.emaFast[i] === null || c === undefined ? 'none' : c < (s.emaFast[i] as number) ? 'both' : 'none';
    case 'structure-bullish':
      return s.structureBias[i] === 1 && s.structureBias[i - 1] !== 1 ? 'long' : 'none';
    case 'structure-bearish':
      return s.structureBias[i] === -1 && s.structureBias[i - 1] !== -1 ? 'short' : 'none';
    default:
      return 'none';
  }
}

function evaluateEntry(
  rules: StrategyRule[],
  mode: 'all' | 'any',
  side: 'long' | 'short',
  i: number,
  s: PreparedSeries,
  closes: number[],
): boolean {
  if (!rules.length) return false;
  const flags = rules.map((rule) => {
    const dir = evaluateRule(rule, i, s, closes);
    return dir === side || dir === 'both';
  });
  return mode === 'all' ? flags.every(Boolean) : flags.some(Boolean);
}

export interface RunBacktestOptions {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  config?: Partial<StrategyConfig>;
}

export function runBacktest(opts: RunBacktestOptions): BacktestResult {
  const config: StrategyConfig = { ...DEFAULT_STRATEGY, ...opts.config };
  const candles = opts.candles.filter((c) => Number.isFinite(c.close) && c.close > 0);
  const warnings: string[] = [];
  if (candles.length < 60) {
    warnings.push('Fewer than 60 candles: results are not statistically meaningful.');
  }
  if (config.entryRules.length === 0) {
    warnings.push('No entry rules configured — zero trades.'); 
  }

  const s = prepare(candles, config);
  const candleCloses = candles.map((c) => c.close);
  const point = config.pointSize || 0.00001;
  const spreadCost = config.spreadPoints * point;
  const slippage = config.slippagePoints * point;

  let balance = config.initialBalance;
  let equity = balance;
  let peakEquity = balance;
  let maxDrawdown = 0;
  let maxDrawdownPercent = 0;
  const trades: Trade[] = [];
  const equityCurve: EquityPoint[] = [];
  let barsInMarket = 0;

  interface OpenPosition {
    direction: 'long' | 'short';
    entryIndex: number;
    entryTime: number;
    entryPrice: number;
    size: number;
    stop: number;
    target: number;
    initialStop: number;
    commission: number;
    trailingArmed: boolean;
    breakevenArmed: boolean;
  }
  let position: OpenPosition | null = null;

  const closePosition = (
    p: OpenPosition,
    exitPrice: number,
    exitTime: number,
    barIndex: number,
    reason: Trade['exitReason'],
  ) => {
    const directionSign = p.direction === 'long' ? 1 : -1;
    const grossPnl = (exitPrice - p.entryPrice) * directionSign * p.size;
    const pnl = grossPnl - p.commission;
    balance += pnl;
    const risk = Math.abs(p.entryPrice - p.initialStop) * p.size;
    trades.push({
      id: trades.length + 1,
      direction: p.direction,
      entryTime: p.entryTime,
      entryPrice: p.entryPrice,
      exitTime,
      exitPrice,
      size: p.size,
      stopLoss: p.initialStop,
      takeProfit: p.target,
      exitReason: reason,
      pnl: Number(pnl.toFixed(2)),
      pnlPercent: Number(((pnl / config.initialBalance) * 100).toFixed(3)),
      rMultiple: risk > 0 ? Number((grossPnl / risk).toFixed(3)) : 0,
      bars: barIndex - p.entryIndex,
      commission: p.commission,
    });
    position = null;
    equity = balance;
  };

  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i];

    // ── Manage an open position on this bar ────────────────────────────────
    if (position) {
      barsInMarket++;
      const p = position;
      const sign = p.direction === 'long' ? 1 : -1;
      const atrValue = s.atr[i] ?? config.stopAtrMultiple * point;

      // Trailing stop.
      if (config.trailingEnabled) {
        const trail = bar.close - sign * config.trailingAtrMultiple * atrValue;
        if (p.direction === 'long' && trail > p.stop) p.stop = trail;
        if (p.direction === 'short' && trail < p.stop) p.stop = trail;
      }
      // Move to break-even once the trade is 1R in profit.
      if (config.breakevenAtR !== null) {
        const r = Math.abs(p.entryPrice - p.initialStop);
        const favourable = (bar.close - p.entryPrice) * sign;
        if (!p.breakevenArmed && favourable >= r * config.breakevenAtR) {
          p.stop = p.entryPrice;
          p.breakevenArmed = true;
        }
      }

      const hitStop = p.direction === 'long' ? bar.low <= p.stop : bar.high >= p.stop;
      const hitTarget = p.direction === 'long' ? bar.high >= p.target : bar.low <= p.target;

      if (hitStop) {
        // Conservative: when both levels are inside the bar, the stop wins.
        closePosition(p, p.stop - sign * slippage, bar.time, i, p.breakevenArmed && p.stop === p.entryPrice ? 'trailing' : 'stop');
      } else if (hitTarget) {
        closePosition(p, p.target - sign * slippage, bar.time, i, 'target');
      } else if (config.maxBarsInTrade !== null && i - p.entryIndex >= config.maxBarsInTrade) {
        closePosition(p, bar.close - sign * slippage, bar.time, i, 'max-bars');
      } else if (config.exitOnOppositeSignal) {
        const opposite = p.direction === 'long' ? 'short' : 'long';
        if (evaluateEntry(config.entryRules, config.entryMode, opposite, i, s, candleCloses)) {
          closePosition(p, bar.close - sign * slippage, bar.time, i, 'signal');
        }
      }
    }

    // ── Entry (evaluated on the previous close, executed at this open) ──────
    if (!position && i > 60) {
      const signalIndex = i - 1;
      const allowLong = config.direction !== 'short';
      const allowShort = config.direction !== 'long';
      const longSignal = allowLong && evaluateEntry(config.entryRules, config.entryMode, 'long', signalIndex, s, candleCloses);
      const shortSignal = allowShort && config.direction === 'both' && evaluateEntry(config.entryRules, config.entryMode, 'short', signalIndex, s, candleCloses);
      const atrValue = s.atr[signalIndex] ?? 0;
      if ((longSignal || shortSignal) && atrValue > 0) {
        const direction: 'long' | 'short' = longSignal ? 'long' : 'short';
        const sign = direction === 'long' ? 1 : -1;
        // Entry uses the *next* bar open, adjusted for spread + slippage.
        const rawEntry = bar.open;
        const entryPrice = rawEntry + sign * (spreadCost / 2 + slippage);
        const stop = entryPrice - sign * config.stopAtrMultiple * atrValue;
        const target = entryPrice + sign * config.targetAtrMultiple * atrValue;
        const riskAmount = (equity * config.riskPercent) / 100;
        const stopDistance = Math.abs(entryPrice - stop);
        const size = stopDistance > 0 ? riskAmount / stopDistance : 0;
        if (size > 0 && Number.isFinite(size)) {
          position = {
            direction,
            entryIndex: i,
            entryTime: bar.time,
            entryPrice,
            size,
            stop,
            target,
            initialStop: stop,
            commission: config.commissionPerTrade,
            trailingArmed: false,
            breakevenArmed: false,
          };
        }
      }
    }

    // ── Mark to market ─────────────────────────────────────────────────────
    equity = balance + (position ? (bar.close - position.entryPrice) * (position.direction === 'long' ? 1 : -1) * position.size : 0);
    peakEquity = Math.max(peakEquity, equity);
    const dd = peakEquity - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    const ddPercent = peakEquity > 0 ? (dd / peakEquity) * 100 : 0;
    if (ddPercent > maxDrawdownPercent) maxDrawdownPercent = ddPercent;
    equityCurve.push({
      time: bar.time,
      equity: Number(equity.toFixed(2)),
      balance: Number(balance.toFixed(2)),
      drawdownPercent: Number((-ddPercent).toFixed(3)),
    });
  }

  if (position) {
    const p = position;
    const last = candles[candles.length - 1];
    closePosition(p, last.close, last.time, candles.length - 1, 'end-of-data');
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossProfit = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((a, t) => a + t.pnl, 0));
  const netProfit = grossProfit - grossLoss;

  const returns = trades.map((t) => t.pnl / config.initialBalance);
  const avgReturn = returns.length ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const variance = returns.length > 1 ? returns.reduce((a, r) => a + (r - avgReturn) ** 2, 0) / (returns.length - 1) : 0;
  const sd = Math.sqrt(variance);
  const downside = returns.filter((r) => r < 0);
  const downsideSd = downside.length ? Math.sqrt(downside.reduce((a, r) => a + r * r, 0) / downside.length) : 0;
  const sharpe = sd > 0 ? (avgReturn / sd) * Math.sqrt(Math.max(1, trades.length)) : null;
  const sortino = downsideSd > 0 ? (avgReturn / downsideSd) * Math.sqrt(Math.max(1, trades.length)) : null;

  let consecutiveWins = 0;
  let consecutiveLosses = 0;
  let curWins = 0;
  let curLosses = 0;
  for (const t of trades) {
    if (t.pnl > 0) { curWins++; curLosses = 0; } else { curLosses++; curWins = 0; }
    consecutiveWins = Math.max(consecutiveWins, curWins);
    consecutiveLosses = Math.max(consecutiveLosses, curLosses);
  }

  const metrics: BacktestMetrics = {
    initialBalance: config.initialBalance,
    finalBalance: Number(balance.toFixed(2)),
    netProfit: Number(netProfit.toFixed(2)),
    grossProfit: Number(grossProfit.toFixed(2)),
    grossLoss: Number(grossLoss.toFixed(2)),
    profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(3)) : grossProfit > 0 ? null : 0,
    winRate: trades.length ? Number(((wins.length / trades.length) * 100).toFixed(2)) : null,
    totalTrades: trades.length,
    winningTrades: wins.length,
    losingTrades: losses.length,
    averageWin: wins.length ? Number((grossProfit / wins.length).toFixed(2)) : 0,
    averageLoss: losses.length ? Number((-grossLoss / losses.length).toFixed(2)) : 0,
    expectancy: trades.length ? Number(((grossProfit - grossLoss) / trades.length).toFixed(2)) : 0,
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    maxDrawdownPercent: Number(maxDrawdownPercent.toFixed(2)),
    sharpe: sharpe !== null ? Number(sharpe.toFixed(2)) : null,
    sortino: sortino !== null ? Number(sortino.toFixed(2)) : null,
    recoveryFactor: maxDrawdown > 0 ? Number((netProfit / maxDrawdown).toFixed(2)) : null,
    averageBarsHeld: trades.length ? Number((trades.reduce((a, t) => a + t.bars, 0) / trades.length).toFixed(1)) : 0,
    largestWin: wins.length ? Math.max(...wins.map((t) => t.pnl)) : 0,
    largestLoss: losses.length ? Math.min(...losses.map((t) => t.pnl)) : 0,
    maxConsecutiveWins: consecutiveWins,
    maxConsecutiveLosses: consecutiveLosses,
    totalCommission: Number(trades.reduce((a, t) => a + t.commission, 0).toFixed(2)),
    exposurePercent: candles.length ? Number(((barsInMarket / candles.length) * 100).toFixed(1)) : 0,
  };

  if (metrics.totalTrades < 10) warnings.push('Fewer than 10 trades: do not draw conclusions from these metrics.');

  return {
    config,
    symbol: opts.symbol,
    timeframe: opts.timeframe,
    candleCount: candles.length,
    from: candles[0]?.time ?? 0,
    to: candles[candles.length - 1]?.time ?? 0,
    trades,
    equityCurve: equityCurve.filter((_, i) => i % Math.max(1, Math.floor(equityCurve.length / 1200)) === 0 || i === equityCurve.length - 1),
    metrics,
    warnings,
    ranAt: Date.now(),
  };
}

/** Split-and-optimise walk-forward analysis over two parameters. */
export interface WalkForwardResult {
  segments: Array<{
    label: string;
    inSampleTrades: number;
    outOfSampleTrades: number;
    inSampleNetProfit: number;
    outOfSampleNetProfit: number;
    bestStop: number;
    bestTarget: number;
  }>;
  combinedOutOfSampleNetProfit: number;
  note: string;
}

export function walkForward(
  opts: RunBacktestOptions,
  params: { stops?: number[]; targets?: number[]; segments?: number } = {},
): WalkForwardResult {
  const stops = params.stops ?? [1.2, 1.8, 2.5];
  const targets = params.targets ?? [2, 3, 4];
  const segments = Math.max(2, params.segments ?? 3);
  const candles = opts.candles;
  const size = Math.floor(candles.length / segments);
  const results: WalkForwardResult['segments'] = [];

  for (let seg = 0; seg < segments; seg++) {
    const inSampleEnd = size * (seg + 1);
    const outEnd = seg === segments - 1 ? candles.length : Math.min(candles.length, inSampleEnd + size);
    const inSample = candles.slice(0, inSampleEnd);
    const outSample = inSample.slice(-Math.max(60, Math.floor(size * 0.3))).concat(candles.slice(inSampleEnd, outEnd));
    let best: { stop: number; target: number; profit: number; trades: number } | null = null;
    if (inSample.length > 80) {
      for (const stop of stops) {
        for (const target of targets) {
          const res = runBacktest({ ...opts, candles: inSample, config: { ...opts.config, stopAtrMultiple: stop, targetAtrMultiple: target } });
          if (!best || res.metrics.netProfit > best.profit) {
            best = { stop, target, profit: res.metrics.netProfit, trades: res.metrics.totalTrades };
          }
        }
      }
    }
    const outRes = best && outSample.length > 80
      ? runBacktest({ ...opts, candles: outSample, config: { ...opts.config, stopAtrMultiple: best.stop, targetAtrMultiple: best.target } })
      : null;
    results.push({
      label: `Segment ${seg + 1}`,
      inSampleTrades: best?.trades ?? 0,
      outOfSampleTrades: outRes?.metrics.totalTrades ?? 0,
      inSampleNetProfit: Number((best?.profit ?? 0).toFixed(2)),
      outOfSampleNetProfit: Number((outRes?.metrics.netProfit ?? 0).toFixed(2)),
      bestStop: best?.stop ?? 0,
      bestTarget: best?.target ?? 0,
    });
  }

  return {
    segments: results,
    combinedOutOfSampleNetProfit: Number(results.reduce((a, r) => a + r.outOfSampleNetProfit, 0).toFixed(2)),
    note:
      'Each segment optimises stop/target on earlier data and is evaluated on later data. Positive out-of-sample results are evidence against pure overfitting, not proof of future performance.',
  };
}

export interface MonteCarloResult {
  runs: number;
  profitDistribution: number[];
  medianNetProfit: number;
  percentile5: number;
  percentile95: number;
  worstDrawdownMedian: number;
  ruinProbability: number;
  note: string;
}

export function monteCarlo(result: BacktestResult, runs = 400, seed = 42): MonteCarloResult {
  const pnls = result.trades.map((t) => t.pnl);
  if (!pnls.length) {
    return {
      runs: 0, profitDistribution: [], medianNetProfit: 0, percentile5: 0, percentile95: 0,
      worstDrawdownMedian: 0, ruinProbability: 0, note: 'No trades to resample.',
    };
  }
  // Deterministic PRNG so results are reproducible for a given seed.
  let state = seed >>> 0;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
  const distribution: number[] = [];
  const drawdowns: number[] = [];
  let ruined = 0;
  for (let r = 0; r < runs; r++) {
    let equity = result.config.initialBalance;
    let peak = equity;
    let maxDd = 0;
    for (let i = 0; i < pnls.length; i++) {
      equity += pnls[Math.floor(rand() * pnls.length)];
      peak = Math.max(peak, equity);
      maxDd = Math.max(maxDd, peak - equity);
      if (equity <= 0) { ruined++; break; }
    }
    distribution.push(Number((equity - result.config.initialBalance).toFixed(2)));
    drawdowns.push(maxDd);
  }
  const sorted = [...distribution].sort((a, b) => a - b);
  const ddSorted = [...drawdowns].sort((a, b) => a - b);
  return {
    runs,
    profitDistribution: sorted,
    medianNetProfit: sorted[Math.floor(sorted.length / 2)],
    percentile5: sorted[Math.floor(sorted.length * 0.05)],
    percentile95: sorted[Math.floor(sorted.length * 0.95)],
    worstDrawdownMedian: ddSorted[Math.floor(ddSorted.length / 2)],
    ruinProbability: Number(((ruined / runs) * 100).toFixed(2)),
    note: 'Trade-order resampling of the realised trades. It estimates path risk, not future edge.',
  };
}
