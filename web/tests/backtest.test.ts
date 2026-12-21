import { describe, expect, it } from 'vitest';
import { runBacktest, DEFAULT_STRATEGY } from '@/lib/backtest/engine';
import { generateCandles } from '@/lib/market/providers/synthetic';
import { getSymbol } from '@/lib/market/catalog';

const meta = getSymbol('XAUUSD')!;
const candles = generateCandles(meta, 'M15', 1200);

describe('backtest engine', () => {
  it('runs a rule-based strategy and keeps metrics internally consistent', () => {
    const result = runBacktest({
      symbol: 'XAUUSD',
      timeframe: 'M15',
      candles,
      config: {
        entryRules: [{ type: 'ema-cross-up' }, { type: 'rsi-above', value: 48 }],
        entryMode: 'any',
        direction: 'both',
        stopAtrMultiple: 1.8,
        targetAtrMultiple: 3,
        initialBalance: 10000,
      },
    });
    expect(result.trades.length).toBeGreaterThan(0);
    expect(result.metrics.totalTrades).toBe(result.trades.length);
    const wins = result.trades.filter((t) => t.pnl > 0).length;
    expect(result.metrics.winningTrades).toBe(wins);
    expect(result.equityCurve.length).toBeGreaterThan(0);
    expect(result.metrics.maxDrawdownPercent).toBeGreaterThanOrEqual(0);
    for (const trade of result.trades) {
      expect(trade.exitPrice).toBeGreaterThan(0);
      expect(Number.isFinite(trade.pnl)).toBe(true);
      expect(trade.bars).toBeGreaterThan(0);
    }
  });

  it('refuses nothing silently: zero rules yield a warning and no trades', () => {
    const result = runBacktest({ symbol: 'XAUUSD', timeframe: 'M15', candles, config: { entryRules: [] } });
    expect(result.trades).toHaveLength(0);
    expect(result.warnings.join(' ')).toMatch(/no entry rules/i);
  });

  it('charges costs: identical signals with wider spread cannot be more profitable', () => {
    const base = { entryRules: [{ type: 'ema-cross-up' as const }], direction: 'long' as const, initialBalance: 10000 };
    const tight = runBacktest({ symbol: 'XAUUSD', timeframe: 'M15', candles, config: { ...base, spreadPoints: 0, commissionPerTrade: 0 } });
    const wide = runBacktest({ symbol: 'XAUUSD', timeframe: 'M15', candles, config: { ...base, spreadPoints: 40, commissionPerTrade: 5 } });
    expect(wide.metrics.netProfit).toBeLessThanOrEqual(tight.metrics.netProfit);
    expect(DEFAULT_STRATEGY.riskPercent).toBeGreaterThan(0);
  });
});
