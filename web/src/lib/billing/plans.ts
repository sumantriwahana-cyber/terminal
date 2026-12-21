/**
 * Membership plans and the authoritative entitlement matrix.
 *
 * The frontend uses this for display only. Every premium API route re-checks
 * entitlements on the server (`requireFeature`), so hiding UI is never the
 * security boundary.
 */

export type PlanId = 'free' | 'basic' | 'pro' | 'premium' | 'admin';

export type Feature =
  | 'chart.basic'
  | 'chart.advanced'
  | 'chart.multichar'
  | 'indicators.basic'
  | 'indicators.full'
  | 'indicators.custom'
  | 'scanner.basic'
  | 'scanner.full'
  | 'signals.basic'
  | 'signals.advanced'
  | 'ai.rules'
  | 'ai.llm'
  | 'alerts.basic'
  | 'alerts.advanced'
  | 'backtest.basic'
  | 'backtest.advanced'
  | 'workspace.persist'
  | 'watchlist.multi'
  | 'paper.trading'
  | 'mt5.gateway'
  | 'admin.console';

export interface PlanLimits {
  maxIndicatorsPerChart: number;
  maxCharts: number;
  maxWatchlists: number;
  maxWatchlistSymbols: number;
  maxActiveAlerts: number;
  aiRequestsPerDay: number;
  backtestsPerDay: number;
  scannerSymbols: number;
  layoutSlots: number;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthlyUsd: number;
  priceMonthlyIdr: number;
  features: Feature[];
  limits: PlanLimits;
  trialDays: number;
}

const FREE_LIMITS: PlanLimits = {
  maxIndicatorsPerChart: 3,
  maxCharts: 1,
  maxWatchlists: 1,
  maxWatchlistSymbols: 10,
  maxActiveAlerts: 3,
  aiRequestsPerDay: 5,
  backtestsPerDay: 2,
  scannerSymbols: 10,
  layoutSlots: 1,
};

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: 'Charts, core indicators and the deterministic AI summary.',
    priceMonthlyUsd: 0,
    priceMonthlyIdr: 0,
    features: [
      'chart.basic', 'indicators.basic', 'signals.basic', 'ai.rules', 'alerts.basic',
    ],
    limits: FREE_LIMITS,
    trialDays: 0,
  },
  basic: {
    id: 'basic',
    name: 'Basic',
    tagline: 'More indicators, more watchlists and the basic scanner.',
    priceMonthlyUsd: 19,
    priceMonthlyIdr: 299000,
    features: [
      'chart.basic', 'chart.advanced', 'indicators.basic', 'indicators.full', 'signals.basic',
      'ai.rules', 'alerts.basic', 'scanner.basic', 'backtest.basic', 'watchlist.multi', 'workspace.persist',
    ],
    limits: {
      ...FREE_LIMITS,
      maxIndicatorsPerChart: 8,
      maxWatchlists: 3,
      maxWatchlistSymbols: 40,
      maxActiveAlerts: 15,
      aiRequestsPerDay: 25,
      backtestsPerDay: 10,
      scannerSymbols: 25,
      layoutSlots: 5,
    },
    trialDays: 7,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Full indicator set, multi-chart, advanced scanner and LLM analysis.',
    priceMonthlyUsd: 49,
    priceMonthlyIdr: 749000,
    features: [
      'chart.basic', 'chart.advanced', 'chart.multichar', 'indicators.basic', 'indicators.full',
      'signals.basic', 'signals.advanced', 'ai.rules', 'ai.llm', 'alerts.basic', 'alerts.advanced',
      'scanner.basic', 'scanner.full', 'backtest.basic', 'backtest.advanced', 'workspace.persist',
      'watchlist.multi', 'paper.trading',
    ],
    limits: {
      ...FREE_LIMITS,
      maxIndicatorsPerChart: 20,
      maxCharts: 4,
      maxWatchlists: 10,
      maxWatchlistSymbols: 120,
      maxActiveAlerts: 60,
      aiRequestsPerDay: 150,
      backtestsPerDay: 50,
      scannerSymbols: 80,
      layoutSlots: 20,
    },
    trialDays: 7,
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    tagline: 'Unlimited workspaces, custom indicators, MT5 gateway and full AI.',
    priceMonthlyUsd: 99,
    priceMonthlyIdr: 1499000,
    features: [
      'chart.basic', 'chart.advanced', 'chart.multichar', 'indicators.basic', 'indicators.full',
      'indicators.custom', 'signals.basic', 'signals.advanced', 'ai.rules', 'ai.llm',
      'alerts.basic', 'alerts.advanced', 'scanner.basic', 'scanner.full', 'backtest.basic',
      'backtest.advanced', 'workspace.persist', 'watchlist.multi', 'paper.trading', 'mt5.gateway',
    ],
    limits: {
      ...FREE_LIMITS,
      maxIndicatorsPerChart: 40,
      maxCharts: 8,
      maxWatchlists: 25,
      maxWatchlistSymbols: 400,
      maxActiveAlerts: 250,
      aiRequestsPerDay: 1000,
      backtestsPerDay: 500,
      scannerSymbols: 200,
      layoutSlots: 100,
    },
    trialDays: 7,
  },
  admin: {
    id: 'admin',
    name: 'Admin',
    tagline: 'Platform administration and unlimited research tools.',
    priceMonthlyUsd: 0,
    priceMonthlyIdr: 0,
    features: [
      'chart.basic', 'chart.advanced', 'chart.multichar', 'indicators.basic', 'indicators.full',
      'indicators.custom', 'signals.basic', 'signals.advanced', 'ai.rules', 'ai.llm',
      'alerts.basic', 'alerts.advanced', 'scanner.basic', 'scanner.full', 'backtest.basic',
      'backtest.advanced', 'workspace.persist', 'watchlist.multi', 'paper.trading', 'mt5.gateway',
      'admin.console',
    ],
    limits: {
      maxIndicatorsPerChart: 100,
      maxCharts: 8,
      maxWatchlists: 100,
      maxWatchlistSymbols: 1000,
      maxActiveAlerts: 1000,
      aiRequestsPerDay: 5000,
      backtestsPerDay: 5000,
      scannerSymbols: 400,
      layoutSlots: 500,
    },
    trialDays: 0,
  },
};

