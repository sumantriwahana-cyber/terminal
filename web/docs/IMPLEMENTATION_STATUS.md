# Implementation status

The single source of truth for what exists. The `/status` page mirrors this matrix.

| Area | Capability | State | Notes |
| --- | --- | --- | --- |
| Chart | Candles, OHLC bars, line, area, baseline | implemented | lightweight-charts v5 series |
| Chart | Heikin Ashi, Renko, range bars, line break | implemented | client transforms over provider OHLCV |
| Chart | Hollow candles, Kagi, point & figure | not implemented | disabled in the chart-type menu |
| Chart | 12 drawing tools | implemented | persisted per symbol/timeframe for signed-in users |
| Chart | Ellipse/brush tools | not implemented | rendered disabled |
| Chart | Multi-chart grid (2–8) | partial | layout save/load API; single-chart workspace |
| Indicators | Registry with MT5 equivalents | implemented | shared math across chart/signals/scanner/backtest |
| Indicators | Custom formula builder | not implemented | no JS evaluation anywhere |
| Signals | Confluence engine with setup/R:R | implemented | confidence is agreement, not probability |
| Scanner | Multi-symbol/multi-timeframe | implemented | plan-limited |
| AI | Deterministic analyst | implemented | labelled with data status |
| AI | LLM providers | partial | adapters exist; needs keys and Pro plan |
| Backtest | Metrics, trades, equity, walk-forward, Monte Carlo | implemented | advanced modes gated to Pro+ |
| Trading | Paper trading | implemented | virtual balance, margin, SL/TP validation |
| Trading | MT5 market data | partial | needs gateway URL + token |
| Trading | MT5 order execution | gated | not wired; analysis-only default |
| Alerts | In-app + signed webhook | implemented | webhook needs `WEBHOOK_SIGNING_SECRET` |
| Alerts | Email/Telegram/WhatsApp delivery | not implemented | channel status is reported honestly |
| Accounts | JWT access + rotating refresh, CSRF | implemented | httpOnly cookies, per-device sessions |
| Accounts | Google OAuth | not implemented | email/password only |
| Billing | Plans, entitlements, admin activation | implemented | enforced server-side |
| Billing | Checkout sessions | not implemented | verified webhooks only |
| Admin | Users, flags, audit, announcements, payments | implemented | RBAC with super-admin separation |
| News | News feed | not implemented | honest empty state in the sidebar |
| Workspace | Watchlists, layouts, drawings, journal | implemented | per-user, server-persisted |
