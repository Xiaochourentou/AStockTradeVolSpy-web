import { yi } from "@/lib/utils";
import { TRADING_MINUTES, formatYmd, hhmmToLabel } from "./shanghai";
import type {
  Inflection,
  GapMark,
  MajorTurn,
  MinuteBar,
  Tape,
  TapeEvent,
  VolumeInterval,
  VolumePriceSpan,
  IndexSnap,
  MarketStatus,
} from "./types";

export type RawMinute = {
  hhmm: string;
  price: number;
  volumeDelta: number;
  amountDelta: number;
};

export type RawSession = {
  date: string;
  prevClose: number;
  minutes: RawMinute[];
};

function mapByHhmm(rows: RawMinute[]): Map<string, RawMinute> {
  const m = new Map<string, RawMinute>();
  for (const r of rows) m.set(r.hhmm, r);
  return m;
}

export function indexVwap(session: RawSession): RawSession {
  let vol = 0;
  let pxVol = 0;
  return {
    date: session.date,
    prevClose: session.prevClose,
    minutes: session.minutes.map((m) => {
      vol += m.volumeDelta;
      pxVol += m.price * m.volumeDelta;
      return {
        hhmm: m.hhmm,
        price: vol > 0 ? pxVol / vol : m.price,
        volumeDelta: 0,
        amountDelta: 0,
      };
    }),
  };
}

export function buildMinutes(args: {
  white: RawSession;
  yellow: RawSession;
  todayLegs: RawSession[];
  yestLegs: RawSession[];
}): MinuteBar[] {
  const whiteMap = mapByHhmm(args.white.minutes);
  const yellowMap = mapByHhmm(args.yellow.minutes);
  const todayMaps = args.todayLegs.map((s) => mapByHhmm(s.minutes));
  const yestMaps = args.yestLegs.map((s) => mapByHhmm(s.minutes));

  const whitePrev = args.white.prevClose;

  const bars: MinuteBar[] = [];
  let gapCum = 0;
  let amountCum = 0;
  let lastWhite = args.white.minutes[0]?.price ?? whitePrev;
  let lastYellowPx = args.yellow.minutes[0]?.price || 0;

  for (const hhmm of TRADING_MINUTES) {
    const w = whiteMap.get(hhmm);
    const y = yellowMap.get(hhmm);
    if (w) lastWhite = w.price;
    if (y && y.price > 0) lastYellowPx = y.price;

    const yellow = lastYellowPx > 0 ? lastYellowPx : lastWhite;

    const amountDelta = todayMaps.reduce((s, m) => s + (m.get(hhmm)?.amountDelta ?? 0), 0);
    const yestAmountDelta = yestMaps.reduce((s, m) => s + (m.get(hhmm)?.amountDelta ?? 0), 0);
    const gapDelta = amountDelta - yestAmountDelta;
    gapCum += gapDelta;
    amountCum += amountDelta;

    bars.push({
      hhmm,
      label: hhmmToLabel(hhmm),
      white: lastWhite,
      yellow,
      amountDelta,
      yestAmountDelta,
      gapDelta,
      gapCum,
      amountCum,
    });
  }

  return bars;
}

export function lastTradedIndex(minutes: MinuteBar[]): number {
  let last = 0;
  for (let i = 0; i < minutes.length; i++) {
    if (minutes[i].amountDelta > 0) last = i;
  }
  return last;
}

export function buildIntervals(minutes: MinuteBar[], until: number): VolumeInterval[] {
  const eps = 8_000_000;
  const intervals: VolumeInterval[] = [];
  let i = 0;
  while (i <= until) {
    const sign = Math.abs(minutes[i].gapDelta) < eps ? 0 : Math.sign(minutes[i].gapDelta);
    if (sign === 0) {
      i += 1;
      continue;
    }
    let j = i;
    let sum = 0;
    while (j <= until) {
      const s = Math.abs(minutes[j].gapDelta) < eps ? sign : Math.sign(minutes[j].gapDelta);
      if (s !== sign) break;
      sum += minutes[j].gapDelta;
      j += 1;
    }
    intervals.push({
      start: minutes[i].label,
      end: minutes[j - 1].label,
      startIdx: i,
      endIdx: j - 1,
      minutes: j - i,
      sumYi: yi(sum),
      speedYi: j - i > 0 ? yi(sum) / (j - i) : 0,
      kind: sign > 0 ? "up" : "down",
    });
    i = j;
  }
  return intervals.filter((it) => Math.abs(it.sumYi) >= 0.4);
}

