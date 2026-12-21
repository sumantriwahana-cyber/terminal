import { describe, expect, it } from 'vitest';
import { hasFeature, limitsOf, planOf, PLANS } from '@/lib/billing/plans';

describe('entitlements', () => {
  it('gates premium features by plan', () => {
    expect(hasFeature('free', 'paper.trading')).toBe(false);
    expect(hasFeature('pro', 'paper.trading')).toBe(true);
    expect(hasFeature('pro', 'indicators.custom')).toBe(false);
    expect(hasFeature('premium', 'indicators.custom')).toBe(true);
    expect(hasFeature('admin', 'mt5.gateway')).toBe(true);
  });

  it('escalates limits monotonically across paid tiers', () => {
    const tiers = ['free', 'basic', 'pro', 'premium'] as const;
    for (let i = 1; i < tiers.length; i += 1) {
      expect(limitsOf(tiers[i]).maxIndicatorsPerChart).toBeGreaterThanOrEqual(limitsOf(tiers[i - 1]).maxIndicatorsPerChart);
      expect(limitsOf(tiers[i]).aiRequestsPerDay).toBeGreaterThanOrEqual(limitsOf(tiers[i - 1]).aiRequestsPerDay);
    }
  });

  it('falls back to free for unknown plans and prices every plan', () => {
    expect(planOf('does-not-exist').id).toBe('free');
    for (const plan of Object.values(PLANS)) {
      expect(plan.priceMonthlyUsd).toBeGreaterThanOrEqual(0);
      expect(plan.features.length).toBeGreaterThan(0);
    }
  });
});
