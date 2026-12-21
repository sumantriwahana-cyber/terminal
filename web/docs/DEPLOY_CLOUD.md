# Cloud deployment (Supabase + Vercel / Docker host)

## 1. Database — provisioned

| Item | Value |
| --- | --- |
| Provider | Supabase |
| Project ref | `lqyajqcuvdkewceagiyo` |
| Region | `ap-southeast-1` (Singapore) |
| Plan | free |
| Schema | 28 tables, migrations `initial_schema`, `harden_public_schema`, `seed_platform` applied |
| Seed | 6 feature flags, 1 announcement, 1 `super_admin` (`admin@quantum.local`) |

The database password was set at creation. Retrieve or rotate it in
**Supabase → Project Settings → Database → Reset database password**, then put it into
`DATABASE_URL` on the host. Never commit the filled value.

### Connection strings

Copy the **exact** pooler hostname and port from
**Supabase → Connect → Connection pooling** (the host looks like
`aws-<n>-ap-southeast-1.pooler.supabase.com`). This build ships with the project ref
`lqyajqcuvdkewceagiyo`, so the URLs are:

| Use case | URL |
| --- | --- |
| Vercel / serverless (transaction pooler) | `postgresql://postgres.lqyajqcuvdkewceagiyo:<pw>@<pooler-host>:6543/postgres` |
| VPS / Docker (session pooler) | `postgresql://postgres.lqyajqcuvdkewceagiyo:<pw>@<pooler-host>:5432/postgres` |
| Direct (IPv6-only on the free plan) | `postgresql://postgres:<pw>@db.lqyajqcuvdkewceagiyo.supabase.co:5432/postgres` |

The direct host is IPv6-only on the free plan, so any host without IPv6 (many VPS
providers, and the Arena sandbox) must use the pooler. Verified: the sandbox cannot
reach the direct host (`ENETUNREACH`), which is why application deployment happens on
the host, not here.

TLS is enabled automatically for `*.supabase.co` hosts. The data layer parses
PostgreSQL `BIGINT` timestamps as numbers, so `new Date(...)` and arithmetic behave the
same as in SQLite.

### Security posture

- Row-level security is enabled on all 28 tables.
- `anon` and `authenticated` have **no** table/sequence/function grants (default
  privileges revoked too), so the Supabase REST/GraphQL surface cannot read user rows or
  password hashes. Only the server-side connection string can reach the data.
- If you later expose PostgREST deliberately, add explicit RLS policies first.

### Re-running migrations elsewhere

```bash
cd web
DATABASE_URL='postgresql://postgres...@...pooler.supabase.com:5432/postgres' \
  npm run db:migrate
DATABASE_URL='…' SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD='…' \
  npm run db:seed
```

Both scripts are idempotent.

## 2. Application — choose one host

### Option A — Vercel (fastest)

1. Import `sumantriwahana-cyber/terminal` in Vercel, set **Root Directory** = `web`.
2. Add environment variables from `web/.env.production.example` (production values;
   `AUTH_SECRET` from `openssl rand -base64 48`, `COOKIE_SECURE=true`).
3. Deploy. `web/vercel.json` pins the Singapore region and 30 s API duration.
4. After the first deploy, verify `https://<domain>/api/health` reports the database as
   `ok` and the pooler target, then sign in and change the seeded administrator password.

CI can deploy automatically once these are configured:

- repository **variables**: `VERCEL_DEPLOY=true`
- repository **secrets**: `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`

Workflow: `.github/workflows/deploy-web.yml`. The same workflow always builds and
pushes a container image to `ghcr.io/<owner>/<repo>/web`; set variable `VPS_DEPLOY=true`
plus secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` and variable `VPS_APP_DIR` to also
roll the Docker host forward over SSH.

### Option B — Docker host / VPS

```bash
git clone https://github.com/sumantriwahana-cyber/terminal && cd terminal/web
cp .env.production.example .env    # fill DATABASE_URL + AUTH_SECRET
docker compose up -d --build      # app + local Postgres
```

If you use the Supabase database instead of the bundled Postgres service, remove the
`db` service and its `depends_on`, keep `DATABASE_URL` pointing at the Supabase pooler,
and set `COOKIE_SECURE=true` behind TLS. Full Nginx/systemd steps: `DEPLOYMENT.md`.

## 3. Post-deploy verification

```bash
curl -s https://<domain>/api/health | jq '.data.status, .data.database, .data.providers[].id'
curl -s -o /dev/null -w '%{http_code}\n' https://<domain>/terminal
```

- [ ] `/api/health` → `status: ok`, database `ok`
- [ ] sign in with the seeded admin, then change the password in `/account`
- [ ] `/terminal` shows a data-status badge (SIMULATED until provider keys are set)
- [ ] `/status` lists the honest implementation matrix
- [ ] `COOKIE_SECURE=true` and HTTPS enforced
- [ ] Supabase table editor confirms RLS is enabled and `anon` has no grants

## 4. What is deliberately not deployed

- MT5 order execution (needs a gateway next to a MetaTrader terminal; analysis-only)
- Payment checkout sessions (verified webhooks + admin activation only)
- Custom indicator builder, news feed, OAuth, email/Telegram alert delivery
  (see `IMPLEMENTATION_STATUS.md`)
