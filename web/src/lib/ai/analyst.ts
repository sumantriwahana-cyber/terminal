import { z } from 'zod';
import type { DataStatus, MarketSnapshot } from '@/types/market';
import type { MarketContext } from '../analysis/context';
import type { SignalResult } from '../signals/engine';
import { aiAnalysisSchema, type AiAnalysisBody, type AiAnalysisResult, type AiProviderId } from './types';
import { AI_PROVIDERS } from './providers';

const DISCLAIMER =
  'AI-assisted analysis of structured market data. It is not financial advice, guarantees no outcome, and can be wrong. Always verify price levels on your chart and manage risk independently.';

export function dataLabel(status: DataStatus): AiAnalysisResult['dataLabel'] {
  switch (status) {
    case 'LIVE': return 'Live Data';
    case 'DELAYED':
    case 'CACHED': return 'Delayed Data';
    case 'SIMULATED': return 'Simulated Analysis';
    default: return 'Historical Data';
  }
}

/** Structured, auditable input — the only thing the model is allowed to reason over. */
export function buildStructuredInput(snapshot: MarketSnapshot, ctx: MarketContext, signal: SignalResult) {
  const round = (v: number | null, digits = 5) => (v === null || !Number.isFinite(v) ? null : Number(v.toFixed(digits)));
  return {
    instrument: {
      symbol: snapshot.symbol.symbol,
      name: snapshot.symbol.name,
      assetClass: snapshot.symbol.assetClass,
      exchange: snapshot.symbol.exchange,
      session: snapshot.symbol.session,
      digits: snapshot.symbol.digits,
    },
    dataQuality: {
      status: snapshot.status,
      source: snapshot.source,
      timeframe: snapshot.timeframe,
      candles: snapshot.candles.length,
      generatedAt: new Date(snapshot.generatedAt).toISOString(),
      warnings: snapshot.warnings,
    },
    quote: {
      bid: round(snapshot.quote.bid),
      ask: round(snapshot.quote.ask),
      last: round(snapshot.quote.last),
      spread: round(snapshot.quote.spread),
      changePercent: round(snapshot.quote.changePercent, 3),
      dayHigh: round(snapshot.quote.high),
      dayLow: round(snapshot.quote.low),
      quoteStatus: snapshot.quote.status,
    },
    trend: {
      classification: ctx.trend.label,
      ema20: round(ctx.trend.ema20),
      ema50: round(ctx.trend.ema50),
      ema200: round(ctx.trend.ema200),
      stackBullish: ctx.trend.emaStackBullish,
      stackBearish: ctx.trend.emaStackBearish,
      ema20SlopeAtr: round(ctx.trend.slopeAtr, 3),
      supertrendDirection: ctx.supertrend.direction,
      adx: round(ctx.adx.adx, 2),
      plusDI: round(ctx.adx.plusDI, 2),
      minusDI: round(ctx.adx.minusDI, 2),
    },
    momentum: {
      rsi14: round(ctx.momentum.rsi, 2),
      macd: round(ctx.momentum.macd, 6),
      macdSignal: round(ctx.momentum.macdSignal, 6),
      macdHistogram: round(ctx.momentum.macdHistogram, 6),
      stochK: round(ctx.momentum.stochK, 2),
      stochD: round(ctx.momentum.stochD, 2),
    },
    volatility: {
      atr14: round(ctx.volatility.atr),
      atrPercent: round(ctx.volatility.atrPercent, 3),
      bollingerUpper: round(ctx.volatility.bbUpper),
      bollingerLower: round(ctx.volatility.bbLower),
      bollingerWidthPercent: round(ctx.volatility.bbWidthPercent, 3),
      historicalVolPercent: round(ctx.volatility.historicalVolPercent, 2),
    },
    structure: {
      bias: ctx.structure.bias,
      bos: ctx.structure.bos,
      choch: ctx.structure.choch,
      lastSwingHigh: round(ctx.structure.lastSwingHigh),
      lastSwingLow: round(ctx.structure.lastSwingLow),
      swings: ctx.structure.swings.map((s) => ({ kind: s.kind, price: round(s.price), time: new Date(s.time * 1000).toISOString() })),
    },
    levels: {
      supports: ctx.levels.supports.map((p) => round(p)),
      resistances: ctx.levels.resistances.map((p) => round(p)),
      nearestSupport: round(ctx.levels.nearestSupport),
      nearestResistance: round(ctx.levels.nearestResistance),
      volumePointOfControl: round(ctx.volumeProfile.poc),
      valueAreaHigh: round(ctx.volumeProfile.valueAreaHigh),
      valueAreaLow: round(ctx.volumeProfile.valueAreaLow),
    },
    volume: {
      last: ctx.volume.last,
      average20: round(ctx.volume.average20, 2),
      relative: round(ctx.volume.relative, 3),
      obvSlope: round(ctx.volume.obvSlope, 4),
    },
    higherTimeframes: Object.fromEntries(
      Object.entries(ctx.higher).map(([tf, h]) => [
        tf,
        { trend: h.trend.label, rsi: round(h.rsi, 2), lastClose: round(h.lastClose) },
      ]),
    ),
    patterns: ctx.patterns,
    engineSignal: {
      action: signal.action,
      confluenceScore: signal.score,
      confluenceConfidence: signal.confidence,
      supporting: signal.supporting,
      contradicting: signal.contradicting,
      setup: {
        direction: signal.setup.direction,
        entryLow: round(signal.setup.entryLow),
        entryHigh: round(signal.setup.entryHigh),
        stopLoss: round(signal.setup.stopLoss),
        targets: signal.setup.targets.map((t) => ({ label: t.label, price: round(t.price), r: t.rMultiple })),
      },
    },
  };
}

