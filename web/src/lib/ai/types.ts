import { z } from 'zod';
import type { DataStatus, MarketDataProviderId, Timeframe } from '@/types/market';

export const scenarioSchema = z.object({
  bias: z.enum(['bullish', 'bearish', 'neutral']),
  condition: z.string().min(3).max(600),
  triggers: z.array(z.string().max(240)).max(5).default([]),
  target: z.string().max(200).optional(),
});

export const aiAnalysisSchema = z.object({
  marketSummary: z.object({
    condition: z.string().min(3).max(600),
    trend: z.string().max(240),
    momentum: z.string().max(240),
    volatility: z.string().max(240),
    structure: z.string().max(240),
    keyLevels: z.array(z.string().max(120)).max(8).default([]),
  }),
  scenarios: z.object({
    bullish: scenarioSchema,
    bearish: scenarioSchema,
    neutral: scenarioSchema,
  }),
  setup: z.object({
    direction: z.enum(['long', 'short', 'none']),
    entryZone: z.string().max(160),
    stopLoss: z.string().max(160),
    takeProfits: z.array(z.string().max(160)).max(3).default([]),
    riskReward: z.string().max(80),
    invalidation: z.string().max(400),
  }),
  rationale: z.object({
    supporting: z.array(z.string().max(300)).max(8).default([]),
    conflicting: z.array(z.string().max(300)).max(8).default([]),
    explanation: z.string().max(1200),
  }),
});

export type AiAnalysisBody = z.infer<typeof aiAnalysisSchema>;

export type AiProviderId = 'rules' | 'openai' | 'anthropic' | 'gemini' | 'local';

export interface AiAnalysisResult extends AiAnalysisBody {
  provider: AiProviderId;
  providerLabel: string;
  model: string | null;
  generatedAt: number;
  symbol: string;
  timeframe: Timeframe;
  dataStatus: DataStatus;
  dataSource: MarketDataProviderId;
  /** Live Data / Delayed Data / Historical Data / Simulated Analysis */
  dataLabel: 'Live Data' | 'Delayed Data' | 'Historical Data' | 'Simulated Analysis';
  engineNote: string;
  disclaimer: string;
  latencyMs: number;
  /** True when the LLM failed and the deterministic engine answered instead. */
  fallbackUsed: boolean;
  warnings: string[];
}

export interface AiProvider {
  id: AiProviderId;
  label: string;
  configured: boolean;
  model: string | null;
  requiresKey: boolean;
  notes: string;
  complete(prompt: PromptPayload, opts?: { timeoutMs?: number }): Promise<{ text: string; model: string }>;
}

export interface PromptPayload {
  system: string;
  user: string;
  jsonSchemaHint: string;
}
