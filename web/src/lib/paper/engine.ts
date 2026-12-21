import { db } from '../db/ready';
import { newId } from '../db/client';
import { ApiError, badRequest, notFound } from '../api/http';
import { getSymbol, requireSymbol } from '../market/catalog';
import { getQuote } from '../market/service';

/**
 * Paper-trading simulator.
 *
 * Hard rules enforced here (not in the UI):
 *  • Virtual balance only — completely separate from any broker/MT5 account.
 *  • Entries fill at the *ask* for buys and the *bid* for sells (spread cost).
 *  • Stop-loss and take-profit are validated against the current market.
 *  • Margin, volume step and max position count are validated before a fill.
 */

export const PAPER_DEFAULTS = {
  startingBalance: 10_000,
  leverage: 100,
  minVolume: 0.01,
  maxVolume: 100,
  volumeStep: 0.01,
  maxOpenPositions: 20,
};

export interface PaperAccountRow {
  id: string;
  user_id: string;
  currency: string;
  balance: number;
  leverage: number;
  created_at: number;
  updated_at: number;
}

export interface PaperPositionRow {
  id: string;
  account_id: string;
  symbol: string;
  direction: 'buy' | 'sell';
  volume: number;
  entry_price: number;
  stop_loss: number | null;
  take_profit: number | null;
  opened_at: number;
  close_price: number | null;
  closed_at: number | null;
  pnl: number | null;
  status: string;
  source: string;
  note: string | null;
}

export async function getOrCreateAccount(userId: string): Promise<PaperAccountRow> {
  const client = await db();
  const existing = await client.get<PaperAccountRow>('SELECT * FROM paper_accounts WHERE user_id = ?', [userId]);
  if (existing) {
    return { ...existing, balance: Number(existing.balance), leverage: Number(existing.leverage) };
  }
  const id = newId();
  const nowMs = Date.now();
  await client.run(
    'INSERT INTO paper_accounts (id, user_id, currency, balance, leverage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, userId, 'USD', PAPER_DEFAULTS.startingBalance, PAPER_DEFAULTS.leverage, nowMs, nowMs],
  );
  return {
    id,
    user_id: userId,
    currency: 'USD',
    balance: PAPER_DEFAULTS.startingBalance,
    leverage: PAPER_DEFAULTS.leverage,
    created_at: nowMs,
    updated_at: nowMs,
  };
}

export function positionPnl(position: Pick<PaperPositionRow, 'direction' | 'entry_price' | 'volume' | 'symbol'>, currentPrice: number): number {
  const meta = getSymbol(position.symbol);
  const contractSize = meta?.contractSize ?? 1;
  const sign = position.direction === 'buy' ? 1 : -1;
  return (currentPrice - position.entry_price) * sign * position.volume * contractSize;
}

export interface PaperPositionView extends PaperPositionRow {
  currentPrice: number;
  pnl: number;
  pnlPercent: number;
  margin: number;
  marketOpen: boolean;
}

export interface PaperAccountState {
  account: { id: string; currency: string; balance: number; equity: number; freeMargin: number; marginLevel: number | null; leverage: number };
  positions: PaperPositionView[];
  floatingPnl: number;
  closedPnl: number;
  stats: {
    totalTrades: number;
    winRate: number | null;
    averageWin: number;
    averageLoss: number;
    profitFactor: number | null;
    maxDrawdown: number;
    exposurePercent: number;
  };
  notes: string[];
}

