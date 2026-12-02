# VoidTrades

Personal AI trading manager and portfolio command centre.

## Current milestone

The repository is bootstrapped as a Next.js 15 application with a responsive dark trading-terminal UI. The current dashboard intentionally labels all account figures and positions as preview data. No broker is connected and no orders can be placed.

## Run locally

```bash
npm install
npm run dev
```

## Architecture direction

- **Web:** Next.js App Router, TypeScript, responsive client UI.
- **Auth and persistence:** Supabase (to be configured in a later milestone).
- **AI orchestration:** Python service for strategy interpretation, market analysis and decision workflows.
- **Execution:** Dedicated Windows VPS running MetaTrader 5, with a secured Python/MQL5 bridge.
- **Safety:** deterministic risk validation, approval workflow, audit trail, emergency stop and explicit live-trading authorization.

## Environment

Copy `.env.example` to `.env.local` when configuring backend services. Never commit secrets. AI provider keys and MT5 bridge credentials must remain server-side.

## Planned modules

1. MT5 demo connection and account synchronization.
2. Strategy profile builder and historical trade import.
3. Market data and multi-timeframe analysis.
4. Backtesting and paper-trading validation.
5. Approval and autonomous execution modes with hard risk limits.