function windowStats(minutes: MinuteBar[], until: number, win: number) {
  const from = Math.max(0, until - win);
  const start = minutes[from];
  const end = minutes[until];
  let yest = 0;
  for (let i = from + 1; i <= until; i++) {
    yest += minutes[i].yestAmountDelta;
  }
  const gap = end.gapCum - start.gapCum;
  const amount = end.amountCum - start.amountCum;
  const pricePts = end.white - start.white;
  const pricePct = start.white > 0 ? (pricePts / start.white) * 100 : 0;
  return { from, start, end, gap, amount, yest, pricePts, pricePct };
}

type TapeScale = {
  yestMin: number;
  gapStall: number;
  gapStabilize: number;
  swingYi: number;
  legFloor: number;
  burstFloor: number;
  bandFloor: number;
  turnGap: number;
  markYi: number;
  noun: string;
};

const INDEX_SCALE: TapeScale = {
  yestMin: 4e7,
  gapStall: 2,
  gapStabilize: 1.2,
  swingYi: 45,
  legFloor: 160,
  burstFloor: 120,
  bandFloor: 40,
  turnGap: 20,
  markYi: 8,
  noun: "指数",
};

function stockScale(minutes: MinuteBar[], until: number): TapeScale {
  const amountYi = Math.max(0.2, yi(minutes[until]?.amountCum ?? 0));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= until; i++) {
    const g = yi(minutes[i].gapCum);
    if (g < lo) lo = g;
    if (g > hi) hi = g;
  }
  const span = Math.max(0.2, hi - lo);
  return {
    yestMin: Math.max(5e5, (minutes[until]?.amountCum ?? 0) * 0.015),
    gapStall: Math.max(0.03, amountYi * 0.015),
    gapStabilize: Math.max(0.03, amountYi * 0.012),
    swingYi: Math.max(0.08, span * 0.22),
    legFloor: Math.max(0.12, span * 0.2),
    burstFloor: Math.max(0.06, span * 0.08),
    bandFloor: Math.max(0.04, span * 0.12),
    turnGap: Math.max(0.05, span * 0.08),
    markYi: Math.max(0.05, span * 0.12),
    noun: "股价",
  };
}

function classifyVolumePrice(minutes: MinuteBar[], i: number, scale: TapeScale = INDEX_SCALE): "stall" | "stabilize" | null {
  if (i < 25) return null;
  const cur = windowStats(minutes, i, 20);
  const prev = windowStats(minutes, i - 20, 20);
  const openPx = minutes.find((m) => m.white > 0)?.white ?? 0;
  const dayPct = openPx > 0 ? ((minutes[i].white - openPx) / openPx) * 100 : 0;
  const yestOk = cur.yest > scale.yestMin;
  const ratio = yestOk ? cur.amount / cur.yest : cur.gap > 0 ? 1.3 : 0.7;
  const gapYi = yi(cur.gap);
  const vsPrev = prev.amount > 0 ? cur.amount / prev.amount : 1;
  const stall =
    yestOk &&
    ratio >= 1.22 &&
    vsPrev >= 1.12 &&
    gapYi >= scale.gapStall &&
    cur.pricePct <= 0.05 &&
    cur.pricePct >= -0.3;
  if (stall) return "stall";

  let low = Infinity;
  for (let k = cur.from; k <= i; k++) {
    if (minutes[k].white > 0 && minutes[k].white < low) low = minutes[k].white;
  }
  const bounce = low < Infinity && low > 0 ? ((minutes[i].white - low) / low) * 100 : 0;
  const recentLow = Math.min(...[0, 1, 2, 3, 4].map((n) => minutes[i - n]?.white || Infinity));
  const priorLow = Math.min(...[5, 6, 7, 8, 9].map((n) => minutes[Math.max(0, i - n)]?.white || Infinity));
  const makingLow = recentLow <= priorLow * 0.9995;
  const stabilize =
    yestOk &&
    dayPct <= -0.25 &&
    prev.pricePct <= -0.12 &&
    ratio <= 0.78 &&
    vsPrev <= 0.85 &&
    gapYi <= -scale.gapStabilize &&
    cur.pricePct >= -0.02 &&
    bounce >= 0.06 &&
    !makingLow;
  return stabilize ? "stabilize" : null;
}

