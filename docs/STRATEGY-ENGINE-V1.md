# VoidTrades Strategy Engine — V1 Specification

Status: design specification; not live-trading authorization.

## 1. Purpose

VoidTrades evaluates multiple strategy modules independently, compares their qualified setups, and selects the best eligible candidate. It may always return **WAIT**. SMC, ICT, and other validated models are interchangeable modules, not one giant checklist.

The engine is split into:
1. Market-data validation and feature extraction.
2. Structure, liquidity, and point-of-interest (POI) mapping.
3. Independent strategy modules.
4. Candidate ranking and conflict resolution.
5. Deterministic risk gate.
6. Execution adapter and post-trade monitoring.
7. Outcome logging and controlled model evaluation.

The AI may explain and rank candidates. It must never bypass the deterministic risk gate or invent missing market data.

## 2. Required market data

Before a strategy may produce an executable candidate, the feed must provide timestamped OHLC bars and current bid/ask for the symbol. The engine should initially analyse:
- H4: broad directional context and major dealing range.
- H1: intermediate structure and important liquidity.
- M15: setup formation.
- M5: entry confirmation.

These are initial research defaults, not universal market truths. Symbols, sessions, and timeframes must be configurable. All timestamps must be normalized to UTC while retaining broker-server time and the applicable session timezone.

Reject stale, missing, out-of-order, duplicated, or malformed bars. No execution from screenshots, generated prices, or AI-estimated candles.

## 3. Shared market map: Structure, Liquidity, POIs

### Structure
Use confirmed swing points, not future-looking pivots. A swing high/low becomes confirmed only after the configured number of bars to its right have closed. Store the confirmation timestamp so historical signals cannot appear earlier than they were knowable.

Track:
- Higher highs / higher lows and lower highs / lower lows.
- Break of Structure (BOS): a candle closes beyond the last confirmed relevant swing in the direction of the current structural leg.
- Change of Character / Market Structure Shift (CHoCH/MSS): a candle closes beyond the last confirmed opposing swing, against the prior structural leg.
- Displacement: a directional candle or sequence whose body/range exceeds a configurable volatility threshold (for example, ATR multiple), closes near its extreme, and breaks a relevant structure level. Thresholds must be calibrated per symbol/timeframe.

A wick through a level without a close is not a confirmed structural break.

### Liquidity
Map potential liquidity pools:
- Buy-side liquidity (BSL): above confirmed highs, equal highs, prior day/week highs, and relevant session highs.
- Sell-side liquidity (SSL): below confirmed lows, equal lows, prior day/week lows, and relevant session lows.
- Internal and external liquidity relative to the active dealing range.

Equal highs/lows must use a configurable tolerance based on tick size or ATR; do not require exact price equality.

A sweep candidate occurs when price trades beyond a mapped pool and then closes back inside the level or zone within the configured confirmation window. Record the pool, penetration, reclaim, timestamp, and whether displacement/MSS followed. A sweep alone is not an entry signal.

### POIs
Map and qualify:
- Fair Value Gap (FVG): three-candle imbalance where candle 1 and candle 3 do not overlap over the defined range. Store bounds, direction, creation time, and whether price has mitigated it.
- Order Block (OB): last opposing candle before a qualifying displacement that breaks structure. Store candle range, direction, creation time, and invalidation level.
- Breaker: a previously identified OB that fails and is subsequently reclaimed from the opposite side after a structural change. Keep definition/version explicit because terminology varies.
- Dealing range: selected confirmed high-to-low range with equilibrium at 50%; premium above and discount below equilibrium.

POIs are not automatically valid because they exist. Track freshness, mitigation, distance to current price, structural context, and invalidation. A POI invalidated by a close beyond its defined invalidation level must not be used for a new entry.

## 4. Strategy modules

Each module receives the same validated market map and returns a structured candidate or WAIT. Modules must be independently testable and independently enabled/disabled.

### SMC module
Example long hypothesis:
1. Higher-timeframe structure is bullish or a valid bullish reversal is confirmed.
2. Price raids a relevant SSL pool.
3. Price reclaims the pool and produces bullish displacement.
4. A bullish MSS/BOS is confirmed on the setup timeframe.
5. Price retraces into a fresh, qualified bullish OB or FVG.
6. Entry trigger is confirmed; stop is beyond structural invalidation; target is a mapped opposing liquidity pool.

Reverse the logic for shorts. This is a testable baseline hypothesis, not a claim of profitability.

### ICT module
Evaluate ICT-specific context separately, including dealing range, premium/discount, draw on liquidity, session window, liquidity raid, displacement, MSS, and FVG/OB entry models. Session windows must use correct daylight-saving conversion. Session alignment is a filter, not a guarantee.

### SLP module — Structure, Liquidity and POI
SLP is the user's named framework: **Structure → Liquidity → POI**. It is a complete context-and-entry framework, not merely a synonym for SMC or ICT. Its module evaluates the three pillars in sequence:

