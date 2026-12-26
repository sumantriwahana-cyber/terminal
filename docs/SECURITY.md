# Security

- Passwords: Argon2id (passlib). Sessions: short-lived JWT access + hashed, rotating
  refresh tokens stored server-side (`user_sessions`), revocable on logout.
  Optional TOTP 2FA (`totp_enabled`, pyotp) — enable per user after enrollment.
- Broker/gateway secrets: Fernet-encrypted at rest (key derived from `SECRET_KEY`),
  never returned by any API, never logged, never sent in URLs (bridge uses a header).
- Authorization: every account-scoped query is filtered by owning user; admin role gate
  available (`require_admin`). Audit log records login, account, order, risk, automation events.
- Transport: run behind HTTPS (nginx profile). Rate limiting on auth endpoints in-app
  (20/min/IP) — still deploy an edge WAF/limiter for production.
- Trading safety: independent risk engine fail-closed (errors block entries), emergency
  stop, idempotent submissions, UNKNOWN-state reconciliation, DEMO/REAL mode isolation
  in the MT5 gateway, execution kill-switch per account.
- Known gaps (honest): no email verification/password-reset mailer yet, Telegram/email
  alerts NOT IMPLEMENTED, refresh-token reuse detection is basic rotation only.
  Rotate `SECRET_KEY`/gateway tokens if leaked; back up `.env` in a password manager.
