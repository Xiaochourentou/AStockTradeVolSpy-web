import { fetchTape } from "./tencent";
import { assembleTape } from "./compute";
import { getMarketTape, getReplayDates } from "./functions";
import type { MarketScope } from "./scopes";
import type { Tape } from "./types";

function withSinaYesterday(live: Tape, baseline: Tape): Tape {
  if (baseline.yestSource !== "sina" || baseline.tradeDate !== live.tradeDate) return live;
  const yestByHhmm = new Map(baseline.minutes.map((minute) => [minute.hhmm, minute.yestAmountDelta]));
  let gapCum = 0;
  let amountCum = 0;
  const minutes = live.minutes.map((minute) => {
    const yestAmountDelta = yestByHhmm.get(minute.hhmm) ?? minute.yestAmountDelta;
    const gapDelta = minute.amountDelta - yestAmountDelta;
    gapCum += gapDelta;
    amountCum += minute.amountDelta;
    return { ...minute, yestAmountDelta, gapDelta, gapCum, amountCum };
  });
  return assembleTape({
    asOf: live.asOf,
    asOfLabel: live.asOfLabel,
    tradeDate: live.tradeDate,
    prevTradeDate: baseline.prevTradeDate || live.prevTradeDate,
    marketStatus: live.marketStatus,
    source: live.source,
    replay: false,
    market: live.market,
    marketLabel: live.marketLabel,
    boardTitle: live.boardTitle,
    amountLabel: live.amountLabel,
    indexLabel: live.indexLabel,
    caption: live.caption,
    yestComplete: true,
    yestSource: "sina",
    yellowNote: live.yellowNote,
    indices: live.indices,
    minutes,
    breadth: live.breadth,
  });
}

export async function loadTape(
  scope: MarketScope = "overview",
  date?: string | null,
  fresh = false,
  fuyaoKey = "",
): Promise<Tape> {
  if (date) return getMarketTape({ data: { scope, date, fresh, fuyaoKey } });
  const serverTape = getMarketTape({ data: { scope, fresh, fuyaoKey } }).catch(() => null);
  try {
    const clientTape = await fetchTape(scope, fresh, fuyaoKey);
    if (clientTape.yestSource === "sina") return clientTape;
    const baseline = await serverTape;
    return baseline ? withSinaYesterday(clientTape, baseline) : clientTape;
  } catch (clientErr) {
    const baseline = await serverTape;
    if (baseline) return baseline;
    throw clientErr instanceof Error ? clientErr : new Error("行情获取失败");
  }
}

export async function loadReplayDates(): Promise<string[]> {
  return getReplayDates();
}
