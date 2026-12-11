# Pump.fun Sharpest Sprint Bot

[![make.fun](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/shincanx/pumpfun-sharpest-sprint-bot/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/shincanx/pumpfun-sharpest-sprint-bot/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)

An autonomous Pump.fun paper-trading bot built for the
[make.fun bounty "Pump.fun 6h Paper Sprint: Sharpest Trading Bot Wins"](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3).
It manages a 10 SOL paper portfolio under the make.fun pumpfun-replay/v2
harness and is ranked by net PnL.

## Strategy

Two legs, one entry per coin, at most five open positions:

- **Whale leg** — a coin up 3x from creation whose triggering trade is a
  single buy of at least 8 SOL gets a large position (the harness cap of 1%
  of real reserves usually binds), taking profit at +100% with a -12% stop.
- **Broad leg** — any coin up 3x gets a guardrail-minimum 0.0105 SOL
  position (+15% take profit, -12% stop) so the 20-coin breadth guardrail
  is met cheaply. If distinct coins fall behind the pace a 6-hour window
  needs, the broad trigger steps down until 26 coins are banked.

## Run

Node 22+, no dependencies: `node main.ts` speaks the agent-fun/replay/v2
protocol on stdin/stdout via the vendored shim in `vendor/makefun-bot.ts`.
