# Linux VPS — web platform

```bash
cp .env.example .env   # set SECRET_KEY (openssl rand -hex 32), POSTGRES_PASSWORD, tokens
docker compose up -d --build
docker compose exec api alembic upgrade head   # or rely on create_all for dev SQLite
```

Services: `web` (Next.js :3000), `api` (FastAPI :8000), `db` (PostgreSQL 16), `redis`.
Optional TLS: `docker compose --profile tls up -d` with certs in `nginx/certs/`
(edit `server_name` in `nginx/quantum.conf`).

Environment (see `.env.example`): `DATABASE_URL`, `SECRET_KEY`, `MT5_GATEWAY_URL`,
`MT5_GATEWAY_TOKEN`, `BRIDGE_TOKEN`, `CORS_ORIGINS`, `NEXT_PUBLIC_API_URL`
(leave unset to use the same-origin `/backend` proxy).

Backups: `pg_dump` nightly + `.env` vault offline. Logs: `docker compose logs -f api`.
Health: `GET /health`; web build artifact uses Next standalone output.