1. **Structure:** establish higher-timeframe direction or a clearly confirmed reversal using confirmed swings, BOS, CHoCH/MSS, and displacement. If structure is unclear or conflicting, reduce setup quality or return WAIT.
2. **Liquidity:** identify the relevant external or internal pool (equal highs/lows, confirmed swing points, prior day/week levels, or session levels). Require a meaningful raid/sweep and reclaim when the selected SLP setup calls for one; record exactly which pool was taken. A sweep by itself is not an entry.
3. **POI:** identify the price area where an entry is expected to form, such as a fresh OB, FVG, breaker, or user-approved structural zone. The POI must align with the directional thesis, remain uninvalidated, and have a measurable entry trigger and stop location.

The SLP module must produce an auditable explanation of all three pillars, the selected POI, entry trigger, invalidation, and target. It may use different valid combinations rather than forcing every OB/FVG/breaker condition into every trade. It returns WAIT whenever the sequence is incomplete, evidence conflicts, or the risk gate rejects the candidate.

### Additional modules
Trend-continuation and FVG-specialist modules may be added as separate hypotheses after their entry, invalidation, and exit rules are specified and tested. They must not be treated as proven strategies by default.

## 5. Candidate contract

Every module must return:
- symbol and direction;
- module name and version;
- timeframe and session context;
- market-data timestamps and freshness;
- structural bias and relevant swing levels;
- liquidity pool and sweep/reclaim evidence, if required;
- POI type, bounds, freshness, and invalidation;
- entry type and trigger price/condition;
- stop-loss and take-profit rationale;
- estimated spread, commission, slippage allowance, and reward/risk;
- reasons for qualification and reasons for rejection;
- expiry time / conditions that cancel the setup.

No candidate may omit a stop or invalidation condition. Do not convert a narrative confidence score into a probability unless calibrated against out-of-sample results.

## 6. Selection and conflict handling

1. Reject candidates with invalid or stale data.
2. Reject candidates that fail their own module rules.
3. Reject candidates that conflict with account risk, instrument restrictions, spread limits, trading hours, or news controls.
4. If qualified candidates conflict in direction, prefer WAIT unless a separately validated ranking policy resolves the conflict.
5. Rank remaining candidates using documented, measurable factors: data quality, structural alignment, liquidity-event quality, POI freshness, entry distance, costs, and tested module performance.
6. Enforce a minimum evidence threshold. If no candidate clears it, return WAIT.

Do not add arbitrary points merely to make a trade appear qualified. Ranking weights and thresholds must be versioned and evaluated on unseen data.

## 7. Deterministic risk gate

The risk engine is separate from AI and strategy modules. It must enforce:
- user-configured risk per trade;
- maximum daily loss and drawdown;
- maximum simultaneous positions and correlated exposure;
- available margin and broker volume/stop constraints;
- maximum spread and slippage;
- duplicate-order/idempotency protection;
- emergency stop and autonomous-enabled state.

Existing initial demo policy values in the database are 0.5% risk per trade, 2% max daily loss, 10% max drawdown, and 3 max open positions, with autonomous trading disabled and emergency stop enabled. These values must be read from the account policy at decision time, never hardcoded as permission to trade. If any required risk input is missing, stale, or breached, block execution.

## 8. Execution and monitoring

The current Headway MT5 Expert Advisor is read-only and only syncs account snapshots. It cannot execute trades. Before any autonomous execution, the bridge must be deliberately upgraded to:
- transmit timestamped market bars and bid/ask;
- receive authenticated, expiring, uniquely identified commands;
- validate symbol, volume, SL/TP, and command freshness;
- prevent duplicate execution;
- report broker acceptance/rejection and actual fill details;
- report position changes and closed-trade outcomes;
- support reconnect/reconciliation and a hard emergency stop.

The website is a control centre, not the always-on execution process. Autonomous operation requires a continuously running worker and MT5 terminal on a reliable host. Do not claim 24/7 operation until monitoring, restart, heartbeat, and failure handling are verified.

## 9. Testing and release gates

Test each strategy module separately before enabling strategy selection:
- unit tests for swing confirmation, BOS/MSS, liquidity pools, sweeps, FVGs, OBs, and invalidation;
- historical replay using only information available at each timestamp;
- walk-forward and out-of-sample evaluation;
- realistic spread, commission, swap, and slippage;
- per-symbol and per-session breakdowns;
- drawdown, expectancy, profit factor, win rate, average R, exposure, and trade frequency;
- paper/demo forward test with recorded decisions and broker fills.

Avoid look-ahead bias, repainting pivots, survivorship bias, and overfitting. A strategy is not approved because it performs well on one backtest. Keep autonomous execution disabled until the bridge, risk gate, and demo validation pass explicit release checks.

## 10. Learning loop

Store every scan, rejected candidate, accepted candidate, risk decision, command, broker response, position update, and outcome with strategy version and market-data timestamps. Learning may recommend parameter changes or strategy selection changes for review and offline testing. It must not silently change hard risk limits or deploy untested rules to live execution.

## 11. Current implementation boundary

Implemented in the project: authenticated dashboard APIs, instruction storage, Gemini analysis endpoint, and read-only Headway MT5 account snapshot ingestion.

Not yet implemented/verified: full historical market-data feed, objective strategy modules, always-on worker, two-way MT5 execution, deterministic order authorization, and 24/7 recovery. The Gemini endpoint is analysis-only. The current EA does not place, modify, or close orders.