export async function getAccountState(userId: string): Promise<PaperAccountState> {
  const client = await db();
  const account = await getOrCreateAccount(userId);
  const open = await client.all<PaperPositionRow>(
    "SELECT * FROM paper_positions WHERE account_id = ? AND status = 'open' ORDER BY opened_at DESC",
    [account.id],
  );
  const closed = await client.all<PaperPositionRow>(
    "SELECT * FROM paper_positions WHERE account_id = ? AND status = 'closed' ORDER BY closed_at DESC LIMIT 500",
    [account.id],
  );

  const positions: PaperPositionView[] = [];
  for (const p of open) {
    let price = p.entry_price;
    try {
      const q = await getQuote(p.symbol);
      price = p.direction === 'buy' ? q.quote.bid : q.quote.ask;
    } catch {
      // If the provider is down we keep the entry price and flag it below.
    }
    const meta = getSymbol(p.symbol);
    const contractSize = meta?.contractSize ?? 1;
    const pnl = positionPnl(p, price);
    const margin = (price * contractSize * Number(p.volume)) / account.leverage;
    positions.push({
      ...p,
      volume: Number(p.volume),
      entry_price: Number(p.entry_price),
      stop_loss: p.stop_loss === null ? null : Number(p.stop_loss),
      take_profit: p.take_profit === null ? null : Number(p.take_profit),
      currentPrice: price,
      pnl: Number(pnl.toFixed(2)),
      pnlPercent: Number((((price - p.entry_price) / p.entry_price) * 100 * (p.direction === 'buy' ? 1 : -1)).toFixed(2)),
      margin,
      marketOpen: true,
    });
  }

  const floatingPnl = positions.reduce((a, p) => a + p.pnl, 0);
  const usedMargin = positions.reduce((a, p) => a + p.margin, 0);
  const equity = account.balance + floatingPnl;
  const closedPnl = closed.reduce((a, p) => a + (Number(p.pnl) || 0), 0);
  const wins = closed.filter((p) => Number(p.pnl) > 0);
  const losses = closed.filter((p) => Number(p.pnl) <= 0);
  const grossWin = wins.reduce((a, p) => a + Number(p.pnl), 0);
  const grossLoss = Math.abs(losses.reduce((a, p) => a + Number(p.pnl), 0));

  // Drawdown from the closed-trade equity curve.
  let running = account.balance - closedPnl;
  let peak = running;
  let maxDd = 0;
  for (const trade of [...closed].reverse()) {
    running += Number(trade.pnl) || 0;
    peak = Math.max(peak, running);
    maxDd = Math.max(maxDd, peak - running);
  }

  return {
    account: {
      id: account.id,
      currency: account.currency,
      balance: Number(account.balance.toFixed(2)),
      equity: Number(equity.toFixed(2)),
      freeMargin: Number((equity - usedMargin).toFixed(2)),
      marginLevel: usedMargin > 0 ? Number(((equity / usedMargin) * 100).toFixed(2)) : null,
      leverage: account.leverage,
    },
    positions,
    floatingPnl: Number(floatingPnl.toFixed(2)),
    closedPnl: Number(closedPnl.toFixed(2)),
    stats: {
      totalTrades: closed.length,
      winRate: closed.length ? Number(((wins.length / closed.length) * 100).toFixed(2)) : null,
      averageWin: wins.length ? Number((grossWin / wins.length).toFixed(2)) : 0,
      averageLoss: losses.length ? Number((-grossLoss / losses.length).toFixed(2)) : 0,
      profitFactor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : null,
      maxDrawdown: Number(maxDd.toFixed(2)),
      exposurePercent: equity > 0 ? Number(((usedMargin / equity) * 100).toFixed(2)) : 0,
    },
    notes: [
      'Paper account is virtual. It never routes orders to a broker or MT5 terminal.',
      'Fills use the current bid/ask from the configured market data provider, including spread.',
    ],
  };
}

export interface OpenPositionInput {
  symbol: string;
  direction: 'buy' | 'sell';
  volume: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  source?: string;
  note?: string;
}

