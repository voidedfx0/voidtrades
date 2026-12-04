import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function POST(request: NextRequest) {
  const expected = process.env.MT5_INGEST_TOKEN;
  const ownerId = process.env.MT5_OWNER_USER_ID;
  if (!expected || !ownerId) return NextResponse.json({ ok: false, error: "MT5 ingest is not configured" }, { status: 503 });

  const authorization = request.headers.get("authorization") ?? "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!safeEqual(supplied, expected)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 }); }

  const text = (v: unknown, max = 120) => typeof v === "string" ? v.trim().slice(0, max) : "";
  const finite = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : null;
  const broker = text(body.broker);
  const server = text(body.server, 160);
  const accountLogin = String(body.accountLogin ?? "").replace(/[^0-9]/g, "").slice(0, 24);
  const currency = text(body.currency, 12);
  const environment = text(body.environment, 12).toLowerCase();
  const positions = Array.isArray(body.positions) ? body.positions.slice(0, 100).map((p: any) => ({
    ticket: String(p.ticket ?? "").slice(0, 32), symbol: text(p.symbol, 32), type: text(p.type, 12),
    volume: Number(p.volume) || 0, openPrice: Number(p.openPrice) || 0, profit: Number(p.profit) || 0,
    stopLoss: Number(p.stopLoss) || 0, takeProfit: Number(p.takeProfit) || 0
  })) : null;

  const deals = Array.isArray(body.closedDeals) ? body.closedDeals.slice(0, 500).map((d: any) => ({
    ticket: String(d.ticket ?? "").replace(/[^0-9]/g, "").slice(0, 32),
    positionId: String(d.positionId ?? "").replace(/[^0-9]/g, "").slice(0, 32),
    symbol: text(d.symbol, 32), type: text(d.type, 16).toUpperCase(),
    volume: finite(d.volume), price: finite(d.price), profit: finite(d.profit),
    commission: finite(d.commission), swap: finite(d.swap), fee: finite(d.fee),
    closedAt: finite(d.time)
  })).filter((d: any) => d.ticket && d.symbol && d.closedAt !== null &&
    [d.volume,d.price,d.profit,d.commission,d.swap,d.fee].every((v: any) => v !== null)) : null;

  const timeframes = ["M5", "M15", "H1", "H4"] as const;
  const marketData = Array.isArray(body.marketData) ? body.marketData.slice(0, 8).map((m: any) => {
    const rates: Record<string, any[]> = {};
    for (const tf of timeframes) {
      rates[tf] = Array.isArray(m?.rates?.[tf]) ? m.rates[tf].slice(0, 100).map((c: any) => ({
        time: finite(c.time), open: finite(c.open), high: finite(c.high), low: finite(c.low),
        close: finite(c.close), tickVolume: finite(c.tickVolume)
      })).filter((c: any) => c.time !== null && c.open !== null && c.high !== null && c.low !== null && c.close !== null) : [];
    }
    return {
      symbol: text(m.symbol, 32), time: finite(m.time), bid: finite(m.bid), ask: finite(m.ask),
      spreadPoints: finite(m.spreadPoints), digits: finite(m.digits), point: finite(m.point),
      tickSize: finite(m.tickSize), tickValue: finite(m.tickValue), contractSize: finite(m.contractSize),
      volumeMin: finite(m.volumeMin), volumeMax: finite(m.volumeMax), volumeStep: finite(m.volumeStep),
      stopsLevel: finite(m.stopsLevel), freezeLevel: finite(m.freezeLevel), rates
    };
  }).filter((m: any) => m.symbol && m.bid !== null && m.ask !== null) : [];

  const numericKeys = ["balance", "equity", "margin", "freeMargin"];
  const isHeadway = broker.toLowerCase().includes("headway") || server.toLowerCase().includes("headway");
  if (!broker || !server || !accountLogin || !currency || environment !== "demo" || !isHeadway || !positions ||
      numericKeys.some(k => !Number.isFinite(Number(body[k])))) {
    return NextResponse.json({ ok: false, error: "Only a valid Headway demo account snapshot is accepted" }, { status: 400 });
  }

  await sql`
    INSERT INTO public.mt5_account_snapshots
      (user_id, broker, account_login, server_name, environment, currency, leverage,
       balance, equity, margin, free_margin, margin_level, positions, received_at)
    VALUES
      (${ownerId}::uuid, ${broker}, ${accountLogin}, ${server}, 'demo', ${currency},
       ${Math.max(0, Math.floor(Number(body.leverage) || 0))},
       ${Number(body.balance)}, ${Number(body.equity)}, ${Number(body.margin)},
       ${Number(body.freeMargin)}, ${body.marginLevel == null ? null : Number(body.marginLevel)},
       ${JSON.stringify(positions)}::jsonb, now())
    ON CONFLICT (user_id) DO UPDATE SET
      broker = EXCLUDED.broker, account_login = EXCLUDED.account_login,
      server_name = EXCLUDED.server_name, environment = EXCLUDED.environment,
      currency = EXCLUDED.currency, leverage = EXCLUDED.leverage,
      balance = EXCLUDED.balance, equity = EXCLUDED.equity, margin = EXCLUDED.margin,
      free_margin = EXCLUDED.free_margin, margin_level = EXCLUDED.margin_level,
      positions = EXCLUDED.positions, received_at = now()
  `;

  if (deals) {
    const brokerDayStart = finite(body.brokerDayStart);
    if (brokerDayStart === null) return NextResponse.json({ ok: false, error: "Missing broker day boundary for closed-deal verification." }, { status: 400 });
    const dayStartDate = new Date(brokerDayStart * 1000);
    if (!Number.isFinite(dayStartDate.getTime())) return NextResponse.json({ ok: false, error: "Invalid broker day boundary." }, { status: 400 });
    for (const deal of deals) {
      const closedAt = new Date(deal.closedAt * 1000);
      if (!Number.isFinite(closedAt.getTime())) continue;
      await sql`
        INSERT INTO public.mt5_closed_deals
          (user_id, deal_ticket, position_id, symbol, deal_type, volume, price,
           profit, commission, swap, fee, closed_at, received_at)
        VALUES
          (${ownerId}::uuid, ${deal.ticket}, ${deal.positionId || null}, ${deal.symbol}, ${deal.type},
           ${deal.volume}, ${deal.price}, ${deal.profit}, ${deal.commission}, ${deal.swap},
           ${deal.fee}, ${closedAt.toISOString()}::timestamptz, now())
        ON CONFLICT (user_id, deal_ticket) DO UPDATE SET
          profit = EXCLUDED.profit, commission = EXCLUDED.commission,
          swap = EXCLUDED.swap, fee = EXCLUDED.fee, received_at = now()
      `;
    }
  }

  if (deals) {
    await sql`
      INSERT INTO public.mt5_deal_sync (user_id, synced_at, broker_day_start)
      VALUES (${ownerId}::uuid, now(), ${new Date(finite(body.brokerDayStart)! * 1000).toISOString()}::timestamptz)
      ON CONFLICT (user_id) DO UPDATE SET
        synced_at = now(), broker_day_start = EXCLUDED.broker_day_start
    `;
  }

  if (marketData.length > 0) {
    await sql`
      INSERT INTO public.mt5_market_snapshots (user_id, market_data, received_at)
      VALUES (${ownerId}::uuid, ${JSON.stringify(marketData)}::jsonb, now())
      ON CONFLICT (user_id) DO UPDATE SET
        market_data = EXCLUDED.market_data, received_at = now()
    `;
  }

  return NextResponse.json({
    ok: true,
    receivedAt: new Date().toISOString(),
    positions: positions.length,
    marketSymbols: marketData.length,
    candleCounts: Object.fromEntries(marketData.map((m: any) => [m.symbol, Object.fromEntries(timeframes.map(tf => [tf, m.rates[tf].length]))]))
  });
}
