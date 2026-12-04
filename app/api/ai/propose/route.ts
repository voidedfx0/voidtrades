import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { evaluateTradeRisk, type SymbolSpec, type TradeSide } from "@/lib/risk-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SYSTEM = `You are Void AI, a disciplined MT5 trade analyst. Analyse only the supplied closed-candle market data and account context. Use the user's SLP (Structure, Liquidity, POI), SMC and ICT frameworks as distinct choices; choose the best complete fit. Focus on 4H bias, key liquidity, sweep/reclaim, MSS/displacement and valid OB/FVG POI. Do not force trades. If any required condition is missing, return WAIT. Never invent prices, broker specs, news, fills or evidence. Set structural stop beyond true invalidation; never tighten it to fit risk. Return ONLY one valid JSON object, no markdown, with keys: action (WAIT|BUY|SELL), symbol (XAUUSD|BTCUSD|null), strategy (SLP|SMC|ICT|null), entry (number|null), stopLoss (number|null), takeProfit (number|null), confidence (number 0..1|null), rationale (string), evidence (array of strings), invalidation (string|null). For WAIT, set symbol/strategy/entry/stopLoss/takeProfit/confidence to null and explain missing conditions.`;

function parseProposal(raw: string) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Gemini did not return a JSON proposal.");
  const p = JSON.parse(raw.slice(start, end + 1));
  if (!["WAIT", "BUY", "SELL"].includes(p.action)) throw new Error("Invalid AI action.");
  if (p.action !== "WAIT") {
    if (!["XAUUSD", "BTCUSD"].includes(String(p.symbol).toUpperCase())) throw new Error("Unsupported symbol.");
    for (const k of ["entry", "stopLoss", "takeProfit"]) {
      if (typeof p[k] !== "number" || !Number.isFinite(p[k]) || p[k] <= 0) throw new Error("Invalid " + k + " in proposal.");
    }
    if (!["SLP", "SMC", "ICT"].includes(p.strategy)) throw new Error("Invalid strategy.");
  }
  if (typeof p.rationale !== "string" || !Array.isArray(p.evidence)) throw new Error("Proposal is missing rationale/evidence.");
  if (p.confidence != null && (typeof p.confidence !== "number" || p.confidence < 0 || p.confidence > 1)) throw new Error("Invalid confidence.");
  return p;
}

