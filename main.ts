// Sharp Whale Sprint: a two-leg Pump.fun momentum bot for the make.fun
// pumpfun-replay/v2 harness (10 SOL paper portfolio, max 5 open positions,
// guardrail: >=0.01 SOL round trips on >=20 coins, net PnL ranked).
//
// Leg 1 "whale": a coin whose price has tripled from creation AND whose
// triggering trade is a single buy of at least 8 SOL. Dev-window analysis
// showed completers concentrate in that bucket and a -12% stop separates
// them from coins that die. Size is deliberately large (the harness cap of
// 1% of real reserves binds first); take profit at +100%, stop at -12%.
//
// Leg 2 "broad": any coin that triples, bought at the guardrail minimum
// size so breadth costs little; take profit at +15%, stop at -12%. If the
// distinct-coin count falls behind the pace needed for 20+ coins in a
// 6-hour final window, the broad trigger steps down (3x -> 2x -> 1.6x)
// until 26 distinct coins are banked, then returns to 3x.
//
// One entry per coin, ever: re-entering after an exit chased late momentum
// and lost money in every dev subsample. Deterministic: no clock, no
// randomness, iteration only over insertion-ordered maps and batch events.

import { runBot, LAMPORTS_PER_SOL, type BotState, type Batch, type OrderInput } from './vendor/makefun-bot.ts';

const CONFIG = {
  whaleTriggerMult: 3.0,
  whaleMinBuySol: 8,
  whaleSizeLamports: 600_000_000n, // 0.6 SOL; 1%-of-reserve cap usually binds
  whaleTakeProfit: 1.0,
  whaleStopLoss: 0.12,
  broadTriggerMult: 3.0,
  broadSizeLamports: 10_500_000n, // 0.0105 SOL, just over the 0.01 guardrail
  broadTakeProfit: 0.15,
  broadStopLoss: 0.12,
  buySlippageBps: 3000,
  sellSlippageBps: 5000,
  feeHaircut: 0.9875, // protocol 95bps + creator 30bps, for exit valuation
  finalWindowSlots: 54_000, // ~6h at 0.4s/slot
  breadthTarget: 26,
};

interface CoinInfo {
  startPrice: number;
  entered: boolean;
  leg: 'whale' | 'broad' | null;
}

const coins = new Map<string, CoinInfo>();
const tradedMints = new Set<string>();
let firstSlot = -1;

function curvePrice(state: BotState, mint: string): number | null {
  const curve = state.curves.get(mint);
  if (!curve || curve.virtual_token_reserves === 0n) return null;
  return Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
}

function broadTrigger(state: BotState): number {
  const distinct = tradedMints.size;
  if (distinct >= CONFIG.breadthTarget || firstSlot < 0) return CONFIG.broadTriggerMult;
  const elapsed = Math.max(0, state.slot - firstSlot);
  const needed = (CONFIG.breadthTarget * elapsed) / CONFIG.finalWindowSlots;
  if (distinct >= needed) return CONFIG.broadTriggerMult;
  return distinct < needed * 0.6 ? 1.6 : 2.0;
}

function onBatch(state: BotState, batch: Batch): OrderInput[] {
  if (firstSlot < 0) firstSlot = batch.slot;
  const orders: OrderInput[] = [];
  const maxOrders = state.hello.caps.max_orders_per_batch;
  const maxPositions = state.hello.caps.max_open_positions;
  let committed = state.committedPositionCount();
  let freeCash = state.freeCashLamports();
  const txFee = state.txFeeLamports();

  for (const fill of batch.fills) {
    if (fill.side === 'buy' && fill.status === 'filled') tradedMints.add(fill.mint);
  }

  // Exits first: take profit / stop loss per leg, valued at latest reserves.
  const selling = new Set<string>();
  for (const [mint, holding] of state.positions) {
    if (orders.length >= maxOrders) break;
    const price = curvePrice(state, mint);
    if (price === null) continue;
    const curve = state.curves.get(mint);
    if (curve?.complete) continue;
    const value = Number(holding.token_amount) * price * CONFIG.feeHaircut;
    const ret = value / Number(holding.cost_lamports) - 1;
    const leg = coins.get(mint)?.leg ?? 'broad';
    const tp = leg === 'whale' ? CONFIG.whaleTakeProfit : CONFIG.broadTakeProfit;
    const sl = leg === 'whale' ? CONFIG.whaleStopLoss : CONFIG.broadStopLoss;
    if (ret >= tp || ret <= -sl) {
      orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: CONFIG.sellSlippageBps });
      selling.add(mint);
    }
  }

  // Entries from this batch's trades, in chain order.
  const trigger = broadTrigger(state);
  for (const event of batch.events) {
    if (orders.length >= maxOrders) break;
    if (event.event === 'CreateEvent') {
      const vt = Number(event.virtual_token_reserves);
      if (vt > 0 && !coins.has(event.mint)) {
        coins.set(event.mint, {
          startPrice: Number(event.virtual_quote_reserves) / vt,
          entered: false,
          leg: null,
        });
      }
      continue;
    }
    if (event.event !== 'TradeEvent') continue;
    const info = coins.get(event.mint);
    if (!info || info.entered || selling.has(event.mint)) continue;
    if (state.positions.has(event.mint)) continue;
    const price = curvePrice(state, event.mint);
    if (price === null || info.startPrice <= 0) continue;
    const mult = price / info.startPrice;
    const buySol = Number(BigInt(event.sol_amount)) / Number(LAMPORTS_PER_SOL);
    const whaleSignal = mult >= CONFIG.whaleTriggerMult && event.is_buy && buySol >= CONFIG.whaleMinBuySol;
    const broadSignal = mult >= trigger;
    if (!whaleSignal && !broadSignal) continue;
    if (committed >= maxPositions) continue;
    const cap = state.maxBuyLamports(event.mint);
    const wanted = whaleSignal ? CONFIG.whaleSizeLamports : CONFIG.broadSizeLamports;
    const amount = wanted < cap ? wanted : cap;
    const minimum = whaleSignal ? 50_000_000n : CONFIG.broadSizeLamports;
    if (amount < minimum) continue;
    if (freeCash < amount + txFee) continue;
    orders.push({ side: 'buy', mint: event.mint, quote_lamports: amount, max_slippage_bps: CONFIG.buySlippageBps });
    info.entered = true;
    info.leg = whaleSignal ? 'whale' : 'broad';
    tradedMints.add(event.mint);
    committed += 1;
    freeCash -= amount + txFee;
  }

  return orders;
}

await runBot({ onBatch });
