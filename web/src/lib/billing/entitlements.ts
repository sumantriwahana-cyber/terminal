import { hasFeature, limitsOf, planOf, type Feature, type PlanLimits } from './plans';

export type { Feature };

export function featureRequiredMessage(plan: string | null | undefined, feature: Feature): { allowed: boolean; message: string } {
  if (hasFeature(plan, feature)) return { allowed: true, message: 'allowed' };
  const required = requiredPlanFor(feature);
  return {
    allowed: false,
    message: `Your ${planOf(plan).name} plan does not include this feature. Upgrade to ${planOf(required).name} or higher.`,
  };
}

const FEATURE_MIN_PLAN: Record<string, string> = {
  'chart.basic': 'free',
  'indicators.basic': 'free',
  'signals.basic': 'free',
  'ai.rules': 'free',
  'alerts.basic': 'free',
  'chart.advanced': 'basic',
  'indicators.full': 'basic',
  'scanner.basic': 'basic',
  'backtest.basic': 'basic',
  'watchlist.multi': 'basic',
  'workspace.persist': 'basic',
  'chart.multichar': 'pro',
  'signals.advanced': 'pro',
  'ai.llm': 'pro',
  'alerts.advanced': 'pro',
  'scanner.full': 'pro',
  'backtest.advanced': 'pro',
  'paper.trading': 'pro',
  'indicators.custom': 'premium',
  'mt5.gateway': 'premium',
  'admin.console': 'admin',
};

export function requiredPlanFor(feature: Feature): string {
  return FEATURE_MIN_PLAN[feature] ?? 'premium';
}

export function quotaFor(plan: string | null | undefined): PlanLimits {
  return limitsOf(plan);
}

export function checkQuota(
  plan: string | null | undefined,
  kind: 'ai' | 'backtests' | 'alerts' | 'watchlists' | 'charts' | 'indicators',
  current: number,
): { allowed: boolean; limit: number; message: string } {
  const limits = limitsOf(plan);
  const limitMap: Record<string, number> = {
    ai: limits.aiRequestsPerDay,
    backtests: limits.backtestsPerDay,
    alerts: limits.maxActiveAlerts,
    watchlists: limits.maxWatchlists,
    charts: limits.maxCharts,
    indicators: limits.maxIndicatorsPerChart,
  };
  const limit = limitMap[kind];
  if (current >= limit) {
    return {
      allowed: false,
      limit,
      message: `Plan limit reached (${current}/${limit}). Upgrade your membership to increase this limit.`,
    };
  }
  return { allowed: true, limit, message: 'ok' };
}