function spanDetail(minutes: MinuteBar[], kind: "stall" | "stabilize", from: number, to: number, noun = "指数"): string {
  const cur = windowStats(minutes, to, 20);
  const ratio = cur.yest > 0 ? cur.amount / cur.yest : 1;
  const gapYi = yi(cur.gap);
  const open = minutes.find((m) => m.white > 0)?.white ?? 0;
  const dayPct = open > 0 ? ((minutes[to].white - open) / open) * 100 : 0;
  const range = `${minutes[from].label}–${minutes[to].label}`;
  if (kind === "stall") {
    return `${range} 放量 ${((ratio - 1) * 100).toFixed(0)}%（${gapYi >= 0 ? "+" : ""}${gapYi.toFixed(0)}亿），${noun} ${cur.pricePct >= 0 ? "+" : ""}${cur.pricePct.toFixed(2)}%`;
  }
  return `${range} 缩量 ${((1 - ratio) * 100).toFixed(0)}%（${gapYi.toFixed(0)}亿），${noun} ${cur.pricePct >= 0 ? "+" : ""}${cur.pricePct.toFixed(2)}%，日内 ${dayPct >= 0 ? "+" : ""}${dayPct.toFixed(2)}%`;
}

export function detectVolumePrice(
  minutes: MinuteBar[],
  until: number,
  scale: TapeScale = INDEX_SCALE,
): {
  stall: boolean;
  stabilize: boolean;
  stallDetail: string;
  stabilizeDetail: string;
  spans: VolumePriceSpan[];
} {
  const spans: VolumePriceSpan[] = [];
  let open: { kind: "stall" | "stabilize"; from: number } | null = null;
  const flush = (to: number) => {
    if (!open || to - open.from < (open.kind === "stabilize" ? 4 : 2)) {
      open = null;
      return;
    }
    spans.push({
      kind: open.kind,
      fromIdx: open.from,
      toIdx: to,
      fromTime: minutes[open.from].label,
      toTime: minutes[to].label,
      detail: spanDetail(minutes, open.kind, open.from, to, scale.noun),
    });
    open = null;
  };
  for (let i = 20; i <= until; i++) {
    const kind = classifyVolumePrice(minutes, i, scale);
    if (open && kind === open.kind) continue;
    if (open) flush(i - 1);
    if (kind) open = { kind, from: i };
  }
  if (open) flush(until);

  const active = spans.filter((span) => span.toIdx >= until - 1);
  const stallSpan = active.find((span) => span.kind === "stall");
  const stabilizeSpan = active.find((span) => span.kind === "stabilize");
  return {
    stall: Boolean(stallSpan),
    stabilize: Boolean(stabilizeSpan),
    stallDetail: stallSpan?.detail ?? "",
    stabilizeDetail: stabilizeSpan?.detail ?? "",
    spans,
  };
}

function slope(minutes: MinuteBar[], end: number, window: number): number {
  const a = Math.max(0, end - window);
  return minutes[end].gapCum - minutes[a].gapCum;
}

function speedsAround(minutes: MinuteBar[], idx: number, until: number, win = 8) {
  const before = slope(minutes, idx, win);
  const afterEnd = Math.min(until, idx + win);
  const span = Math.max(1, afterEnd - idx);
  const after = minutes[afterEnd].gapCum - minutes[idx].gapCum;
  return {
    beforeSpeedYi: yi(before) / win,
    afterSpeedYi: yi(after) / span,
    turnYi: yi(after),
  };
}