export const PLAN_ORDER: PlanId[] = ['free', 'basic', 'pro', 'premium'];

export function planOf(plan: string | null | undefined): PlanDefinition {
  if (plan && plan in PLANS) return PLANS[plan as PlanId];
  return PLANS.free;
}

export function hasFeature(plan: string | null | undefined, feature: Feature): boolean {
  return planOf(plan).features.includes(feature);
}

export function limitsOf(plan: string | null | undefined): PlanLimits {
  return planOf(plan).limits;
}

/** Roles that always bypass plan limits. */
export const STAFF_ROLES = ['admin', 'super_admin', 'support'] as const;
export type UserRole = 'member' | 'premium_member' | 'support' | 'admin' | 'super_admin';

export function isStaff(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin' || role === 'support';
}

export function planForNewUser(): PlanId {
  return 'free';
}

export const PLAN_COMPARISON: Array<{ feature: string; availability: Record<PlanId, boolean> }> = [
  { feature: 'Candlestick charting & 20+ timeframes', availability: { free: true, basic: true, pro: true, premium: true, admin: true } },
  { feature: 'Core indicators (SMA/EMA/RSI/MACD/BB/ATR/Volume)', availability: { free: true, basic: true, pro: true, premium: true, admin: true } },
  { feature: 'Full indicator library (80+ indicators)', availability: { free: false, basic: true, pro: true, premium: true, admin: true } },
  { feature: 'Deterministic AI market summary', availability: { free: true, basic: true, pro: true, premium: true, admin: true } },
  { feature: 'LLM market analysis (bring your own key)', availability: { free: false, basic: false, pro: true, premium: true, admin: true } },
  { feature: 'Multi-chart workspace (2–8 charts)', availability: { free: false, basic: false, pro: true, premium: true, admin: true } },
  { feature: 'Market scanner across symbols', availability: { free: false, basic: true, pro: true, premium: true, admin: true } },
  { feature: 'Strategy tester', availability: { free: false, basic: true, pro: true, premium: true, admin: true } },
  { feature: 'Walk-forward & Monte Carlo', availability: { free: false, basic: false, pro: true, premium: true, admin: true } },
  { feature: 'Paper trading simulator', availability: { free: false, basic: false, pro: true, premium: true, admin: true } },
  { feature: 'Custom indicator formula builder', availability: { free: false, basic: false, pro: false, premium: true, admin: true } },
  { feature: 'MT5 gateway connection', availability: { free: false, basic: false, pro: false, premium: true, admin: true } },
];
