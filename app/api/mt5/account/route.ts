import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [account] = await sql`
    SELECT broker, account_login, server_name, environment, currency, leverage,
      balance::text, equity::text, margin::text, free_margin::text,
      margin_level::text, positions, received_at
    FROM public.mt5_account_snapshots
    WHERE user_id = ${user.id}::uuid
    LIMIT 1
  `;

  const [risk] = await sql`
    SELECT max_risk_per_trade_pct, max_risk_per_trade_amount, max_daily_loss_pct, max_daily_loss_amount, max_drawdown_pct,
      max_open_positions, max_margin_usage_pct, news_avoidance_minutes,
      autonomous_enabled, emergency_stop
    FROM public.risk_policies WHERE user_id = ${user.id}::uuid
  `;

  return NextResponse.json({
    connected: Boolean(account),
    account: account ? {
      ...account,
      account_login: String(account.account_login).replace(/.(?=.{4})/g, "•"),
      positions: Array.isArray(account.positions) ? account.positions : [],
      received_at: account.received_at,
    } : null,
    risk: risk ?? null,
    serverTime: new Date().toISOString(),
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