export function detectInflections(minutes: MinuteBar[], until: number, scale: TapeScale = INDEX_SCALE): Inflection[] {
  if (until < 16) return [];
  const look = 12;
  const minSwingYi = scale.swingYi;
  const minSep = 12;
  const raw: { i: number; kind: "max" | "min"; swing: number }[] = [];

  for (let i = 8; i <= until; i++) {
    const lo = Math.max(0, i - look);
    const hi = Math.min(until, i + look);
    if (hi - lo < look) continue;
    let mx = -Infinity;
    let mn = Infinity;
    let mxI = lo;
    let mnI = lo;
    for (let j = lo; j <= hi; j++) {
      const g = minutes[j].gapCum;
      if (g >= mx) {
        mx = g;
        mxI = j;
      }
      if (g <= mn) {
        mn = g;
        mnI = j;
      }
    }
    const swing = yi(mx - mn);
    if (swing < minSwingYi) continue;
    if (mxI === i) raw.push({ i, kind: "max", swing });
    if (mnI === i) raw.push({ i, kind: "min", swing });
  }

  const picked: typeof raw = [];
  for (const r of raw) {
    const last = picked[picked.length - 1];
    if (!last || r.i - last.i >= minSep) picked.push(r);
    else if (r.swing > last.swing) picked[picked.length - 1] = r;
  }

  const atClose = minutes[until]?.hhmm === "1500";
  const need = atClose ? 2 : 6;

  return picked
    .map((p) => {
      const from: "up" | "down" = p.kind === "max" ? "up" : "down";
      const to: "up" | "down" = p.kind === "max" ? "down" : "up";
      const spd = speedsAround(minutes, p.i, until, 8);
      const reversed =
        (to === "down" && spd.afterSpeedYi < -0.3) || (to === "up" && spd.afterSpeedYi > 0.3);
      const atEdge = p.i <= 10 || p.i >= until - 2;
      if (!reversed && !atEdge) return null;
      const confirmed = until >= p.i + need && reversed;
      return {
        idx: p.i,
        time: minutes[p.i].label,
        gapYi: yi(minutes[p.i].gapCum),
        confirmed,
        confirmTime: confirmed ? minutes[Math.min(until, p.i + 6)].label : null,
        from,
        to,
        ...spd,
      } satisfies Inflection;
    })
    .filter((x): x is Inflection => x !== null);
}

export function detectInflection(minutes: MinuteBar[], until: number): Inflection | null {
  const all = detectInflections(minutes, until);
  return all[all.length - 1] ?? null;
}

export function detectMajorTurns(minutes: MinuteBar[], until: number, scale: TapeScale = INDEX_SCALE): MajorTurn[] {
  if (until < 25) return [];
  const g = (i: number) => yi(minutes[i].gapCum);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= until; i++) {
    const v = g(i);
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const legMin = Math.max(scale.legFloor, (hi - lo) * 0.18);
  const burstMin = Math.max(scale.burstFloor, (hi - lo) * 0.06);
  const lookBack = 20;
  const horizon = 10;
  const raw: MajorTurn[] = [];

  for (let i = lookBack; i <= until - horizon; i++) {
    const here = g(i);
    let backMin = Infinity;
    let backMax = -Infinity;
    for (let j = i - lookBack; j <= i; j++) {
      const v = g(j);
      if (v < backMin) backMin = v;
      if (v > backMax) backMax = v;
    }
    const band = Math.max(scale.bandFloor, (backMax - backMin) * 0.5);
    const nearLow = here <= backMin + band;
    const nearHigh = here >= backMax - band;
    const soon = g(i + horizon) - here;
    const prior = here - g(i - lookBack);

    if (nearLow && soon >= burstMin && prior < soon * 0.55) {
      let peak = here;
      let peakI = i;
      for (let j = i + 1; j <= until; j++) {
        const v = g(j);
        if (v >= peak) {
          peak = v;
          peakI = j;
        }
      }
      const leg = peak - here;
      if (leg < Math.max(legMin, soon) || peakI - i < horizon) continue;
      raw.push({
        idx: i,
        endIdx: peakI,
        time: minutes[i].label,
        endTime: minutes[peakI].label,
        to: "up",
        gapYi: here,
        legYi: leg,
        burstYi: soon,
      });
    } else if (nearHigh && soon <= -burstMin && prior > soon * 0.55) {
      let trough = here;
      let troughI = i;
      for (let j = i + 1; j <= until; j++) {
        const v = g(j);
        if (v <= trough) {
          trough = v;
          troughI = j;
        }
      }
      const leg = here - trough;
      if (leg < Math.max(legMin, -soon) || troughI - i < horizon) continue;
      raw.push({
        idx: i,
        endIdx: troughI,
        time: minutes[i].label,
        endTime: minutes[troughI].label,
        to: "down",
        gapYi: here,
        legYi: -leg,
        burstYi: soon,
      });
    }
  }

  const kept: MajorTurn[] = [];
  for (const turn of raw) {
    const prev = kept[kept.length - 1];
    if (!prev || turn.to !== prev.to || turn.idx - prev.idx > 25) {
      kept.push(turn);
      continue;
    }
    if (turn.to === "up" && turn.gapYi < prev.gapYi - scale.turnGap) kept[kept.length - 1] = turn;
    if (turn.to === "down" && turn.gapYi > prev.gapYi + scale.turnGap) kept[kept.length - 1] = turn;
  }
  return kept;
}

