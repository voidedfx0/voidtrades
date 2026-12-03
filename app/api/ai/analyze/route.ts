import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SYSTEM_INSTRUCTIONS = `You are Void AI, the analysis assistant inside VoidTrades, a personal MT5 trading portfolio manager.

Your job is to analyse the user's trading instructions, account state and any market data explicitly supplied. The user's preferred framework is multi-timeframe trend direction (4H bias), key liquidity only, liquidity sweep with rejection/close-back, market structure shift (MSS), and order block/fair value gap (FVG) confluence.

Hard rules:
- This endpoint is analysis-only. You cannot place, modify, or close trades. Never imply that you executed an action.
- Never invent live prices, candles, indicators, news, fills, or open positions.
- The supplied MT5 snapshot is account data, not a market feed. If OHLC candles/ticks are absent, say that a proper setup confirmation is not yet possible and identify the missing timeframes/data.
- Do not tell the user to enter a trade as a certainty. Explain evidence, invalidation, and uncertainty. If the setup is incomplete, say WAIT / NO TRADE.
- Respect the user's saved instructions and risk policy. Never suggest bypassing risk limits, emergency stop, or approval requirements.
- Do not ask for broker passwords, API keys, or other secrets.
- Be concise, structured, and practical. Distinguish observed facts from hypotheses.`;

export async function POST(request: NextRequest) {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: "Gemini is not configured. Add GEMINI_API_KEY to Vercel environment variables and redeploy." }, { status: 503 });
  }

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }
  const message = typeof (body as { message?: unknown })?.message === "string"
    ? (body as { message: string }).message.trim()
    : "";
  if (!message || message.length > 4000) {
    return NextResponse.json({ error: "Message must be between 1 and 4,000 characters." }, { status: 400 });
  }

  try {
    const [account] = await sql`
      SELECT broker, server_name, environment, currency, balance::text, equity::text,
        margin::text, free_margin::text, margin_level::text, positions, received_at
      FROM public.mt5_account_snapshots
      WHERE user_id = ${user.id}::uuid
      ORDER BY received_at DESC
      LIMIT 1
    `;
    const [risk] = await sql`
      SELECT max_risk_per_trade_pct, max_daily_loss_pct, max_drawdown_pct,
        max_open_positions, max_margin_usage_pct, news_avoidance_minutes,
        autonomous_enabled, emergency_stop
      FROM public.risk_policies
      WHERE user_id = ${user.id}::uuid
      LIMIT 1
    `;
    const instructions = await sql`
      SELECT instruction_type, instruction, is_active
      FROM public.trading_instructions
      WHERE user_id = ${user.id}::uuid AND is_active = true
      ORDER BY created_at DESC
      LIMIT 30
    `;

    const context = {
      brokerAccount: account ?? null,
      riskPolicy: risk ?? null,
      savedInstructions: instructions,
      marketData: "No OHLC candle or tick feed is currently connected. Do not infer current market conditions from the account snapshot.",
      executionStatus: "Read-only demo snapshot integration. Order execution is not available from this endpoint."
    };

    const primaryModel = process.env.GEMINI_MODEL || "gemini-3.8-flash";
    const fallbackModel = "gemini-3.5-flash-lite";
    const input = "VOIDTRADES ACCOUNT AND STRATEGY CONTEXT:\\n" + JSON.stringify(context) +
      "\\n\\nUSER MESSAGE:\\n" + message;

    let result: any = null;
    let modelUsed = primaryModel;
    let providerStatus = 0;

    for (const candidate of [...new Set([primaryModel, fallbackModel])]) {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          model: candidate,
          store: false,
          system_instruction: SYSTEM_INSTRUCTIONS,
          input
        }),
        signal: AbortSignal.timeout(45000)
      });

      result = await response.json();
      modelUsed = candidate;
      providerStatus = response.status;
      if (response.ok) break;

      const providerMessage = result?.error?.message || "Unknown provider error";
      console.error("Gemini API error:", response.status, candidate, providerMessage);

      // Try the lighter model when the primary model is temporarily overloaded or rate-limited.
      if ((response.status === 503 || response.status === 429) && candidate !== fallbackModel) {
        continue;
      }
      return NextResponse.json({
        error: response.status === 429
          ? "Gemini's available free-tier capacity is temporarily exhausted. Please wait and try again."
          : response.status === 503
            ? "Gemini is temporarily overloaded. VoidTrades tried its backup model too; please retry shortly."
            : "Gemini rejected the request. Check the API key and model access in Google AI Studio."
      }, { status: response.status === 429 ? 429 : 502 });
    }

    if (providerStatus >= 400 || !result) {
      return NextResponse.json({ error: "Gemini is temporarily unavailable. Please retry shortly." }, { status: 502 });
    }

    const stepText = Array.isArray(result?.steps)
      ? result.steps
          .filter((step: { type?: string }) => step.type === "model_output")
          .flatMap((step: { content?: Array<{ type?: string; text?: string }> }) => step.content ?? [])
          .filter((part: { type?: string; text?: string }) => part.type === "text" && typeof part.text === "string")
          .map((part: { text?: string }) => part.text)
          .join("\n")
      : "";
    const answer = (typeof result?.output_text === "string" ? result.output_text : stepText).trim();
    if (!answer) {
      return NextResponse.json({ error: "Gemini returned an empty analysis. Please try again." }, { status: 502 });
    }

    return NextResponse.json({
      answer,
      model: modelUsed,
      generatedAt: new Date().toISOString(),
      marketDataConnected: false,
      executionEnabled: false
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Void AI analysis failed:", error);
    return NextResponse.json({ error: "The AI analysis request failed. Please try again shortly." }, { status: 500 });
  }
}
