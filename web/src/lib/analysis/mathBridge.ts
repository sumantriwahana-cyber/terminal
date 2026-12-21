/**
 * Thin re-export + a couple of analysis-specific helpers so the analysis layer
 * depends on one import surface. All maths lives in `lib/indicators/math.ts`.
 */
export { atr, ema, highest, lastNumber, lowest, rma, sma, stdev, sum, median, trueRange } from '../indicators/math';
import { rma } from '../indicators/math';

/** Wilder RSI as an aligned series (null during warm-up). */
export function rsiSafe(closes: number[], period = 14): Array<number | null> {
  const gains: Array<number | null> = closes.map((v, i) => (i === 0 ? null : Math.max(0, v - closes[i - 1])));
  const losses: Array<number | null> = closes.map((v, i) => (i === 0 ? null : Math.max(0, closes[i - 1] - v)));
  const avgGain = rma(gains, period);
  const avgLoss = rma(losses, period);
  return closes.map((_, i) => {
    const g = avgGain[i];
    const l = avgLoss[i];
    if (g === null || l === null) return null;
    if (l === 0) return 100;
    return 100 - 100 / (1 + g / l);
  });
}
