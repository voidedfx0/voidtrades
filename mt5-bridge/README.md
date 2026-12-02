# VoidTrades MT5 Bridge (read-only milestone)

This service runs on a **Windows machine/VPS with the MetaTrader 5 desktop terminal installed and logged into an MT5 DEMO account**. It is not deployed to Vercel. Vercel hosts the web app; the bridge runs beside the MT5 terminal.

## Safety scope

This milestone exposes only:
- `GET /health` — public liveness check; no account data.
- `GET /v1/mt5/account` — authenticated account snapshot.
- `GET /v1/mt5/positions` — authenticated open positions.
- `GET /v1/mt5/symbols` — authenticated visible symbols.

There is deliberately **no order placement, modification or close endpoint** in this service. Do not add live execution until demo testing, deterministic risk checks, audit logging and explicit authorization are implemented.

## Windows VPS setup

1. Install MetaTrader 5 from your broker and sign into a DEMO account in the terminal.
2. Install 64-bit Python supported by the MetaTrader5 package.
3. In PowerShell:

```powershell
cd mt5-bridge
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

4. Edit `.env`. Set `VOIDTRADES_BRIDGE_TOKEN` to a randomly generated secret of at least 32 characters. Never commit or paste it into chat. Optionally set `MT5_TERMINAL_PATH` if needed.
5. Keep the MT5 terminal open and logged into the demo account.
6. Run locally first:

```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8787
```

7. Check `http://127.0.0.1:8787/health`. Authenticated account requests require an Authorization header: `Bearer YOUR_TOKEN`.

## Network deployment

Keep the service bound to localhost behind a TLS reverse proxy or private network. Do not expose port 8787 directly to the public internet. Restrict inbound traffic at the VPS firewall, use HTTPS, rotate the bearer token if exposed, and never log authorization headers. A production connection should use a private tunnel/VPN or a tightly restricted gateway.

## Vercel server-side environment

Once the bridge has a reachable HTTPS endpoint, configure these server-only variables in Vercel (do not prefix them with `NEXT_PUBLIC_`):
- `MT5_BRIDGE_URL` — base HTTPS URL for the bridge.
- `MT5_BRIDGE_TOKEN` — the same secret configured on the VPS.

The web app must call the bridge from server-side routes only. Never send the token to browser code.

## Current limitations

- Windows + installed MT5 terminal required.
- No account credentials are stored in this repository or Supabase.
- No market data history, chart candles, order execution or trade management yet.
- A healthy HTTP bridge does not prove the broker account is connected; verify the authenticated account endpoint.
