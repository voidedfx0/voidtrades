import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { evaluateTradeRisk, finitePositive, type TradeSide, type SymbolSpec } from "@/lib/risk-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: any;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const symbol = typeof body?.symbol === "string" ? body.symbol.trim().toUpperCase() : "";
  const side = typeof body?.side === "string" ? body.side.trim().toUpperCase() : "";
  const entryPrice = Number(body?.entryPrice);
  const stopLoss = Number(body?.stopLoss);
  const takeProfit = body?.takeProfit == null ? null : Number(body.takeProfit);

  if (!symbol || symbol.length > 32 || !["BUY", "SELL"].includes(side) ||
      !Number.isFinite(entryPrice) || !Number.isFinite(stopLoss) ||
      (takeProfit !== null && !Number.isFinite(takeProfit))) {
    return NextResponse.json({ error: "Provide symbol, BUY/SELL side, entryPrice and structural stopLoss. takeProfit is optional." }, { status: 400 });
  }

  try {
    const [account] = await sql`
      SELECT currency, equity::text AS equity, environment, received_at, positions
      FROM public.mt5_account_snapshots
      WHERE user_id = ${user.id}::uuid
      ORDER BY received_at DESC LIMIT 1
    `;
    const [market] = await sql`
      SELECT market_data, received_at
      FROM public.mt5_market_snapshots
      WHERE user_id = ${user.id}::uuid
      ORDER BY received_at DESC LIMIT 1
    `;
    const [policy] = await sql`
      SELECT max_risk_per_trade_pct, max_risk_per_trade_amount,
        max_daily_loss_pct, max_daily_loss_amount, max_drawdown_pct,
        max_open_positions, autonomous_enabled, emergency_stop
      FROM public.risk_policies WHERE user_id = ${user.id}::uuid LIMIT 1
    `;
    const [dealSync] = await sql`
      SELECT synced_at, broker_day_start
      FROM public.mt5_deal_sync WHERE user_id = ${user.id}::uuid LIMIT 1
    `;
    const [dailyPnlRow] = dealSync?.broker_day_start ? await sql`
      SELECT COALESCE(SUM(profit + commission + swap + fee), 0)::text AS net_pnl
      FROM public.mt5_closed_deals
      WHERE user_id = ${user.id}::uuid AND closed_at >= ${dealSync.broker_day_start}
    ` : [null];

    const [positionRow] = await sql`
      SELECT COUNT(*)::int AS count FROM public.open_positions
      WHERE user_id = ${user.id}::uuid AND status = 'open'
    `;

    if (!account || account.environment !== "demo") {
      return NextResponse.json({ error: "A connected Headway demo account is required." }, { status: 409 });
    }
    if (!policy) return NextResponse.json({ error: "Risk policy is not configured." }, { status: 409 });

    const marketAgeSeconds = market?.received_at
      ? (Date.now() - new Date(market.received_at).getTime()) / 1000
      : Number.POSITIVE_INFINITY;
    const marketRows = Array.isArray(market?.market_data) ? market.market_data : [];
    const found = marketRows.find((row: any) => String(row?.symbol || "").toUpperCase() === symbol);
    if (!found) return NextResponse.json({ error: `No MT5 market specification found for ${symbol}.` }, { status: 409 });

    const spec: SymbolSpec = {
      symbol,
      bid: Number(found.bid),
      ask: Number(found.ask),
      tickSize: Number(found.tickSize),
      tickValue: Number(found.tickValue),
      volumeMin: Number(found.volumeMin),
      volumeMax: Number(found.volumeMax),
      volumeStep: Number(found.volumeStep),
      point: finitePositive(found.point) ?? undefined,
      spreadPoints: Number.isFinite(Number(found.spreadPoints)) ? Number(found.spreadPoints) : undefined
    };

    const dealSyncAgeMs = dealSync?.synced_at ? Date.now() - new Date(dealSync.synced_at).getTime() : Number.POSITIVE_INFINITY;
    const dailyLossVerified = Number.isFinite(dealSyncAgeMs) && dealSyncAgeMs >= 0 && dealSyncAgeMs <= 90000 && !!dailyPnlRow;
    const dailyNetPnl = dailyLossVerified ? Number(dailyPnlRow.net_pnl) : null;

    const brokerPositions = Array.isArray(account.positions) ? account.positions : [];
    const openPositions = Math.max(brokerPositions.length, Number(positionRow?.count || 0));
    const result = evaluateTradeRisk({
      equity: Number(account.equity),
      currency: String(account.currency || ""),
      side: side as TradeSide,
      entryPrice,
      stopLoss,
      takeProfit,
      spec,
      policy: {
        maxRiskPct: Number(policy.max_risk_per_trade_pct),
        maxRiskAmount: Number(policy.max_risk_per_trade_amount),
        maxDailyLossPct: Number(policy.max_daily_loss_pct),
        maxDailyLossAmount: Number(policy.max_daily_loss_amount),
        maxDrawdownPct: Number(policy.max_drawdown_pct),
        maxOpenPositions: Number(policy.max_open_positions),
        autonomousEnabled: Boolean(policy.autonomous_enabled),
        emergencyStop: Boolean(policy.emergency_stop)
      },
      openPositions,
      dailyLossVerified,
      dailyNetPnl,
      marketAgeSeconds
    });

    return NextResponse.json({
      ...result,
      marketDataReceivedAt: market?.received_at ?? null,
      marketAgeSeconds: Number.isFinite(marketAgeSeconds) ? Math.max(0, Math.round(marketAgeSeconds)) : null,
      dailyDealSyncAgeSeconds: Number.isFinite(dealSyncAgeMs) ? Math.max(0, Math.round(dealSyncAgeMs / 1000)) : null,
      generatedAt: new Date().toISOString()
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("VoidTrades risk evaluation failed:", error);
    return NextResponse.json({ error: "Risk evaluation failed. No order was sent." }, { status: 500 });
  }
}
