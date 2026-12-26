# User Manual

1. **Register / sign in.** Password ≥10 chars. (2FA: contact admin to enroll TOTP.)
2. **Add a broker account:** alias, broker name, gateway URL of your Windows MT5 host,
   gateway token, DEMO first. Hit *Add + Connect*. Status must read CONNECTED with real
   balance/equity before trading — BROKER_UNAVAILABLE means the gateway/MT5 is down.
3. **Market watch & chart:** pick symbol/timeframe. Prices come from your broker feed;
   if they stop, the panel says UNAVAILABLE instead of freezing fake numbers.
4. **Manual trade:** choose BUY/SELL, volume, SL/TP → Send. The result line shows the
   broker-confirmed status (FILLED + price / REJECTED + reason / UNKNOWN = reconcile).
   The risk engine may block with a rule name (spread, margin, daily loss, …).
5. **Positions:** Close / Modify SL-TP act on the broker; UI updates only after broker
   confirmation and a re-sync. Partial close respects hedging vs netting (netting explained in UI error).
6. **AI analysis:** Run Analysis evaluates the 6 engines on closed candles and explains
   votes. Scores are agreement strength, not profit odds. AI Signal Only = read-only;
   Semi-Auto/FULL_AUTO require setting the account mode explicitly (Accounts → mode select).
7. **Automation:** Start only works in FULL_AUTO/SEMI_AUTO. Pause halts new evaluations.
   Emergency Stop disables entries and requests closes, reporting broker truth
   (CLOSE_CONFIRMED / BROKER_UNAVAILABLE) — it never claims success without confirmation.
8. **Risk:** set risk % (lot auto-sized from tick value/step), daily-loss and drawdown caps.
9. **Analytics:** metrics derive from closed broker deals only.

**Demo acceptance checklist (before REAL money):** connect ✓ live quote ✓ buy ✓ sell ✓
modify SL/TP ✓ partial close ✓ close ✓ cancel pending (EA path) ✓ emergency stop ✓
kill gateway & confirm entries block ✓ reconnect without duplicate orders ✓.
