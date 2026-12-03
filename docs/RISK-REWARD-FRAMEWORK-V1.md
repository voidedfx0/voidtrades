# VoidTrades Risk-to-Reward and Trade-Risk Framework — V1

Status: engineering specification for research and demo validation. Not a profitability claim or permission to enable live execution.

## 1. Core principle

Risk-to-reward (R:R) is the planned reward relative to the amount at risk if the initial stop is reached. It is not a standalone measure of trade quality. A high target multiple does not make a trade profitable if the target is rarely reached; a lower multiple can be viable if the win rate and costs support positive expectancy.

VoidTrades must evaluate R:R together with historical setup performance, execution costs, target feasibility, and account-level risk. It must never force a trade merely to satisfy a fixed ratio.

## 2. Definitions and formulas

For a long:
- Planned entry = E
- Initial stop = S, where S < E
- Target = T, where T > E
- Price risk = E - S
- Price reward = T - E
- Planned gross R:R = (T - E) / (E - S)

For a short, use absolute distances:
- Price risk = |S - E|
- Price reward = |E - T|
- Planned gross R:R = price reward / price risk

Normalize trade outcomes in R units, where 1R is the initial planned monetary risk. For example, a net profit equal to twice the initial risk is +2R; a loss equal to the initial risk is -1R. Preserve the original initial risk as the denominator even if a stop is later moved or partial exits occur. Also store realized monetary P/L and actual fill details.

Expectancy:
- In R units, with win probability p, average winning outcome W (positive R), average losing magnitude L (positive R), and average all-in cost C (R per trade): E[R] = p*W - (1-p)*L - C.
- For fixed gross target multiple q, fixed 1R loss and fixed cost cR: break-even win rate p = (1+c)/(q+1).
- If costs are already included in net W and net L, do not subtract C again.
- For variable exits, use the empirical distribution of realized net R outcomes rather than pretending every trade reaches the full target.

Example, before costs:
- 1:1 requires 50% wins to break even.
- 1:2 requires 33.33% wins.
- 1:3 requires 25% wins.
These are mathematical break-even points under the simplified fixed-win/fixed-loss assumptions, not expected win rates for any strategy. Costs raise the required win rate.

## 3. Stop placement comes before target selection

The stop must be placed at a logical invalidation point for the strategy, not moved arbitrarily to manufacture an attractive R:R. Examples:
- Beyond the liquidity sweep extreme where the setup thesis is invalidated.
- Beyond the relevant OB/FVG boundary plus a configurable buffer where justified.
- Beyond the structural swing that invalidates the MSS/BOS thesis.

The stop distance must account for symbol tick size, broker stop-level constraints, volatility, spread, and likely slippage. If a logical stop makes position size too small for broker minimum volume, or the trade's cost-adjusted expectancy is poor, return WAIT. Never tighten a stop merely to pass an R:R threshold.

## 4. Target selection

Targets should come from market structure and liquidity, not from a fixed multiple alone:
- Opposing external liquidity: prior swing high/low, equal highs/lows, prior day/week levels.
- Internal liquidity or a nearer opposing pool.
- A higher-timeframe POI or range boundary where relevant.
- A strategy-defined measured exit or trailing rule, but only if tested.

For each target, estimate the distance and whether intervening structure, nearby opposing liquidity, session close, or event risk makes it unrealistic. The engine may use partial exits only under a tested rule. Record the planned target map and the actual exit method.

If the nearest logical target gives insufficient net reward after costs, reject the trade rather than inventing a distant target to achieve 1:3.

## 5. Cost-adjusted R:R

Calculate expected all-in costs using the broker's actual symbol specifications and recent observed conditions:
- Bid/ask spread at decision and execution.
- Commission on entry and exit.
- Swap/financing for expected holding duration.
- Slippage and likely execution deviation.
- Any other broker fees applicable to the instrument.

Store both:
1. Gross planned R:R from entry/stop/target price distances.
2. Net expected reward and net expected loss after estimated costs, expressed in R.

For market orders, use executable-side prices (ask for buys, bid for sells; reverse for exits) rather than mid-price. For pending orders, account for the order type and possible gap/partial-fill behavior.

A stop order is not a guaranteed maximum loss: gaps, fast markets, and slippage can produce worse fills. The risk engine must allow for this uncertainty and block trades when spread/slippage exceeds policy.

## 6. Position sizing

The deterministic risk engine calculates volume only after the entry, stop and account risk budget are known.

- Risk budget cash = the lower of current account equity × configured risk fraction and the configured absolute cash cap. For the current $20 demo-account example, the policy is a maximum of 25% of equity and an absolute $5 per-trade cap. The AI may select less than this ceiling; $5 is never a required risk amount.
- Demo risk selection is evidence-led, not a fixed promise: smaller valid setups receive smaller budgets; only exceptional, fully evidenced setups may approach the cap. Do not convert a subjective AI confidence label directly into a risk amount.
- Estimate the loss for one lot/contract from the actual entry-to-stop distance using broker tick size, tick value, contract size, account currency conversion, and expected costs.
- Volume = risk budget cash / estimated loss per one lot.
- Round volume DOWN to the broker's permitted volume step.
- Recalculate projected loss after rounding. Reject if minimum lot exceeds risk budget or if stop/volume rules cannot be satisfied.
- Reconcile the final requested risk with actual fill price and actual stop.

