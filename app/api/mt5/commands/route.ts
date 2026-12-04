import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorized(request: NextRequest) {
  const expected = process.env.MT5_INGEST_TOKEN || "";
  const ownerId = process.env.MT5_OWNER_USER_ID || "";
  const supplied = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!expected || !ownerId || supplied.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return diff === 0;
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ownerId = process.env.MT5_OWNER_USER_ID!;
  // Do not hand work to the terminal unless the owner has explicitly enabled
  // autonomous mode, the emergency stop is off, and the broker feed is fresh/demo.
  const [gate] = await sql`
    SELECT p.autonomous_enabled, p.emergency_stop, a.environment,
      (now() - a.received_at) < interval '90 seconds' AS account_fresh,
      (now() - m.received_at) < interval '90 seconds' AS market_fresh
    FROM public.risk_policies p
    JOIN public.mt5_account_snapshots a ON a.user_id = p.user_id
    JOIN public.mt5_market_snapshots m ON m.user_id = p.user_id
    WHERE p.user_id = ${ownerId}::uuid
    ORDER BY a.received_at DESC, m.received_at DESC LIMIT 1
  `;
  if (!gate || gate.environment !== "demo" || !gate.autonomous_enabled || gate.emergency_stop || !gate.account_fresh || !gate.market_fresh) {
    return NextResponse.json({ command: null, paused: true, reason: "Trading gate is closed. No command delivered." }, { headers: { "Cache-Control": "no-store" } });
  }

  const [command] = await sql`
    WITH next_command AS (
      SELECT id FROM public.mt5_commands
      WHERE user_id = ${ownerId}::uuid AND status = 'queued'
      ORDER BY created_at ASC
      FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE public.mt5_commands c
    SET status = 'claimed', claimed_at = now(), updated_at = now()
    FROM next_command n
    WHERE c.id = n.id
    RETURNING c.id, c.command_type, c.payload, c.order_id
  `;
  return NextResponse.json({ command: command || null, paused: false }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const id = typeof body?.id === "string" ? body.id : "";
  const status = body?.status;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["executed", "rejected"].includes(status)) {
    return NextResponse.json({ error: "A valid command id and executed/rejected status are required." }, { status: 400 });
  }
  const ticket = typeof body?.brokerTicket === "string" ? body.brokerTicket.slice(0, 40) : null;
  const result = body?.result && typeof body.result === "object" ? JSON.stringify(body.result).slice(0, 4000) : "{}";
  const ownerId = process.env.MT5_OWNER_USER_ID!;
  const [updated] = await sql`
    UPDATE public.mt5_commands
    SET status = ${status}, broker_ticket = ${ticket},
      result = ${result}::jsonb, executed_at = now(), updated_at = now()
    WHERE id = ${id}::uuid AND user_id = ${ownerId}::uuid AND status = 'claimed'
    RETURNING id, status
  `;
  if (!updated) return NextResponse.json({ error: "Command not found or no longer claimable." }, { status: 409 });
  if (updated.status === "executed") {
    await sql`
      UPDATE public.trade_orders t
      SET status = 'executed', broker_order_id = ${ticket}, updated_at = now()
      FROM public.mt5_commands c
      WHERE c.id = ${id}::uuid AND t.id = c.order_id AND t.user_id = ${ownerId}::uuid
    `;
  } else {
    await sql`
      UPDATE public.trade_orders t
      SET status = 'rejected', metadata = t.metadata || ${result}::jsonb, updated_at = now()
      FROM public.mt5_commands c
      WHERE c.id = ${id}::uuid AND t.id = c.order_id AND t.user_id = ${ownerId}::uuid
    `;
  }
  return NextResponse.json({ ok: true, command: updated });
}
