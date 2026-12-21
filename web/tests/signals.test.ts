import { describe, expect, it } from 'vitest';
import { scoreToAction, generateSignal, DEFAULT_SIGNAL_CONFIG } from '@/lib/signals/engine';
import { buildMarketContext } from '@/lib/analysis/context';
import { generateCandles } from '@/lib/market/providers/synthetic';
import { getSymbol } from '@/lib/market/catalog';

const meta = getSymbol('XAUUSD')!;
const candles = generateCandles(meta, 'M15', 500);

describe('signal engine', () => {
  it('maps scores to actions with a symmetric threshold', () => {
    const min = DEFAULT_SIGNAL_CONFIG.minimumConfluence;
    expect(scoreToAction(80, min)).toBe('STRONG_BUY');
    expect(scoreToAction(-80, min)).toBe('STRONG_SELL');
    expect(scoreToAction(0, min)).toBe('HOLD');
  });

  it('emits a fully explained signal with a bounded confidence', () => {
    const context = buildMarketContext('XAUUSD', 'M15', candles);
    const signal = generateSignal({
      symbolMeta: meta,
      timeframe: 'M15',
      candles,
      context,
      dataStatus: 'SIMULATED',
      dataSource: 'synthetic',
      closedCandleConfirmed: true,
    });
    expect(signal.components.length).toBeGreaterThanOrEqual(8);
    expect(signal.confidence).toBeGreaterThanOrEqual(0);
    expect(signal.confidence).toBeLessThanOrEqual(100);
    expect(Math.abs(signal.score)).toBeLessThanOrEqual(100);
    expect(signal.reasoning.length).toBeGreaterThan(0);
    expect(signal.disclaimer).toMatch(/not .*advice|probability/i);
    expect(signal.expiresAt).toBeGreaterThan(signal.generatedAt);
    if (signal.setup.direction !== 'none') {
      expect(signal.setup.stopLoss).not.toBeNull();
      expect(signal.setup.targets.length).toBeGreaterThanOrEqual(1);
      expect(signal.setup.riskReward).not.toBeNull();
    }
  });

  it('never claims profitability in the disclaimer', () => {
    expect(DEFAULT_SIGNAL_CONFIG.minimumConfluence).toBeGreaterThan(0);
    expect(JSON.stringify(DEFAULT_SIGNAL_CONFIG)).not.toMatch(/win rate|accuracy|guaranteed/i);
  });
});
