# VoidTrades

Personal AI trading manager and portfolio command centre.

## Current milestone

The Next.js 15 web app is deployed through Vercel. Supabase authentication and the core database schema are integrated. The dashboard still marks illustrative account figures and positions as preview data until a real MT5 account is connected.

A separate **read-only MT5 bridge** now lives in `mt5-bridge/`. It is designed to run on a Windows VPS alongside the MetaTrader 5 terminal. It exposes authenticated account, open-position and symbol snapshots only. It does not place, modify or close trades.

## Run the web app locally

```bash
npm install
npm run dev
```

## Supabase

The application uses Supabase Auth and PostgreSQL. The core schema includes profiles, strategy profiles, trading instructions, risk policies, broker connection metadata, orders, positions, AI decisions and audit events. Row Level Security is enabled on these tables.

Required Vercel environment variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

Never expose a Supabase service-role key in browser code.

## MT5 bridge

See [mt5-bridge/README.md](./mt5-bridge/README.md) for Windows VPS setup. The bridge must run beside a logged-in MT5 terminal, preferably on a demo account first. Keep it behind HTTPS and a private network or restricted gateway.

Future server-only Vercel environment variables:
- `MT5_BRIDGE_URL`
- `MT5_BRIDGE_TOKEN`

Do not use a `NEXT_PUBLIC_` prefix for bridge credentials. Do not commit the bridge `.env` file.

## Architecture

- **Web:** Next.js App Router, TypeScript, Vercel.
- **Auth and persistence:** Supabase Auth + PostgreSQL with Row Level Security.
- **Broker connectivity:** Windows VPS, MetaTrader 5 terminal and secured Python bridge.
- **AI orchestration:** Python service for strategy interpretation, market analysis and decision workflows.
- **Safety:** deterministic risk validation, approval workflow, audit trail, emergency stop and explicit live-trading authorization.

## Next milestones

1. Install and run the MT5 bridge on a Windows VPS with a demo terminal.
2. Connect the bridge to server-side Next.js routes and display real account/position data.
3. Import historical trade history and build the strategy profile.
4. Add market data, multi-timeframe analysis and backtesting.
5. Add paper trading, then approval-based execution; autonomous execution only after risk validation.