export function buildGapMarks(
  minutes: MinuteBar[],
  until: number,
  inflections: Inflection[],
  peak: { time: string; gapYi: number },
  trough: { time: string; gapYi: number },
  majorTurns: MajorTurn[] = [],
  markYi = 8,
): GapMark[] {
  const marks: GapMark[] = [];
  const peakIdx = minutes.findIndex((m) => m.label === peak.time);
  const troughIdx = minutes.findIndex((m) => m.label === trough.time);

  const nearInflection = (idx: number) => inflections.find((inf) => Math.abs(inf.idx - idx) <= 3);

  if (peakIdx >= 0 && peakIdx <= until && Math.abs(peak.gapYi) >= markYi) {
    const hit = nearInflection(peakIdx);
    const spd = hit ?? speedsAround(minutes, peakIdx, until);
    marks.push({
      kind: "peak",
      idx: peakIdx,
      time: peak.time,
      gapYi: peak.gapYi,
      title: hit ? `峰值 · ${hit.from === "up" ? "放量转缩量" : "缩量转放量"}` : "峰值",
      from: hit?.from ?? null,
      to: hit?.to ?? null,
      beforeSpeedYi: spd.beforeSpeedYi,
      afterSpeedYi: spd.afterSpeedYi,
      turnYi: spd.turnYi,
      confirmed: hit?.confirmed ?? true,
      confirmTime: hit?.confirmTime ?? null,
    });
  }

  if (troughIdx >= 8 && troughIdx <= until && Math.abs(trough.gapYi) >= markYi && Math.abs(troughIdx - peakIdx) > 3) {
    const hit = nearInflection(troughIdx);
    const spd = hit ?? speedsAround(minutes, troughIdx, until);
    marks.push({
      kind: "trough",
      idx: troughIdx,
      time: trough.time,
      gapYi: trough.gapYi,
      title: hit ? `谷值 · ${hit.from === "up" ? "放量转缩量" : "缩量转放量"}` : "谷值",
      from: hit?.from ?? null,
      to: hit?.to ?? null,
      beforeSpeedYi: spd.beforeSpeedYi,
      afterSpeedYi: spd.afterSpeedYi,
      turnYi: spd.turnYi,
      confirmed: hit?.confirmed ?? true,
      confirmTime: hit?.confirmTime ?? null,
    });
  }

  for (const inf of inflections) {
    if (marks.some((m) => Math.abs(m.idx - inf.idx) <= 3)) continue;
    if (majorTurns.some((turn) => Math.abs(turn.idx - inf.idx) <= 8)) continue;
    marks.push({
      kind: "inflection",
      idx: inf.idx,
      time: inf.time,
      gapYi: inf.gapYi,
      title: inf.from === "up" ? "放量转缩量" : "缩量转放量",
      from: inf.from,
      to: inf.to,
      beforeSpeedYi: inf.beforeSpeedYi,
      afterSpeedYi: inf.afterSpeedYi,
      turnYi: inf.turnYi,
      confirmed: inf.confirmed,
      confirmTime: inf.confirmTime,
    });
  }

  for (const turn of majorTurns) {
    const spd = speedsAround(minutes, turn.idx, until, 15);
    marks.push({
      kind: "major",
      idx: turn.idx,
      time: turn.time,
      gapYi: turn.gapYi,
      title: turn.to === "up" ? "缩量转放量" : "放量转缩量",
      from: turn.to === "up" ? "down" : "up",
      to: turn.to,
      beforeSpeedYi: spd.beforeSpeedYi,
      afterSpeedYi: spd.afterSpeedYi,
      turnYi: turn.legYi,
      confirmed: true,
      confirmTime: turn.endTime,
    });
  }

  return marks.sort((a, b) => a.idx - b.idx);
}

