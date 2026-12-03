import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const instructions = await sql`
    SELECT id, instruction_type, instruction, effective_date, is_active, created_at
    FROM public.trading_instructions
    WHERE user_id = ${user.id}::uuid
    ORDER BY created_at DESC
    LIMIT 100
  `;
  return NextResponse.json({ instructions }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const payload = body as { instruction?: unknown; instruction_type?: unknown; effective_date?: unknown };
  const instruction = typeof payload.instruction === "string" ? payload.instruction.trim() : "";
  const type = typeof payload.instruction_type === "string" ? payload.instruction_type : "standing";
  if (!instruction || instruction.length > 2000) {
    return NextResponse.json({ error: "Instruction must be between 1 and 2,000 characters." }, { status: 400 });
  }
  if (!["standing", "daily", "emergency"].includes(type)) {
    return NextResponse.json({ error: "Invalid instruction type." }, { status: 400 });
  }

  const [saved] = await sql`
    INSERT INTO public.trading_instructions (user_id, instruction_type, instruction, effective_date)
    VALUES (${user.id}::uuid, ${type}, ${instruction},
      ${type === "daily" && typeof payload.effective_date === "string" ? payload.effective_date : null}::date)
    RETURNING id, instruction_type, instruction, effective_date, is_active, created_at
  `;
  return NextResponse.json({ instruction: saved }, { status: 201 });
}
