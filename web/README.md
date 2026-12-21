# Web terminal

Next.js 15 application serving both the terminal UI and the REST API.

```bash
npm install
cp .env.example .env     # AUTH_SECRET is mandatory
npm run db:migrate
npm run db:seed
npm run dev              # 0.0.0.0:3000
```

Production:

```bash
npm run build && npm start
# or: docker compose up -d --build
```

Key routes: `/` landing, `/terminal` workspace, `/pricing`, `/account`, `/admin`,
`/status` (implementation matrix), `/docs` (in-app reference), `/login`, `/register`.

Scripts: `dev`, `build`, `start`, `typecheck`, `test`, `test:db`, `db:migrate`,
`db:seed`, `db:reset`.

Implementation notes live in `docs/`; the API envelope is `{ ok, data | error }`.
Data status is reported on every market response — synthetic feeds are always labelled
`SIMULATED` and never presented as live prices.