export function buildHeadline(
  minutes: MinuteBar[],
  until: number,
  inflection: Inflection | null,
  volPrice?: { stall: boolean; stabilize: boolean },
  major?: MajorTurn | null,
): { headline: string; detail: string; bias: "up" | "down" | "flat" } {
  const last = minutes[until];
  const gapYi = yi(last.gapCum);
  const recent = slope(minutes, until, 12);
  const bias: "up" | "down" | "flat" = Math.abs(gapYi) < 8 ? "flat" : gapYi > 0 ? "up" : "down";

  if (major) {
    const name = major.to === "up" ? "缩量转放量" : "放量转缩量";
    return {
      headline: name,
      detail: `重要变化 ${major.time} 起，10分钟 ${major.burstYi >= 0 ? "+" : ""}${major.burstYi.toFixed(0)}亿，此后 ${major.legYi >= 0 ? "+" : ""}${major.legYi.toFixed(0)}亿，至 ${major.endTime}`,
      bias: major.to === "up" ? "up" : "down",
    };
  }

  if (inflection && until >= TRADING_MINUTES.indexOf(inflection.time.replace(":", ""))) {
    const turn = inflection.from === "up" ? "放量转缩量" : "缩量转放量";
    const confirm = inflection.confirmed
      ? `${inflection.confirmTime} 确认`
      : "待确认";
    return {
      headline: turn,
      detail: `拐点 ${inflection.time} ${gapYi > 0 ? "+" : ""}${inflection.gapYi.toFixed(0)}亿, ${confirm}`,
      bias,
    };
  }

  if (volPrice?.stall) {
    return { headline: "放量滞涨", detail: `较昨日累计 ${gapYi.toFixed(0)}亿，近20分钟放量但指数未涨`, bias };
  }
  if (volPrice?.stabilize) {
    return { headline: "缩量止跌", detail: `较昨日累计 ${gapYi.toFixed(0)}亿，近20分钟缩量且指数止跌`, bias };
  }

  if (recent > 4e8 && gapYi > 0) {
    return { headline: "放量延续", detail: `较昨日累计 ${gapYi.toFixed(0)}亿（放量）`, bias };
  }
  if (recent < -4e8 && gapYi < 0) {
    return { headline: "缩量延续", detail: `较昨日累计 ${gapYi.toFixed(0)}亿（缩量）`, bias };
  }
  if (gapYi > 12) {
    return { headline: "放量", detail: `较昨日累计 +${gapYi.toFixed(0)}亿（放量）`, bias };
  }
  if (gapYi < -12) {
    return { headline: "缩量", detail: `较昨日累计 ${gapYi.toFixed(0)}亿（缩量）`, bias };
  }
  return { headline: "量能平衡", detail: `较昨日累计 ${gapYi.toFixed(0)}亿`, bias };
}

export function findExtrema(minutes: MinuteBar[], until: number) {
  let peakI = 0;
  let troughI = 0;
  for (let i = 1; i <= until; i++) {
    if (minutes[i].gapCum > minutes[peakI].gapCum) peakI = i;
    if (minutes[i].gapCum < minutes[troughI].gapCum) troughI = i;
  }
  return {
    peak: { time: minutes[peakI].label, gapYi: yi(minutes[peakI].gapCum) },
    trough: { time: minutes[troughI].label, gapYi: yi(minutes[troughI].gapCum) },
  };
}

function lastCross(
  minutes: MinuteBar[],
  until: number,
): { time: string; dir: "up" | "down" } | null {
  for (let i = until; i >= 1; i--) {
    const a = minutes[i - 1].yellow - minutes[i - 1].white;
    const b = minutes[i].yellow - minutes[i].white;
    if (a <= 0 && b > 0) return { time: minutes[i].label, dir: "up" };
    if (a >= 0 && b < 0) return { time: minutes[i].label, dir: "down" };
  }
  return null;
}

