import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const { data } = await auth.getSession();
  const user = data?.session?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await sql`
    INSERT INTO public.profiles (user_id, display_name)
    VALUES (${user.id}::uuid, ${user.name ?? null})
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = COALESCE(public.profiles.display_name, EXCLUDED.display_name),
      updated_at = now()
  `;
  await sql`
    INSERT INTO public.risk_policies (user_id)
    VALUES (${user.id}::uuid)
    ON CONFLICT (user_id) DO NOTHING
  `;

  const [profile] = await sql`
    SELECT user_id, display_name, timezone, created_at
    FROM public.profiles WHERE user_id = ${user.id}::uuid
  `;
  const [risk] = await sql`
    SELECT max_risk_per_trade_pct, max_daily_loss_pct, max_drawdown_pct,
      max_open_positions, max_margin_usage_pct, news_avoidance_minutes,
      autonomous_enabled, emergency_stop
    FROM public.risk_policies WHERE user_id = ${user.id}::uuid
  `;
  return NextResponse.json({ user: { id: user.id, email: user.email, name: user.name }, profile, risk });
}