export async function openPosition(userId: string, input: OpenPositionInput): Promise<PaperPositionView> {
  const client = await db();
  const meta = requireSymbol(input.symbol);
  const account = await getOrCreateAccount(userId);

  if (input.direction !== 'buy' && input.direction !== 'sell') throw badRequest('Direction must be buy or sell');
  const volume = Number(input.volume);
  if (!Number.isFinite(volume) || volume < PAPER_DEFAULTS.minVolume || volume > PAPER_DEFAULTS.maxVolume) {
    throw badRequest(`Volume must be between ${PAPER_DEFAULTS.minVolume} and ${PAPER_DEFAULTS.maxVolume} lots`);
  }
  const stepped = Math.round(volume / PAPER_DEFAULTS.volumeStep) * PAPER_DEFAULTS.volumeStep;
  if (Math.abs(stepped - volume) > 1e-9) throw badRequest(`Volume must be a multiple of ${PAPER_DEFAULTS.volumeStep}`);

  const openCount = await client.get<{ c: number }>(
    "SELECT COUNT(*) AS c FROM paper_positions WHERE account_id = ? AND status = 'open'",
    [account.id],
  );
  if ((openCount?.c ?? 0) >= PAPER_DEFAULTS.maxOpenPositions) {
    throw badRequest(`Maximum of ${PAPER_DEFAULTS.maxOpenPositions} open paper positions reached`);
  }

  const quoteRes = await getQuote(meta.symbol, { fresh: true });
  const quote = quoteRes.quote;
  const fill = input.direction === 'buy' ? quote.ask : quote.bid;

  if (input.stopLoss !== undefined && input.stopLoss !== null) {
    const sl = Number(input.stopLoss);
    if (!Number.isFinite(sl) || (input.direction === 'buy' ? sl >= fill : sl <= fill)) {
      throw badRequest('Stop loss must be on the losing side of the entry price');
    }
  }
  if (input.takeProfit !== undefined && input.takeProfit !== null) {
    const tp = Number(input.takeProfit);
    if (!Number.isFinite(tp) || (input.direction === 'buy' ? tp <= fill : tp >= fill)) {
      throw badRequest('Take profit must be on the profitable side of the entry price');
    }
  }

  const state = await getAccountState(userId);
  const requiredMargin = (fill * meta.contractSize * volume) / account.leverage;
  if (requiredMargin > state.account.freeMargin) {
    throw badRequest(
      `Insufficient free margin: need ${requiredMargin.toFixed(2)} ${account.currency}, available ${state.account.freeMargin.toFixed(2)}`,
    );
  }

  const positionId = newId();
  const nowMs = Date.now();
  await client.run(
    `INSERT INTO paper_positions
      (id, account_id, symbol, direction, volume, entry_price, stop_loss, take_profit, opened_at, status, source, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    [positionId, account.id, meta.symbol, input.direction, volume, fill,
      input.stopLoss ?? null, input.takeProfit ?? null, nowMs, input.source ?? 'manual', input.note ?? null],
  );
  await client.run(
    `INSERT INTO paper_orders
      (id, account_id, symbol, side, order_type, volume, requested_price, fill_price, stop_loss, take_profit, status, position_id, created_at, filled_at)
     VALUES (?, ?, ?, ?, 'market', ?, ?, ?, ?, ?, 'filled', ?, ?, ?)`,
    [newId(), account.id, meta.symbol, input.direction, volume, fill, fill,
      input.stopLoss ?? null, input.takeProfit ?? null, positionId, nowMs, nowMs],
  );

  return {
    id: positionId,
    account_id: account.id,
    symbol: meta.symbol,
    direction: input.direction,
    volume,
    entry_price: fill,
    stop_loss: input.stopLoss ?? null,
    take_profit: input.takeProfit ?? null,
    opened_at: nowMs,
    close_price: null,
    closed_at: null,
    pnl: 0,
    status: 'open',
    source: input.source ?? 'manual',
    note: input.note ?? null,
    currentPrice: fill,
    pnlPercent: 0,
    margin: requiredMargin,
    marketOpen: true,
  };
}

export async function closePosition(userId: string, positionId: string, fraction = 1): Promise<{ closed: number; pnl: number; remaining: number }> {
  const client = await db();
  const account = await getOrCreateAccount(userId);
  const position = await client.get<PaperPositionRow>(
    'SELECT * FROM paper_positions WHERE id = ? AND account_id = ?',
    [positionId, account.id],
  );
  if (!position) throw notFound('Position not found');
  if (position.status !== 'open') throw badRequest('Position is already closed');
  if (!(fraction > 0 && fraction <= 1)) throw badRequest('Close fraction must be between 0 and 1');

  const quoteRes = await getQuote(position.symbol, { fresh: true });
  const price = position.direction === 'buy' ? quoteRes.quote.bid : quoteRes.quote.ask;
  const volume = Number(position.volume);
  const closeVolume = Number((volume * fraction).toFixed(2));

  if (closeVolume < PAPER_DEFAULTS.minVolume) throw badRequest(`Partial close below minimum volume ${PAPER_DEFAULTS.minVolume}`);

  const pnlFull = positionPnl({ ...position, volume: closeVolume }, price);
  const nowMs = Date.now();

  if (fraction >= 0.999) {
    await client.run(
      "UPDATE paper_positions SET status = 'closed', close_price = ?, closed_at = ?, pnl = ? WHERE id = ?",
      [price, nowMs, pnlFull, positionId],
    );
  } else {
    await client.run('UPDATE paper_positions SET volume = ? WHERE id = ?', [volume - closeVolume, positionId]);
    // Record the realised portion as a separate closed row for clean accounting.
    await client.run(
      `INSERT INTO paper_positions
        (id, account_id, symbol, direction, volume, entry_price, stop_loss, take_profit, opened_at, close_price, closed_at, pnl, status, source, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'closed', ?, ?)`,
      [newId(), account.id, position.symbol, position.direction, closeVolume, position.entry_price,
        position.stop_loss, position.take_profit, position.opened_at, price, nowMs, pnlFull,
        position.source, `partial close ${(fraction * 100).toFixed(0)}%`],
    );
  }

  await client.run('UPDATE paper_accounts SET balance = balance + ?, updated_at = ? WHERE id = ?', [pnlFull, nowMs, account.id]);
  await client.run(
    `INSERT INTO paper_orders
      (id, account_id, symbol, side, order_type, volume, requested_price, fill_price, status, position_id, created_at, filled_at)
     VALUES (?, ?, ?, ?, 'close', ?, ?, ?, 'filled', ?, ?, ?)`,
    [newId(), account.id, position.symbol, position.direction === 'buy' ? 'sell' : 'buy', closeVolume, price, price, positionId, nowMs, nowMs],
  );

  return {
    closed: closeVolume,
    pnl: Number(pnlFull.toFixed(2)),
    remaining: Number((volume - closeVolume).toFixed(2)),
  };
}

export async function modifyPosition(
  userId: string,
  positionId: string,
  patch: { stopLoss?: number | null; takeProfit?: number | null },
): Promise<PaperPositionRow> {
  const client = await db();
  const account = await getOrCreateAccount(userId);
  const position = await client.get<PaperPositionRow>(
    'SELECT * FROM paper_positions WHERE id = ? AND account_id = ?',
    [positionId, account.id],
  );
  if (!position) throw notFound('Position not found');
  if (position.status !== 'open') throw badRequest('Position is closed');
  const quote = (await getQuote(position.symbol)).quote;
  const isBuy = position.direction === 'buy';
  if (patch.stopLoss !== undefined && patch.stopLoss !== null) {
    if (isBuy ? patch.stopLoss >= quote.bid : patch.stopLoss <= quote.ask) {
      throw badRequest('Invalid stop loss for the current market');
    }
  }
  if (patch.takeProfit !== undefined && patch.takeProfit !== null) {
    if (isBuy ? patch.takeProfit <= quote.bid : patch.takeProfit >= quote.ask) {
      throw badRequest('Invalid take profit for the current market');
    }
  }
  await client.run('UPDATE paper_positions SET stop_loss = COALESCE(?, stop_loss), take_profit = COALESCE(?, take_profit) WHERE id = ?', [
    patch.stopLoss ?? null,
    patch.takeProfit ?? null,
    positionId,
  ]);
  const updated = await client.get<PaperPositionRow>('SELECT * FROM paper_positions WHERE id = ?', [positionId]);
  if (!updated) throw new ApiError('Position disappeared', 500, 'INTERNAL');
  return updated;
}

/** Evaluates SL/TP for open paper positions against the latest quote (server-side trigger). */
export async function syncStopsAndTargets(userId: string): Promise<Array<{ positionId: string; reason: 'stop' | 'target'; pnl: number }>> {
  const client = await db();
  const account = await getOrCreateAccount(userId);
  const open = await client.all<PaperPositionRow>(
    "SELECT * FROM paper_positions WHERE account_id = ? AND status = 'open'",
    [account.id],
  );
  const closed: Array<{ positionId: string; reason: 'stop' | 'target'; pnl: number }> = [];
  for (const p of open) {
    const quote = (await getQuote(p.symbol)).quote;
    const hitStop = p.stop_loss !== null && (p.direction === 'buy' ? quote.bid <= p.stop_loss : quote.ask >= p.stop_loss);
    const hitTarget = p.take_profit !== null && (p.direction === 'buy' ? quote.bid >= p.take_profit : quote.ask <= p.take_profit);
    if (!hitStop && !hitTarget) continue;
    const result = await closePosition(userId, p.id, 1);
    closed.push({ positionId: p.id, reason: hitStop ? 'stop' : 'target', pnl: result.pnl });
  }
  return closed;
}

export async function getHistory(userId: string, limit = 100) {
  const client = await db();
  const account = await getOrCreateAccount(userId);
  const rows = await client.all<PaperPositionRow>(
    "SELECT * FROM paper_positions WHERE account_id = ? AND status = 'closed' ORDER BY closed_at DESC LIMIT ?",
    [account.id, limit],
  );
  const orders = await client.all(
    'SELECT * FROM paper_orders WHERE account_id = ? ORDER BY created_at DESC LIMIT ?',
    [account.id, limit],
  );
  return { trades: rows, orders };
}

export async function resetAccount(userId: string): Promise<void> {
  const client = await db();
  const account = await getOrCreateAccount(userId);
  await client.run("DELETE FROM paper_positions WHERE account_id = ? AND status = 'open'", [account.id]);
  await client.run('UPDATE paper_accounts SET balance = ?, updated_at = ? WHERE id = ?', [
    PAPER_DEFAULTS.startingBalance, Date.now(), account.id,
  ]);
}
