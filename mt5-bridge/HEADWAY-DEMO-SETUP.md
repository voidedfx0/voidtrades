# VoidTrades Headway Demo Connector (MQL5 EA)

This is a **read-only** connector. It sends your logged-in Headway MT5 demo account balance, equity, margin and open positions to your private VoidTrades account every 15 seconds. It cannot place, modify or close trades.

## Install on Windows

1. Open MetaTrader 5 and confirm the Headway **demo** account is logged in.
2. Press **F4** to open MetaEditor.
3. In MetaEditor, choose **File → Open Data Folder** (or in MT5 choose File → Open Data Folder).
4. Open `MQL5/Experts`.
5. Copy `VoidTradesHeadwayDemo.mq5` into that folder, then open it in MetaEditor.
6. In MT5, right-click the EA on Navigator → Expert Advisors → Modify/Properties as needed; in the EA Inputs, paste the private ingest token supplied in this setup.
7. Press **F7** to Compile. The Errors tab should show 0 errors.
8. Back in MT5, open **Tools → Options → Expert Advisors**. Tick **Allow WebRequest for listed URL**, add exactly:
   `https://voidtrades.vercel.app`
9. Drag **VoidTradesHeadwayDemo** from Navigator → Expert Advisors onto any chart. Enable **Algo Trading** if MT5 requires it. This EA does not submit trades.
10. Open the Experts tab. Look for “demo snapshot synced”.

## Safety

- Demo accounts only; the EA refuses accounts MT5 identifies as non-demo.
- It also checks that broker company or server name contains “Headway”.
- It only sends account/position snapshots. There are no trade execution functions.
- Keep the token private. If exposed, rotate `MT5_INGEST_TOKEN` in Vercel and update the EA input.