export function buildEvents(args: {
  minutes: MinuteBar[];
  until: number;
  inflection: Inflection | null;
  gapYi: number;
  spread: number;
  headline: string;
  volPrice: {
    stall: boolean;
    stabilize: boolean;
    stallDetail: string;
    stabilizeDetail: string;
    spans: VolumePriceSpan[];
  };
  majorTurns: MajorTurn[];
}): TapeEvent[] {
  const events: TapeEvent[] = [];
  const { minutes, until, inflection, gapYi, spread, headline, volPrice, majorTurns } = args;
  const last = minutes[until];

  for (const turn of majorTurns) {
    const name = turn.to === "up" ? "缩量转放量" : "放量转缩量";
    events.push({
      id: `major-${turn.to}-${Math.floor(turn.idx / 15)}`,
      time: turn.time,
      kind: "major",
      title: `重要变化 · ${name}`,
      detail: `${turn.time} 起${name}，10分钟 ${turn.burstYi >= 0 ? "+" : ""}${turn.burstYi.toFixed(0)}亿，至 ${turn.endTime} 共 ${turn.legYi >= 0 ? "+" : ""}${turn.legYi.toFixed(0)}亿`,
      level: "high",
      importance: "important",
    });
  }

  if (inflection) {
    events.push({
      id: `inflection-${inflection.time}-${inflection.to}`,
      time: inflection.time,
      kind: "inflection",
      title: inflection.from === "up" ? "放量转缩量" : "缩量转放量",
      detail: inflection.confirmed
        ? `拐点已确认，累计缺口 ${inflection.gapYi.toFixed(0)}亿`
        : `疑似拐点，累计缺口 ${inflection.gapYi.toFixed(0)}亿，等待确认`,
      level: inflection.confirmed ? "high" : "warn",
      importance: "normal",
    });
  }

  if (volPrice.spans.length) {
    for (const span of volPrice.spans) {
      events.push({
        id: `${span.kind}-${span.fromTime}`,
        time: span.fromTime,
        kind: span.kind,
        title: span.kind === "stall" ? "重要提示 · 放量滞涨" : "重要提示 · 缩量止跌",
        detail: span.detail + (span.toIdx >= until - 1 ? " · 仍在持续" : ""),
        level: "high",
        importance: "important",
      });
    }
  }

  if (Math.abs(gapYi) >= 200) {
    events.push({
      id: `gap-${gapYi > 0 ? "up" : "down"}-${Math.round(gapYi / 50) * 50}`,
      time: last.label,
      kind: "gap",
      title: gapYi > 0 ? "放量缺口扩大" : "缩量缺口扩大",
      detail: `较昨日同期累计 ${gapYi > 0 ? "+" : ""}${gapYi.toFixed(0)}亿`,
      level: Math.abs(gapYi) >= 400 ? "high" : "warn",
      importance: "normal",
    });
  }

  const cross = lastCross(minutes, until);
  if (cross) {
    events.push({
      id: `cross-${cross.time}-${cross.dir}`,
      time: cross.time,
      kind: "cross",
      title: cross.dir === "up" ? "现价跌破均价" : "现价升破均价",
      detail:
        cross.dir === "up"
          ? "黄线上穿白线，指数运行在均价下方"
          : "白线上穿黄线，指数运行在均价上方",
      level: "warn",
      importance: "normal",
    });
  }

  if (Math.abs(spread) >= 12) {
    events.push({
      id: `spread-${spread > 0 ? "pos" : "neg"}`,
      time: last.label,
      kind: "spread",
      title: spread > 0 ? "现价低于均价" : "现价高于均价",
      detail: `黄白差 ${spread > 0 ? "+" : ""}${spread.toFixed(2)} 点（均价 − 指数）`,
      level: Math.abs(spread) >= 20 ? "high" : "info",
      importance: "normal",
    });
  }

  events.push({
    id: `summary-${last.label}`,
    time: last.label,
    kind: "summary",
    title: `量能${headline}`,
    detail: `白 ${last.white.toFixed(2)} ／ 黄 ${last.yellow.toFixed(2)} ／ 缺口 ${gapYi > 0 ? "+" : ""}${gapYi.toFixed(0)}亿`,
    level: "info",
    importance: "normal",
  });

  return events;
}

function stockMoveEvents(minutes: MinuteBar[], until: number): TapeEvent[] {
  const events: TapeEvent[] = [];
  const open = minutes.find((minute) => minute.white > 0)?.white ?? 0;
  if (open <= 0 || until < 1) return events;
  const levels = [3, 5, 7, 9];
  let crossedUp = 0;
  let crossedDown = 0;
  for (let i = 1; i <= until; i++) {
    const pct = ((minutes[i].white - open) / open) * 100;
    for (const level of levels) {
      if (pct >= level && crossedUp < level) {
        crossedUp = level;
        events.push({
          id: `day-up-${level}`,
          time: minutes[i].label,
          kind: "major",
          title: `上涨越过 ${level}%`,
          detail: `现价 ${minutes[i].white.toFixed(2)}，较开盘 +${pct.toFixed(2)}%`,
          level: "high",
          importance: "important",
        });
      }
      if (pct <= -level && crossedDown < level) {
        crossedDown = level;
        events.push({
          id: `day-down-${level}`,
          time: minutes[i].label,
          kind: "major",
          title: `下跌越过 ${level}%`,
          detail: `现价 ${minutes[i].white.toFixed(2)}，较开盘 ${pct.toFixed(2)}%`,
          level: "high",
          importance: "important",
        });
      }
    }
    if (i < 5) continue;
    const base = minutes[i - 5].white;
    const prevBase = minutes[i - 6]?.white ?? 0;
    if (base <= 0) continue;
    const move = ((minutes[i].white - base) / base) * 100;
    const prevMove = prevBase > 0 ? ((minutes[i - 1].white - prevBase) / prevBase) * 100 : 0;
    if (Math.abs(move) >= 2 && Math.abs(prevMove) < 2) {
      const up = move > 0;
      events.push({
        id: `fast-${up ? "up" : "down"}-${minutes[i].hhmm}`,
        time: minutes[i].label,
        kind: "major",
        title: up ? "5分钟快速拉升" : "5分钟快速下跌",
        detail: `5分钟 ${move >= 0 ? "+" : ""}${move.toFixed(2)}%，现价 ${minutes[i].white.toFixed(2)}`,
        level: "high",
        importance: "important",
      });
    }
  }
  return events;
}

