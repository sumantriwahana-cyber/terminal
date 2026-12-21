# Production readiness checklist

Nothing here is optional. Items marked **blocking** must be resolved before real users
or real money touch the deployment.

## Security — blocking

- [ ] `AUTH_SECRET` is a unique 48-byte random value, not the example string.
- [ ] `COOKIE_SECURE=true` and the app is served over HTTPS only (HSTS at the proxy).
- [ ] `SEED_ADMIN_PASSWORD` changed immediately after the first login.
- [ ] PostgreSQL credentials are unique and not committed; database is not publicly reachable.
- [ ] `NODE_ENV=production` (disables the dev outbox endpoint).
- [ ] Provider/AI/payment keys exist only in server env; verify no `NEXT_PUBLIC_` secret exists.
- [ ] Reverse proxy sets `X-Forwarded-For` so per-IP rate limits are meaningful.
- [ ] Database backups tested by restoring into a scratch instance.

## Correctness — blocking

- [ ] `npm run typecheck`, `npm test`, `npm run test:db`, `npm run build` all pass in CI.
- [ ] `/api/health` reports database `ok` and every configured provider's real status.
- [ ] Market data status labels verified for each configured provider (no SIMULATED data
      presented as live; the UI banner matches the API label).
- [ ] MT5 execution paths remain disabled unless the full validation set below is done.
- [ ] Payment webhooks verified with provider sandbox signatures; checkout stays
      `not_available` until a real provider integration exists.
- [ ] Admin RBAC re-checked: a non-admin token receives 403 on every `/api/admin/*` route.

## Live trading gate — do not skip

- [ ] Per-user MT5 credentials stored encrypted (the table exists; linking UI does not).
- [ ] Order validation: volume step/min/max, stop distance, spread cap, margin check.
- [ ] Emergency stop endpoint and kill switch tested.
- [ ] Execution log persisted and visible to the user.
- [ ] Explicit per-order confirmation in the UI with the account number and mode shown.
- [ ] Documented rollback plan for the gateway.

## Observability

- [ ] Uptime probe on `/api/health` with alerting on `status != ok`.
- [ ] Error tracking wired to the server runtime (Sentry or equivalent).
- [ ] Audit log retention policy defined; admin actions reviewed periodically.
- [ ] Daily usage/quota expectations documented (AI requests, backtests).

## Data & compliance

- [ ] Privacy policy and terms published; account deletion verified end to end.
- [ ] Disclaimer visible: analysis only, no performance guarantees, confidence ≠ probability.
- [ ] Provider licences reviewed for each asset class (forex, metals, indices, crypto, stocks).
- [ ] AI output labelling verified: data status and provider are always shown.

## Known limitations in this build (state them publicly)

- Custom indicator formula builder: not implemented.
- News feed: not implemented.
- Google OAuth: not implemented.
- Email/Telegram/WhatsApp alert delivery: not implemented (in-app + webhook only).
- Multi-chart grid renderer: layout persistence exists, 2–8 chart grid does not.
- Checkout session creation: not implemented; webhooks + admin activation only.
- MT5 order execution: not wired; market data only.