export async function POST(request: NextRequest) {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "Gemini is not configured." }, { status: 503 });

  let message = "Analyse the available markets and return the best current decision.";
  try {
    const body = await request.json();
    if (typeof body?.message === "string" && body.message.trim()) message = body.message.trim().slice(0, 2000);
  } catch { /* use default instruction */ }

  try {
    const [account] = await sql`
      SELECT broker, server_name, environment, currency, balance::text, equity::text,
        margin::text, free_margin::text, margin_level::text, positions, received_at
      FROM public.mt5_account_snapshots WHERE user_id = ${user.id}::uuid
      ORDER BY received_at DESC LIMIT 1
    `;
    const [market] = await sql`
      SELECT market_data, received_at FROM public.mt5_market_snapshots
      WHERE user_id = ${user.id}::uuid ORDER BY received_at DESC LIMIT 1
    `;
    const [policy] = await sql`
      SELECT max_risk_per_trade_pct, max_risk_per_trade_amount, max_daily_loss_pct,
        max_daily_loss_amount, max_drawdown_pct, max_open_positions,
        autonomous_enabled, emergency_stop
      FROM public.risk_policies WHERE user_id = ${user.id}::uuid LIMIT 1
    `;
    const instructions = await sql`
      SELECT instruction_type, instruction FROM public.trading_instructions
      WHERE user_id = ${user.id}::uuid AND is_active = true
      ORDER BY created_at DESC LIMIT 20
    `;
    if (!account || account.environment !== "demo") return NextResponse.json({ error: "A connected Headway demo account is required." }, { status: 409 });
    if (!market || !policy) return NextResponse.json({ error: "Market feed or risk policy is missing." }, { status: 409 });

    const marketAgeSeconds = (Date.now() - new Date(market.received_at).getTime()) / 1000;
    if (!Number.isFinite(marketAgeSeconds) || marketAgeSeconds < 0 || marketAgeSeconds > 90) {
      return NextResponse.json({ error: "MT5 market data is stale. Refresh the demo EA feed before generating a proposal." }, { status: 409 });
    }

    const [dealSync] = await sql`
      SELECT synced_at, broker_day_start FROM public.mt5_deal_sync WHERE user_id = ${user.id}::uuid LIMIT 1
    `;
    const [dailyPnlRow] = dealSync?.broker_day_start ? await sql`
      SELECT COALESCE(SUM(profit + commission + swap + fee), 0)::text AS net_pnl
      FROM public.mt5_closed_deals WHERE user_id = ${user.id}::uuid AND closed_at >= ${dealSync.broker_day_start}
    ` : [null];
    const dealAge = dealSync?.synced_at ? Date.now() - new Date(dealSync.synced_at).getTime() : Infinity;
    const dailyLossVerified = Number.isFinite(dealAge) && dealAge >= 0 && dealAge <= 90000 && !!dailyPnlRow;
    const dailyNetPnl = dailyLossVerified ? Number(dailyPnlRow.net_pnl) : null;

    const marketRows = Array.isArray(market.market_data) ? market.market_data : [];
    const context = {
      account: { broker: account.broker, server: account.server_name, environment: account.environment, currency: account.currency, balance: account.balance, equity: account.equity, margin: account.margin, freeMargin: account.free_margin, positions: account.positions },
      market: marketRows,
      marketReceivedAt: market.received_at,
      activeInstructions: instructions,
      riskPolicy: policy,
      dailyPnl: { verified: dailyLossVerified, net: dailyNetPnl },
      userRequest: message
    };

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
        store: false,
        system_instruction: SYSTEM,
        input: JSON.stringify(context)
      }),
      signal: AbortSignal.timeout(45000)
    });
    const result: any = await response.json();
    if (!response.ok) return NextResponse.json({ error: "Gemini proposal request failed. Please retry." }, { status: response.status === 429 ? 429 : 502 });
    const output = typeof result?.output_text === "string" ? result.output_text :
      (Array.isArray(result?.steps) ? result.steps.filter((s: any) => s.type === "model_output").flatMap((s: any) => s.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n") : "");
    const proposal = parseProposal(output);

    let riskCheck: any = { status: "NOT_APPLICABLE", executable: false, reasons: ["AI returned WAIT; no risk sizing performed."] };
    if (proposal.action !== "WAIT") {
      const specRow = marketRows.find((r: any) => String(r?.symbol || "").toUpperCase() === String(proposal.symbol).toUpperCase());
      if (!specRow) throw new Error("Broker specification missing for proposed symbol.");
      const spec: SymbolSpec = {
        symbol: String(proposal.symbol).toUpperCase(),
        bid: Number(specRow.bid), ask: Number(specRow.ask),
        tickSize: Number(specRow.tickSize), tickValue: Number(specRow.tickValue),
        volumeMin: Number(specRow.volumeMin), volumeMax: Number(specRow.volumeMax),
        volumeStep: Number(specRow.volumeStep), point: Number(specRow.point),
        spreadPoints: Number(specRow.spreadPoints)
      };
      const [positionRow] = await sql`
        SELECT COUNT(*)::int AS count FROM public.open_positions
        WHERE user_id = ${user.id}::uuid AND status = 'open'
      `;
      const brokerPositions = Array.isArray(account.positions) ? account.positions : [];
      riskCheck = evaluateTradeRisk({
        equity: Number(account.equity), currency: String(account.currency || ""),
        side: proposal.action as TradeSide, entryPrice: proposal.entry,
        stopLoss: proposal.stopLoss, takeProfit: proposal.takeProfit, spec,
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
        openPositions: Math.max(brokerPositions.length, Number(positionRow?.count || 0)),
        dailyLossVerified, dailyNetPnl, marketAgeSeconds
      });
    }

    const marketSummary = { receivedAt: market.received_at, ageSeconds: Math.round(marketAgeSeconds), symbols: marketRows.map((r: any) => ({ symbol: r.symbol, bid: r.bid, ask: r.ask })) };
    const [saved] = await sql`
      INSERT INTO public.ai_decisions
        (user_id, decision_type, symbol, action, confidence, rationale, market_context, risk_check, outcome)
      VALUES (
        ${user.id}::uuid, 'TRADE_PROPOSAL', ${proposal.symbol}, ${proposal.action},
        ${proposal.confidence}, ${proposal.rationale},
        ${JSON.stringify({ ...marketSummary, strategy: proposal.strategy, evidence: proposal.evidence, invalidation: proposal.invalidation })}::jsonb,
        ${JSON.stringify(riskCheck)}::jsonb,
        ${JSON.stringify({ entry: proposal.entry, stopLoss: proposal.stopLoss, takeProfit: proposal.takeProfit, model: process.env.GEMINI_MODEL || "gemini-3.8-flash" })}::jsonb
      ) RETURNING id, created_at
    `;

    let execution: any = { queued: false, reason: "No executable proposal or autonomous gates are not enabled." };
    if (proposal.action !== "WAIT" && riskCheck.status === "RISK_CHECK_PASSED" &&
        Boolean(policy.autonomous_enabled) && !Boolean(policy.emergency_stop) &&
        dailyLossVerified && riskCheck.suggestedVolume && Number(riskCheck.suggestedVolume) > 0) {
      const idempotencyKey = String(saved.id);
      const side = String(proposal.action).toLowerCase();
      const volume = Number(riskCheck.suggestedVolume);
      const payload = {
        symbol: String(proposal.symbol).toUpperCase(), side: proposal.action,
        volume, stopLoss: proposal.stopLoss, takeProfit: proposal.takeProfit,
        decisionId: saved.id, strategy: proposal.strategy
      };
      const [order] = await sql`
        INSERT INTO public.trade_orders
          (user_id, symbol, side, order_type, volume, entry_price, stop_loss, take_profit,
           status, execution_mode, idempotency_key, rationale, metadata)
        VALUES
          (${user.id}::uuid, ${payload.symbol}, ${side}, 'market', ${volume},
           ${proposal.entry}, ${proposal.stopLoss}, ${proposal.takeProfit},
           'queued', 'autonomous', ${idempotencyKey}, ${proposal.rationale},
           ${JSON.stringify({ decisionId: saved.id, strategy: proposal.strategy, riskCheck })}::jsonb)
        ON CONFLICT (user_id, idempotency_key) DO UPDATE SET updated_at = now()
        RETURNING id
      `;
      await sql`
        INSERT INTO public.mt5_commands
          (user_id, order_id, command_type, payload, status, idempotency_key)
        VALUES
          (${user.id}::uuid, ${order.id}::uuid, 'OPEN', ${JSON.stringify(payload)}::jsonb,
           'queued', ${idempotencyKey})
        ON CONFLICT (user_id, idempotency_key) DO NOTHING
      `;
      execution = { queued: true, orderId: order.id, note: "Order queued for the authenticated demo terminal; broker confirmation is still required." };
    }

    return NextResponse.json({
      proposal: { ...proposal, decisionId: saved.id, createdAt: saved.created_at },
      riskCheck, execution,
      executionEnabled: Boolean(execution.queued),
      note: "AI proposals are never sent directly to a broker. The command queue only opens when fresh data, verified daily P&L, demo mode, risk checks, autonomous permission and emergency-stop checks all pass."
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("VoidTrades AI proposal failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "AI proposal failed. No order was sent." }, { status: 500 });
  }
}
