import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SYSTEM_INSTRUCTIONS = `You are Void AI, the analysis assistant inside VoidTrades, a personal MT5 trading portfolio manager.

Your job is to analyse the user's trading instructions, account state and any market data explicitly supplied. The user's preferred framework is multi-timeframe trend direction (4H bias), key liquidity only, liquidity sweep with rejection/close-back, market structure shift (MSS), and order block/fair value gap (FVG) confluence.

Hard rules:
- This endpoint is analysis-only. You cannot place, modify, or close trades. Never imply that you executed an action.
- Never invent live prices, candles, indicators, news, fills, broker specifications, or open positions.
- Treat MT5 candle data as closed candles only. Check the market-data received timestamp. If it is absent or more than 90 seconds old, treat it as stale and do not present it as live or confirm a current setup.
- Use the supplied bid/ask and broker symbol specifications only for the exact symbol they describe. Never transfer specifications between symbols.
- The user's strategy frameworks are SLP (Structure, Liquidity and POI), SMC, and ICT. Evaluate them as distinct available approaches; select the one whose complete, objective conditions best fit current market structure. Do not force all frameworks into one checklist. If no framework has a complete valid setup, say WAIT / NO TRADE.
- For SLP, evaluate structure first, then relevant liquidity, then an uninvalidated point of interest. POIs may include valid order blocks, FVGs, breaker blocks, or other explicitly approved structural zones.
- For SMC, evaluate structure shifts, liquidity sweeps/reclaims, displacement, and relevant OB/FVG zones.
- For ICT, evaluate the relevant dealing range, premium/discount, session context where timestamps support it, liquidity raids, displacement, and the chosen entry model.
- Do not tell the user to enter a trade as a certainty. Explain evidence, invalidation, and uncertainty. If the setup is incomplete, say WAIT / NO TRADE.
- Respect the user's saved instructions and risk policy. Never suggest bypassing risk limits, emergency stop, or approval requirements.
- Determine the structural stop-loss first. It must sit beyond the actual invalidation level for the selected setup, with a justified volatility/broker buffer. Never tighten a technically valid stop just to increase lot size or fit a cash-risk target. Never widen a stop after entry to avoid a loss.
- Only after the structural stop is established may position size and cash risk be calculated. Use actual MT5 symbol tick size, tick value, contract size, account-currency conversion, volume minimum/step/maximum, spread, commission and slippage. Do not use generic pip/lot assumptions, especially for XAUUSD or BTCUSD.
- For the current demo policy, maximum cash risk per trade is the lower of 25% of current equity and the configured $5 account-currency cap; maximum daily loss is the lower of 25% of starting-day equity and the configured $5 cap. Maximum simultaneous positions is 1. The 10% drawdown limit also applies.
- The AI may choose a smaller risk amount based on evidence and setup quality. Treat $5 as an absolute ceiling, never a target. A stronger setup does not justify risking more unless its entry, invalidation, target feasibility, costs, and measured strategy evidence support it. If quality evidence is insufficient, use WAIT rather than inventing a confidence score.
- If broker symbol specifications or a valid fresh market feed are missing, do not invent a lot size or claim the risk amount is executable. State that sizing is blocked pending those inputs.
- The current policy is demo-only: autonomous_enabled is false and emergency_stop is true. Do not imply that autonomous trading is enabled.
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
    const [market] = await sql`
      SELECT market_data, received_at
      FROM public.mt5_market_snapshots
      WHERE user_id = ${user.id}::uuid
      LIMIT 1
    `;
    const [risk] = await sql`
      SELECT max_risk_per_trade_pct, max_risk_per_trade_amount, max_daily_loss_pct, max_daily_loss_amount, max_drawdown_pct,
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

    const marketReceivedAt = market?.received_at ? new Date(market.received_at).toISOString() : null;
    const marketAgeMs = market?.received_at ? Date.now() - new Date(market.received_at).getTime() : Number.POSITIVE_INFINITY;
    const marketFresh = Number.isFinite(marketAgeMs) && marketAgeMs >= 0 && marketAgeMs <= 90000;
    const marketContext = market?.market_data
      ? { status: marketFresh ? "fresh" : "stale", receivedAt: marketReceivedAt, ageSeconds: Math.round(marketAgeMs / 1000), symbols: market.market_data }
      : { status: "not_connected", receivedAt: null, symbols: [] };

    const context = {
      brokerAccount: account ?? null,
      riskPolicy: risk ?? null,
      savedInstructions: instructions,
      marketData: marketContext,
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

      if ((response.status === 503 || response.status === 429) && candidate !== fallbackModel) continue;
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
      marketDataConnected: marketFresh,
      marketDataReceivedAt: marketReceivedAt,
      executionEnabled: false
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Void AI analysis failed:", error);
    return NextResponse.json({ error: "The AI analysis request failed. Please try again shortly." }, { status: 500 });
  }
}