Never calculate FX lot size from pip assumptions alone. Read symbol specifications from MT5 because tick values, contract sizes, account currency conversion, and volume steps differ across instruments and brokers.

## 7. Strategy-specific R:R evaluation

SLP, SMC and ICT modules propose their own structurally justified stop and liquidity/POI targets. The shared risk-reward evaluator then:
1. Validates entry, stop and target direction.
2. Computes gross R:R.
3. Estimates costs and net R outcomes.
4. Checks target feasibility against mapped liquidity and structure.
5. Looks up out-of-sample performance for the same module/version, symbol, session, and setup class when enough observations exist.
6. Estimates expectancy and uncertainty; if evidence is insufficient, label it unvalidated and keep execution disabled.
7. Sends the candidate to the deterministic risk gate.

Do not use an AI-generated confidence percentage as a substitute for measured win rate. If the performance sample is small or unstable, use conservative estimates and WAIT rather than presenting false precision.

## 8. Partial take-profit, breakeven and trailing stops

These management rules change the distribution of outcomes and must be tested as part of the strategy, not improvised by the AI:
- Partial close: calculate weighted realized R using the fraction closed at each price, with remaining quantity tracked separately.
- Move stop to breakeven: only after an explicit strategy trigger; include spread, commission and swap, because entry price is not necessarily true net breakeven.
- Trailing stop: define the exact swing/ATR/structure rule and update frequency; record every modification and resulting R.
- Early exit: require a defined invalidation, opposing signal, time stop, or risk event. Log the reason.
- Never widen the initial stop to increase room after entry unless a separately tested rule explicitly permits it; default policy is never widen risk.

## 9. Portfolio-level risk

A trade can pass individual R:R and still be unsafe at portfolio level. Before authorizing an order, calculate:
- Current open risk to stops, including correlated instruments and same-direction exposures.
- Daily realized and unrealized P/L relative to the daily loss cap.
- Equity drawdown from the configured high-water mark.
- Total margin usage and free margin.
- Maximum positions and exposure by symbol/currency/asset group.
- Pending orders that could trigger concurrently.

The existing demo risk policy was initialized at 0.5% risk per trade, 2% max daily loss, 10% max drawdown, and 3 maximum open positions, with autonomous trading disabled and emergency stop enabled. Always read the current policy from the database at decision time. These are configuration values, not a recommendation or authorization to trade. Missing/stale policy, disabled autonomy, emergency stop, or any breached limit means BLOCK.

## 10. Validation and research protocol

For every strategy module and symbol/session:
- Use historical replay with no look-ahead or repainting.
- Model realistic spread, commission, swaps and slippage from the Headway demo feed.
- Record planned R:R, realized net R, maximum favourable excursion (MFE), maximum adverse excursion (MAE), time-to-target, time-to-stop, partial-exit effects, and skipped-trade outcomes.
- Evaluate expectancy, win rate, average win/loss, profit factor, drawdown, losing streaks, turnover, and confidence intervals.
- Split data chronologically into development, validation, and untouched out-of-sample periods; use walk-forward testing.
- Compare target rules (liquidity-based, fixed-R, partial/trailing) without selecting solely on best in-sample return.
- Test robustness across market regimes, instruments, sessions and spread conditions.
- Run demo forward tests and reconcile each planned order with broker fills.

No universal minimum R:R such as 1:2 or 1:3 is hardcoded. A candidate threshold may be configured only after evidence shows it improves net expectancy and drawdown out of sample. Report sample size and uncertainty with every performance statistic.

## 11. Engine output contract

Every candidate's risk-reward evaluation must include:
- entry, initial stop, target(s), and structural rationale;
- gross planned R:R and cost-adjusted estimated R:R;
- estimated cash risk, volume, and all-in cost assumptions;
- expected value/expectancy source and sample size, if available;
- target feasibility and conflicting liquidity/structure;
- account-level risk before and after the proposed trade;
- decision: PASS, REJECT, or INSUFFICIENT DATA;
- explicit reasons.

The AI may explain the evaluation but cannot change the risk budget, bypass a failed gate, or issue an order without a complete approved risk decision.

## 12. Demo risk policy and structural-stop rule

The AI may select the cash risk for an otherwise valid setup, but it must never select the stop distance to fit that cash amount. First determine the structural invalidation level, including a justified buffer; then calculate volume from the actual broker contract and tick specifications. XAUUSD and BTCUSD must use the exact symbol specifications supplied by the connected MT5 broker. If the correct stop and minimum permitted volume would exceed the cash-risk ceiling, skip the trade. If symbol specifications, live bid/ask, spread, commission, or slippage inputs are missing, return INSUFFICIENT DATA and do not fabricate volume.

The $5 maximum is a ceiling, not a default. The strategy must still qualify independently, and one open position is allowed under the current demo policy. A daily loss cap, drawdown cap, emergency stop, and margin gate apply independently; whichever limit is reached first blocks new entries.

## 13. Current implementation boundary

The current VoidTrades Gemini endpoint is analysis-only and the Headway MT5 EA is read-only. The demo cash-risk caps are stored in Neon and exposed through the account API, and Gemini is instructed to respect structural stops and those caps. This is not yet a broker-connected deterministic position-sizing engine: position sizing, live cost modelling, order execution, partial exits, and autonomous risk controls are not implemented. Autonomous execution must remain disabled until broker symbol specifications and market data are ingested, the deterministic risk gate is coded, and the complete system is tested and demo-validated.
