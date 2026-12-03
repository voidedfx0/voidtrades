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

  return NextResponse.json({ ok: true, receivedAt: new Date().toISOString(), positions: positions.length });
}
