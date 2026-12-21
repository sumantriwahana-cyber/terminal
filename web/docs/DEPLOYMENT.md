# Deployment

Two supported paths: Docker Compose (recommended) or a bare VPS with Node + PostgreSQL
behind Nginx.

## Docker Compose

```bash
cd web
cp .env.example .env
# set AUTH_SECRET, COOKIE_SECURE=true, APP_URL=https://your-domain, and provider keys
docker compose up -d --build
docker compose exec app npm run db:migrate
docker compose exec app npm run db:seed
```

Services:

| Service | Image | Port | Notes |
| --- | --- | --- | --- |
| `db` | `postgres:16-alpine` | internal 5432 | data in the `pgdata` volume |
| `app` | built from `./Dockerfile` | 3000 | Next.js standalone server, non-root user |

`DATABASE_URL` inside compose points at the `db` service. The app waits for Postgres
health before starting.

To use TimescaleDB instead of vanilla Postgres, replace the `db` image with
`timescale/timescaledb:latest-pg16`; the schema is compatible (it is plain SQL).

## Bare VPS (Ubuntu 22/24)

```bash
# 1. System packages
sudo apt update && sudo apt install -y nodejs npm nginx postgresql git

# 2. Database
sudo -u postgres psql -c "CREATE USER quantum WITH PASSWORD 'strong-password';"
sudo -u postgres psql -c "CREATE DATABASE quantum OWNER quantum;"

# 3. Application
git clone <your-repo> /opt/quantum && cd /opt/quantum/web
npm ci
cp .env.example .env    # DATABASE_URL=postgresql://quantum:...@localhost:5432/quantum
npm run db:migrate
npm run build
npm run db:seed

# 4. Service
sudo tee /etc/systemd/system/quantum.service >/dev/null <<'UNIT'
[Unit]
Description=Quantum AI Trading Terminal
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/quantum/web
EnvironmentFile=/opt/quantum/web/.env
ExecStart=/usr/bin/npm start
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl enable --now quantum
```

### Nginx + TLS

```nginx
server {
  listen 443 ssl http2;
  server_name terminal.example.com;

  ssl_certificate     /etc/letsencrypt/live/terminal.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/terminal.example.com/privkey.pem;

  client_max_body_size 2m;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
  }
}
```

With HTTPS in place set `COOKIE_SECURE=true` and the correct `APP_URL`.

## MT5 gateway

The Python gateway lives in `../backend/mt5_gateway` and must run on a host with a
MetaTrader 5 terminal (Windows or Wine). It is **not** part of the web container.

1. Start the gateway next to the terminal: `python server.py` (see its README).
2. Set `MT5_GATEWAY_URL` and `MT5_GATEWAY_TOKEN` in the web `.env`.
3. Keep `MT5_EXECUTION_MODE=analysis_only` and `MT5_ALLOW_LIVE_EXECUTION=false` unless
   you have completed the validation and audit work described in the checklist.
4. `/api/mt5/status` shows `marketData: true` but `orderExecution: false` — that is the
   honest state of this build.

## Payments

Checkout session creation is not implemented. To activate subscriptions:

- receive provider webhooks at `POST /api/billing/webhook?provider=stripe|xendit|midtrans`
  with a verified signature (`STRIPE_WEBHOOK_SECRET`, `XENDIT_CALLBACK_TOKEN`,
  `MIDTRANS_SERVER_KEY`), or
- set a plan manually from `/admin` (audited).

Set `payments_enabled=true` only after a provider integration and webhook tests exist.

## Operations

- Logs: `docker compose logs -f app` or `journalctl -u quantum -f`.
- Migrations: run `npm run db:migrate` on every deploy (idempotent).
- Backups: `pg_dump` nightly; the SQLite dev file lives in `web/data/` and is ignored by git.
- Rate limits are in-memory: run one app instance, or add a shared Redis-backed limiter
  (see the checklist) before scaling horizontally.
