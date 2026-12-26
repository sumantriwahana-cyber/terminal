# Troubleshooting

- **BROKER_UNAVAILABLE / 503 quotes:** MT5 terminal closed/logged out, gateway down, wrong
  `MT5_GATEWAY_URL`/token, or firewall. Check gateway logs; verify `GET /accounts/{id}/status`.
- **Chart empty but quote works:** broker returned no candles for that symbol/timeframe
  (unsupported ⇒ try M1/M5 base) or account is in analysis mode. Status text says UNAVAILABLE.
- **Order REJECTED with rule name:** risk engine veto — read rule (SPREAD_TOO_HIGH,
  DAILY_LOSS_LIMIT, LOT_TOO_SMALL, SL_TOO_CLOSE…). Adjust settings/symbol, don't bypass.
- **Order UNKNOWN:** submission timed out. Do NOT resend. Check Positions (broker truth);
  the same idempotency key replays the same row. Reconcile before new entries on that symbol.
- **EA bridge: WebRequest -1 errors:** add backend URL under Tools→Options→Expert Advisors
  allow-list; use HTTPS URL exactly; check `X-Bridge-Token` matches backend `BRIDGE_TOKEN`.
- **Automation won't start:** account `trading_mode` must be FULL_AUTO/SEMI_AUTO;
  emergency stop must be cleared via Stop→then set mode→Start.
- **Login 401:** wrong password, or 2FA enabled without code. **429:** auth rate limit.
- **DB errors:** run `alembic upgrade head` (PostgreSQL) or delete dev SQLite and restart.