const JSON_HINT = `Return ONLY a JSON object with exactly this shape (no markdown, no prose):
{
  "marketSummary": { "condition": string, "trend": string, "momentum": string, "volatility": string, "structure": string, "keyLevels": string[] },
  "scenarios": {
    "bullish": { "bias": "bullish", "condition": string, "triggers": string[], "target": string },
    "bearish": { "bias": "bearish", "condition": string, "triggers": string[], "target": string },
    "neutral": { "bias": "neutral", "condition": string, "triggers": string[], "target": string }
  },
  "setup": { "direction": "long" | "short" | "none", "entryZone": string, "stopLoss": string, "takeProfits": string[], "riskReward": string, "invalidation": string },
  "rationale": { "supporting": string[], "conflicting": string[], "explanation": string }
}`;

const SYSTEM_PROMPT = `You are the analysis module of a professional trading terminal.
Rules you must obey:
1. Use ONLY the numeric market data provided in the JSON input. Never invent prices, news, fundamentals or indicator values.
2. If a value is null or missing, say it is unavailable instead of guessing.
3. Reference concrete levels from the input (support/resistance, ATR-based stops, swing highs/lows).
4. Describe the bullish, bearish and neutral scenario even when you lean one way.
5. Never promise profit, accuracy or win rates. No financial advice framing.
6. Be concise and factual. Keep every string under 60 words.
7. Output valid JSON only.`;

function buildUserPrompt(input: unknown, dataLabelText: string): string {
  return `Data quality label for this snapshot: ${dataLabelText}.
Structured market snapshot (all numbers come from the data provider):
${JSON.stringify(input, null, 2)}`;
}