export function assembleTape(args: {
  asOf: string;
  asOfLabel: string;
  tradeDate: string;
  prevTradeDate: string;
  marketStatus: MarketStatus;
  source: "live" | "partial";
  replay?: boolean;
  market: Tape["market"];
  marketLabel: string;
  boardTitle: string;
  amountLabel: string;
  indexLabel: string;
  caption: string;
  yestComplete: boolean;
  yestSource?: "sina" | "scaled";
  yellowNote: string;
  indices: Tape["indices"];
  minutes: MinuteBar[];
  breadth: Tape["breadth"];
  profile?: "index" | "stock";
  subject?: "index" | "stock";
  symbol?: string;
}): Tape {
  const until = lastTradedIndex(args.minutes);
  const last = args.minutes[until] ?? args.minutes[0];
  const scale = args.profile === "stock" ? stockScale(args.minutes, until) : INDEX_SCALE;
  const inflections = detectInflections(args.minutes, until, scale);
  const inflection = inflections[inflections.length - 1] ?? null;
  const volPrice = detectVolumePrice(args.minutes, until, scale);
  const majorTurns = detectMajorTurns(args.minutes, until, scale);
  const major = majorTurns[majorTurns.length - 1] ?? null;
  const { headline, detail, bias } = buildHeadline(args.minutes, until, inflection, volPrice, major);
  const { peak, trough } = findExtrema(args.minutes, until);
  const gapMarks = buildGapMarks(args.minutes, until, inflections, peak, trough, majorTurns, scale.markYi);
  const gapYi = yi(last?.gapCum ?? 0);
  const spread = (last?.yellow ?? 0) - (last?.white ?? 0);
  const intervals = buildIntervals(args.minutes, until);
  const events = buildEvents({
    minutes: args.minutes,
    until,
    inflection,
    gapYi,
    spread,
    headline,
    volPrice,
    majorTurns,
  });
  if (args.profile === "stock") events.push(...stockMoveEvents(args.minutes, until));

  const yestAmountYi = yi(
    args.minutes.slice(0, until + 1).reduce((s, m) => s + m.yestAmountDelta, 0),
  );

  return {
    asOf: args.asOf,
    asOfLabel: args.asOfLabel,
    tradeDate: args.tradeDate,
    tradeDateLabel: formatYmd(args.tradeDate),
    prevTradeDate: args.prevTradeDate,
    marketStatus: args.marketStatus,
    source: args.source,
    replay: args.replay ?? false,
    market: args.market,
    subject: args.subject ?? "index",
    symbol: args.symbol,
    marketLabel: args.marketLabel,
    boardTitle: args.boardTitle,
    amountLabel: args.amountLabel,
    indexLabel: args.indexLabel,
    caption: args.caption,
    yestComplete: args.yestComplete,
    yestSource: args.yestSource ?? "scaled",
    headline,
    headlineDetail: detail,
    gapYi,
    gapBias: bias,
    totalAmountYi: yi(last?.amountCum ?? 0),
    yestAmountYi,
    white: last?.white ?? args.indices.sh.price,
    yellow: last?.yellow ?? args.indices.sh.price,
    whiteOpen: args.indices.sh.open,
    spread,
    peak,
    trough,
    inflection,
    inflections,
    majorTurns,
    gapMarks,
    volumeMarks: volPrice.spans,
    breadth: args.breadth,
    indices: args.indices,
    minutes: args.minutes,
    intervals,
    events,
    yellowNote: args.yellowNote,
  };
}

export function snapFromQuote(
  code: string,
  name: string,
  price: number,
  prevClose: number,
  open: number,
  high: number,
  low: number,
  amountYi: number,
  volume: number,
): IndexSnap {
  const change = price - prevClose;
  const pct = prevClose ? (change / prevClose) * 100 : 0;
  return { code, name, price, prevClose, open, high, low, change, pct, amountYi, volume };
}
