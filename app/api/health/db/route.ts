import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  try {
    const [result] = await sql`SELECT current_database() AS database, current_timestamp AS checked_at, version() AS version`;
    return NextResponse.json({ ok: true, database: result.database, checkedAt: result.checked_at, postgres: result.version });
  } catch {
    return NextResponse.json({ ok: false, error: "Database connection failed" }, { status: 503 });
  }
}