export type TradeSide = "BUY" | "SELL";

export type SymbolSpec = {
  symbol: string;
  bid: number;
  ask: number;
  tickSize: number;
  tickValue: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  point?: number;
  spreadPoints?: number;
};

export type RiskPolicy = {
  maxRiskPct: number;
  maxRiskAmount: number;
  maxDailyLossPct: number;
  maxDailyLossAmount: number;
  maxDrawdownPct: number;
  maxOpenPositions: number;
  autonomousEnabled: boolean;
  emergencyStop: boolean;
};

export function finitePositive(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function floorToStep(value: number, step: number): number {
  const precision = Math.max(0, Math.min(8, (String(step).split(".")[1] || "").length));
  return Number((Math.floor((value + step * 1e-9) / step) * step).toFixed(precision));
}

export function evaluateTradeRisk(input: {
  equity: number;
  currency: string;
  side: TradeSide;
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number | null;
  spec: SymbolSpec;
  policy: RiskPolicy;
  openPositions: number;
  dailyLossVerified: boolean;
  dailyNetPnl: number | null;
  marketAgeSeconds: number;
}) {
  const reasons: string[] = [];
  const { equity, side, entryPrice, stopLoss, takeProfit, spec, policy } = input;

  if (!(equity > 0)) reasons.push("Account equity is missing or invalid.");
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) reasons.push("Entry price must be positive.");
  if (!Number.isFinite(stopLoss) || stopLoss <= 0) reasons.push("A structural stop-loss is required.");
  if (side === "BUY" && stopLoss >= entryPrice) reasons.push("For a BUY, stop-loss must be below entry.");
  if (side === "SELL" && stopLoss <= entryPrice) reasons.push("For a SELL, stop-loss must be above entry.");
  if (input.marketAgeSeconds > 90 || input.marketAgeSeconds < 0) reasons.push("Market data is stale; refresh MT5 data before sizing.");
  if (![spec.tickSize, spec.tickValue, spec.volumeMin, spec.volumeMax, spec.volumeStep].every(v => Number.isFinite(v) && v > 0)) {
    reasons.push("Broker tick or volume specifications are incomplete.");
  }
  if (input.openPositions >= policy.maxOpenPositions) reasons.push("Maximum open-position limit has been reached.");
  if (!input.dailyLossVerified || input.dailyNetPnl === null || !Number.isFinite(input.dailyNetPnl)) reasons.push("Daily realized loss cannot yet be verified from fresh MT5 deal history.");
  if (policy.emergencyStop) reasons.push("Emergency stop is active.");
  if (!policy.autonomousEnabled) reasons.push("Autonomous trading is disabled; this is a sizing check only.");

  const pctTradeCap = equity * policy.maxRiskPct / 100;
  const cashTradeCap = Math.min(pctTradeCap, policy.maxRiskAmount);
  const pctDailyCap = equity * policy.maxDailyLossPct / 100;
  const cashDailyCap = Math.min(pctDailyCap, policy.maxDailyLossAmount);

  if (input.dailyLossVerified && input.dailyNetPnl !== null && Number.isFinite(input.dailyNetPnl) && input.dailyNetPnl < 0 && Math.abs(input.dailyNetPnl) >= cashDailyCap) reasons.push("The configured daily loss limit has already been reached.");

  let suggestedVolume: number | null = null;
  let estimatedRisk: number | null = null;
  let riskPerLot: number | null = null;
  let rewardRisk: number | null = null;

  if (Number.isFinite(entryPrice) && Number.isFinite(stopLoss) && spec.tickSize > 0 && spec.tickValue > 0 && entryPrice !== stopLoss) {
    riskPerLot = Math.abs(entryPrice - stopLoss) / spec.tickSize * spec.tickValue;
    if (riskPerLot > 0 && cashTradeCap > 0 && spec.volumeStep > 0) {
      suggestedVolume = floorToStep(Math.min(spec.volumeMax, cashTradeCap / riskPerLot), spec.volumeStep);
      if (suggestedVolume < spec.volumeMin) {
        suggestedVolume = null;
        reasons.push("Minimum broker volume would exceed the permitted cash risk; skip this trade.");
      } else {
        estimatedRisk = riskPerLot * suggestedVolume;
        if (input.dailyNetPnl !== null && input.dailyNetPnl < 0 && Math.abs(input.dailyNetPnl) + estimatedRisk > cashDailyCap) {
          suggestedVolume = null;
          estimatedRisk = null;
          reasons.push("This trade could exceed the remaining daily loss allowance; skip it.");
        }
      }
    }
  }

  if (takeProfit && Number.isFinite(takeProfit) && Number.isFinite(entryPrice) && Number.isFinite(stopLoss)) {
    const reward = side === "BUY" ? takeProfit - entryPrice : entryPrice - takeProfit;
    const risk = Math.abs(entryPrice - stopLoss);
    if (reward > 0 && risk > 0) rewardRisk = reward / risk;
    else reasons.push("Take-profit must be beyond entry in the trade direction.");
  }

  return {
    status: reasons.length ? "BLOCKED" : "RISK_CHECK_PASSED",
    executable: false,
    symbol: spec.symbol,
    side,
    currency: input.currency,
    equity,
    tradeRiskCap: Number(cashTradeCap.toFixed(2)),
    dailyLossCap: Number(cashDailyCap.toFixed(2)),
    riskPerLot: riskPerLot === null ? null : Number(riskPerLot.toFixed(6)),
    suggestedVolume,
    estimatedRisk: estimatedRisk === null ? null : Number(estimatedRisk.toFixed(2)),
    rewardRisk: rewardRisk === null ? null : Number(rewardRisk.toFixed(2)),
    openPositions: input.openPositions,
    maxOpenPositions: policy.maxOpenPositions,
    reasons,
    dailyNetPnl: input.dailyNetPnl,
    note: "Sizing estimate only. Commission and slippage are not included. No order was sent."
  };
}