// ── Deterministic analysis engine (always available) ─────────────────────────
function rulesAnalysis(
  snapshot: MarketSnapshot,
  ctx: MarketContext,
  signal: SignalResult,
): AiAnalysisBody {
  const price = ctx.lastClose;
  const atr = ctx.volatility.atr ?? Math.abs(price) * 0.002;
  const digits = snapshot.symbol.digits;
  const fmt = (v: number | null) => (v === null ? 'n/a' : v.toFixed(digits));
  const support = ctx.levels.nearestSupport;
  const resistance = ctx.levels.nearestResistance;

  const condition = [
    `${snapshot.symbol.name} (${snapshot.symbol.symbol}) on ${snapshot.timeframe} is in a ${ctx.trend.label} structure`,
    ctx.structure.choch ? `with a ${ctx.structure.choch} change of character` : ctx.structure.bos ? `with a ${ctx.structure.bos} break of structure` : 'without a fresh structural break',
    ctx.adx.adx !== null ? `ADX ${ctx.adx.adx.toFixed(1)}` : null,
  ].filter(Boolean).join(' ');

  const trendText = ctx.trend.emaStackBullish
    ? `EMAs stacked bullish (20 > 50 > 200); EMA20 slope ${(ctx.trend.slopeAtr ?? 0) >= 0 ? 'rising' : 'falling'}.`
    : ctx.trend.emaStackBearish
      ? 'EMAs stacked bearish (20 < 50 < 200); rallies are counter-trend until the stack repairs.'
      : 'EMAs are mixed — treat directional conviction as low.';

  const momentumText = ctx.momentum.rsi === null
    ? 'RSI unavailable.'
    : `RSI ${ctx.momentum.rsi.toFixed(1)} (${ctx.momentum.rsi > 50 ? 'upper half' : 'lower half'}), MACD histogram ${
        (ctx.momentum.macdHistogram ?? 0) >= 0 ? 'positive' : 'negative'
      }, Stoch %K ${fmt(ctx.momentum.stochK)}.`;

  const volatilityText = ctx.volatility.atrPercent === null
    ? 'ATR unavailable.'
    : `ATR ${fmt(ctx.volatility.atr)} ≈ ${ctx.volatility.atrPercent.toFixed(2)}% of price (${ctx.volatility.atrExpanding ? 'expanding' : 'stable/contracting'}); Bollinger width ${(ctx.volatility.bbWidthPercent ?? 0).toFixed(2)}%.`;

  const structureText = ctx.structure.choch
    ? `CHoCH ${ctx.structure.choch}; last swing high ${fmt(ctx.structure.lastSwingHigh)}, swing low ${fmt(ctx.structure.lastSwingLow)}.`
    : ctx.structure.bias === 1
      ? 'Higher highs and higher lows intact.'
      : ctx.structure.bias === -1
        ? 'Lower highs and lower lows intact.'
        : 'No clean HH/HL or LH/LL sequence.';

  const keyLevels = [
    support !== null ? `Support ${fmt(support)}` : null,
    resistance !== null ? `Resistance ${fmt(resistance)}` : null,
    ctx.volumeProfile.poc !== null ? `POC ${fmt(ctx.volumeProfile.poc)}` : null,
    `Day range ${fmt(snapshot.quote.low)} – ${fmt(snapshot.quote.high)}`,
  ].filter((v): v is string => Boolean(v));

  const longTarget = resistance !== null && resistance > price ? resistance : price + atr * 2;
  const shortTarget = support !== null && support < price ? support : price - atr * 2;

  return {
    marketSummary: {
      condition,
      trend: trendText,
      momentum: momentumText,
      volatility: volatilityText,
      structure: structureText,
      keyLevels,
    },
    scenarios: {
      bullish: {
        bias: 'bullish',
        condition: `A close above ${fmt(resistance)} with volume expansion and RSI back above 55 would confirm continuation.`,
        triggers: [`Break and hold above ${fmt(resistance)}`, 'MACD histogram turning positive', 'Volume above the 20-bar average'],
        target: `Upside reference ${fmt(longTarget)}, then ${fmt(longTarget + atr * 2)} (2×ATR extension).`,
      },
      bearish: {
        bias: 'bearish',
        condition: `A close below ${fmt(support)} would break the current support shelf and favour the downside.`,
        triggers: [`Close below ${fmt(support)}`, 'ADX turning up with −DI dominance', ctx.structure.bias === 1 ? 'CHoCH to the downside' : 'Failed push into resistance'],
        target: `Downside reference ${fmt(shortTarget)}, then ${fmt(shortTarget - atr * 2)}.`,
      },
      neutral: {
        bias: 'neutral',
        condition: `While price stays between ${fmt(support)} and ${fmt(resistance)} with ADX below 20, expect range rotation rather than trend.`,
        triggers: ['ADX under 20', 'Bollinger width contracting', 'Alternating candles around the EMAs'],
        target: 'Range scalp references: mid-range mean and the levels themselves.',
      },
    },
    setup: {
      direction: signal.setup.direction,
      entryZone: signal.setup.entryLow !== null && signal.setup.entryHigh !== null
        ? `${fmt(signal.setup.entryLow)} – ${fmt(signal.setup.entryHigh)}`
        : 'No qualifying setup on the current bar',
      stopLoss: fmt(signal.setup.stopLoss),
      takeProfits: signal.setup.targets.map((t) => `${t.label}: ${fmt(t.price)}`),
      riskReward: signal.setup.riskReward !== null ? `${signal.setup.riskReward.toFixed(1)} : 1 (to final target)` : 'n/a',
      invalidation: signal.setup.invalidation ?? 'Setup invalidates on a structural break against the bias.',
    },
    rationale: {
      supporting: signal.supporting.slice(0, 6),
      conflicting: signal.contradicting.slice(0, 6),
      explanation: `The engine's weighted confluence score is ${signal.score.toFixed(1)} (${signal.action}) with a ${signal.confidence}/100 confluence rating — a measure of factor agreement, not a probability of profit. ${
        signal.contradicting.length ? 'Counter-evidence is listed above and should be respected.' : 'No conflicting factors were detected, which itself is unusual and should be re-checked.'
      }`,
    },
  };
}

function parseJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Model response contained no JSON object');
  return JSON.parse(trimmed.slice(start, end + 1));
}

export interface AnalyzeOptions {
  snapshot: MarketSnapshot;
  context: MarketContext;
  signal: SignalResult;
  providerId?: AiProviderId;
  timeoutMs?: number;
}

export async function analyzeMarket(opts: AnalyzeOptions): Promise<AiAnalysisResult> {
  const requested = (opts.providerId ?? (process.env.AI_DEFAULT_PROVIDER as AiProviderId) ?? 'rules') as AiProviderId;
  const label = dataLabel(opts.snapshot.status);
  const started = Date.now();
  const structuredInput = buildStructuredInput(opts.snapshot, opts.context, opts.signal);
  const warnings: string[] = [];

  const finish = (
    body: AiAnalysisBody,
    meta: { provider: AiProviderId; providerLabel: string; model: string | null; engineNote: string; fallbackUsed: boolean },
  ): AiAnalysisResult => ({
    ...body,
    ...meta,
    generatedAt: Date.now(),
    symbol: opts.snapshot.symbol.symbol,
    timeframe: opts.snapshot.timeframe,
    dataStatus: opts.snapshot.status,
    dataSource: opts.snapshot.source,
    dataLabel: label,
    disclaimer: DISCLAIMER,
    latencyMs: Date.now() - started,
    warnings,
  });

  if (requested === 'rules') {
    return finish(rulesAnalysis(opts.snapshot, opts.context, opts.signal), {
      provider: 'rules',
      providerLabel: 'Deterministic analysis engine',
      model: null,
      engineNote:
        'Generated locally from the structured snapshot with fixed rules — reproducible, no external API calls, no invented data.',
      fallbackUsed: false,
    });
  }

  const provider = AI_PROVIDERS[requested as keyof typeof AI_PROVIDERS];
  if (!provider) {
    warnings.push(`Unknown AI provider "${requested}" — using the deterministic engine.`);
    return finish(rulesAnalysis(opts.snapshot, opts.context, opts.signal), {
      provider: 'rules', providerLabel: 'Deterministic analysis engine', model: null,
      engineNote: 'Fallback: unknown provider configured.', fallbackUsed: true,
    });
  }

  if (!provider.configured) {
    warnings.push(`${provider.label} is not configured (missing API key) — using the deterministic engine.`);
    return finish(rulesAnalysis(opts.snapshot, opts.context, opts.signal), {
      provider: 'rules', providerLabel: 'Deterministic analysis engine', model: null,
      engineNote: `Fallback: ${provider.label} requires an API key that is not set on the server.`,
      fallbackUsed: true,
    });
  }

  try {
    const { text, model } = await provider.complete(
      {
        system: SYSTEM_PROMPT,
        user: buildUserPrompt(structuredInput, label),
        jsonSchemaHint: JSON_HINT,
      },
      { timeoutMs: opts.timeoutMs },
    );
    const parsed = aiAnalysisSchema.safeParse(parseJson(text));
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      warnings.push(`Model output failed validation (${issues}) — using the deterministic engine.`);
      return finish(rulesAnalysis(opts.snapshot, opts.context, opts.signal), {
        provider: 'rules', providerLabel: 'Deterministic analysis engine', model: null,
        engineNote: 'Fallback: LLM response did not match the required JSON contract.', fallbackUsed: true,
      });
    }
    return finish(parsed.data, {
      provider: provider.id,
      providerLabel: provider.label,
      model,
      engineNote: `LLM analysis constrained to the structured snapshot (${label}). Prompt never exposes credentials.`,
      fallbackUsed: false,
    });
  } catch (err) {
    warnings.push(`${provider.label} failed: ${err instanceof Error ? err.message : 'unknown error'} — using the deterministic engine.`);
    return finish(rulesAnalysis(opts.snapshot, opts.context, opts.signal), {
      provider: 'rules', providerLabel: 'Deterministic analysis engine', model: null,
      engineNote: 'Fallback: LLM call failed or timed out.', fallbackUsed: true,
    });
  }
}

export { aiAnalysisSchema };
export type { AiAnalysisBody, AiAnalysisResult };
export const AIJSONSchema = z.object({});
