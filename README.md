# VoidTrades

Personal AI trading manager and portfolio command centre.

## Current milestone

The Next.js 15 web app is deployed through Vercel. The backend is migrating to Neon Postgres and Neon Managed Better Auth (`@neon/auth`). Account figures and positions on the dashboard remain illustrative until a real MT5 account is connected.

A separate **read-only MT5 bridge** lives in `mt5-bridge/`. It is designed to run on a Windows VPS alongside the MetaTrader 5 terminal. It exposes authenticated account, open-position and symbol snapshots only. It does not place, modify or close trades.

## Run the web app locally

```bash
npm install
npm run dev
```

## Neon

Required server-only environment variables:
- `DATABASE_URL` — Neon Postgres connection string
- `NEON_AUTH_BASE_URL` — Neon Managed Better Auth (`@neon/auth`) URL
- `NEON_AUTH_COOKIE_SECRET` — random secret of at least 32 characters

The database schema contains profiles, strategy profiles, trading instructions, risk policies, broker connection metadata, trade orders, open positions, AI decisions and audit events. User-owned rows reference `neon_auth.user`; application queries must always scope records to the authenticated user.

Never expose database credentials or auth secrets in browser code.

## MT5 bridge

See [mt5-bridge/README.md](./mt5-bridge/README.md) for Windows VPS setup. The bridge must run beside a logged-in MT5 terminal, preferably on a demo account first. Keep it behind HTTPS and a private network or restricted gateway.

Future server-only Vercel environment variables:
- `MT5_BRIDGE_URL`
- `MT5_BRIDGE_TOKEN`

Do not use a `NEXT_PUBLIC_` prefix for bridge credentials. Do not commit the bridge `.env` file.

## Architecture

- **Web:** Next.js App Router, TypeScript, Vercel.
- **Auth and persistence:** Neon Managed Better Auth (`@neon/auth`) + PostgreSQL.
- **Broker connectivity:** Windows VPS, MetaTrader 5 terminal and secured Python bridge.
- **AI orchestration:** Python service for strategy interpretation, market analysis and decision workflows.
- **Safety:** deterministic risk validation, approval workflow, audit trail, emergency stop and explicit live-trading authorization.

## Next milestones

1. Finish Neon authentication and verify account creation/sign-in.
2. Run database and profile bootstrap checks against production.
3. Install and run the MT5 bridge on a Windows VPS with a demo terminal.
4. Connect the bridge to server-side Next.js routes and display real account/position data.
5. Import historical trade history and build the strategy profile.
6. Add market data, multi-timeframe analysis and backtesting.
7. Add paper trading, then approval-based execution; autonomous execution only after risk validation.
