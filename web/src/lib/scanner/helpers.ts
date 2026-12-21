export { ema, lastNumber } from '../indicators/math';
import { rsiSafe } from '../analysis/mathBridge';

/** Stable alias so scanner rules can request RSI without pulling in context.ts. */
export function rsiSafeSafe(closes: number[], period = 14): Array<number | null> {
  return rsiSafe(closes, period);
}
