export const BOARD_PERIODS = [
  { id: "15", label: "15分", ma: "15分55", source: "m15", count: 200 },
  { id: "60", label: "60分", ma: "60分55", source: "m60", count: 160 },
  { id: "day", label: "日线", ma: "日55", source: "day", count: 140 },
  { id: "week", label: "周线", ma: "周55", source: "week", count: 100 },
] as const;

export type BoardPeriod = (typeof BOARD_PERIODS)[number]["id"];

export const BOARD_SIGNALS = [
  { id: "bollUpper", label: "触及布林上轨" },
  { id: "bollLower", label: "触及布林下轨" },
  { id: "rsiUpper", label: "触及 RSI 上轨" },
  { id: "rsiLower", label: "触及 RSI 下轨" },
  { id: "maReclaim", label: "55均线轻触收回" },
  { id: "maBreakUp", label: "放量持续涨破55" },
  { id: "maBreakDown", label: "放量持续跌破55" },
  { id: "maPressure", label: "55均线压力反应" },
  { id: "mTop", label: "分时 M 头缩量" },
  { id: "wBottom", label: "分时 W 底缩量" },
] as const;

export type BoardSignalId = (typeof BOARD_SIGNALS)[number]["id"];

export const PUSH_CHANNELS = [
  { id: "browser", label: "浏览器" },
  { id: "wechat", label: "微信" },
  { id: "qq", label: "QQ" },
  { id: "pushplus", label: "PushPlus" },
  { id: "serverchan", label: "Server酱" },
  { id: "qmsg", label: "Qmsg" },
  { id: "webhook", label: "Webhook" },
] as const;

export type PushChannelId = (typeof PUSH_CHANNELS)[number]["id"];

export type SignalSwitch = {
  enabled: boolean;
  channels: Record<PushChannelId, boolean>;
};

export type BoardRules = Record<BoardSignalId, SignalSwitch>;

const INDEXES = [
  { symbol: "sh000001", name: "上证指数" },
  { symbol: "sz399001", name: "深证成指" },
  { symbol: "sz399006", name: "创业板指" },
  { symbol: "sh000688", name: "科创50" },
  { symbol: "bj899050", name: "北证50" },
  { symbol: "sh000852", name: "中证1000" },
] as const;

export type BoardHit = {
  id: string;
  signal: BoardSignalId;
  symbol: string;
  name: string;
  period: BoardPeriod | "min";
  fresh: boolean;
  title: string;
  detail: string;
};

export type IndexCard = {
  symbol: string;
  name: string;
  period: BoardPeriod;
  time: string;
  price: number;
  pct: number;
  rsi: number | null;
  ma55: number | null;
  maDist: number | null;
  bollUp: number | null;
  bollLow: number | null;
  hits: BoardHit[];
};

export type BoardSnapshot = {
  fetchedAt: number;
  periods: Record<BoardPeriod, IndexCard[]>;
  minuteHits: BoardHit[];
};

type Bar = { t: string; open: number; close: number; high: number; low: number; volume: number };

function channelMap(on: boolean): Record<PushChannelId, boolean> {
  return {
    browser: on,
    wechat: on,
    qq: on,
    pushplus: on,
    serverchan: on,
    qmsg: on,
    webhook: on,
  };
}

export function defaultBoardRules(): BoardRules {
  const rules = {} as BoardRules;
  for (const signal of BOARD_SIGNALS) rules[signal.id] = { enabled: true, channels: channelMap(true) };
  return rules;
}

export function fillBoardRules(saved?: Partial<BoardRules> | null): BoardRules {
  const base = defaultBoardRules();
  if (!saved) return base;
  for (const signal of BOARD_SIGNALS) {
    const row = saved[signal.id];
    if (!row) continue;
    base[signal.id] = {
      enabled: row.enabled !== false,
      channels: { ...base[signal.id].channels, ...row.channels },
    };
  }
  return base;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function sma(values: number[], n: number): Array<number | null> {
  const out: Array<number | null> = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    out.push(i >= n - 1 ? sum / n : null);
  }
  return out;
}

function rsi(closes: number[], n = 14): Array<number | null> {
  const out: Array<number | null> = Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta >= 0) gain += delta;
    else loss -= delta;
  }
  let avgGain = gain / n;
  let avgLoss = loss / n;
  const at = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l));
  out[n] = at(avgGain, avgLoss);
  for (let i = n + 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    avgGain = (avgGain * (n - 1) + Math.max(0, delta)) / n;
    avgLoss = (avgLoss * (n - 1) + Math.max(0, -delta)) / n;
    out[i] = at(avgGain, avgLoss);
  }
  return out;
}

function boll(closes: number[], n = 20, k = 2) {
  const mid = sma(closes, n);
  const upper: Array<number | null> = [];
  const lower: Array<number | null> = [];
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] == null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    let variance = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const d = closes[j] - (mid[i] as number);
      variance += d * d;
    }
    const sd = Math.sqrt(variance / n);
    upper.push((mid[i] as number) + k * sd);
    lower.push((mid[i] as number) - k * sd);
  }
  return { upper, lower };
}

function avgVol(bars: Bar[], end: number, n = 20): number {
  const from = Math.max(0, end - n);
  let sum = 0;
  let count = 0;
  for (let i = from; i < end; i++) {
    sum += bars[i].volume;
    count += 1;
  }
  return count ? sum / count : 0;
}

function parseRows(rows: unknown): Bar[] {
  if (!Array.isArray(rows)) return [];
  const bars: Bar[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const close = num(row[2]);
    if (!(close > 0)) continue;
    bars.push({
      t: String(row[0]),
      open: num(row[1]) || close,
      close,
      high: num(row[3]) || close,
      low: num(row[4]) || close,
      volume: num(row[5]),
    });
  }
  return bars;
}

async function fetchJson(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSina(symbol: string, scale: number, count: number): Promise<Bar[]> {
  const body = (await fetchJson(
    `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${symbol}&scale=${scale}&ma=no&datalen=${count}`,
  )) as Array<Record<string, string>> | null;
  if (!Array.isArray(body)) return [];
  return body
    .map((row) => {
      const close = num(row.close);
      return {
        t: String(row.day ?? "").replace(/[-: ]/g, "").slice(0, 12),
        open: num(row.open) || close,
        close,
        high: num(row.high) || close,
        low: num(row.low) || close,
        volume: num(row.volume),
      };
    })
    .filter((bar) => bar.close > 0 && bar.t);
}

async function fetchPeriod(symbol: string, period: (typeof BOARD_PERIODS)[number]): Promise<Bar[]> {
  let bars: Bar[] = [];
  try {
    if (period.id === "day" || period.id === "week") {
      const body = (await fetchJson(
        `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=${symbol},${period.source},,,${period.count},`,
      )) as { data?: Record<string, Record<string, unknown>> };
      bars = parseRows(body.data?.[symbol]?.[period.source]);
    } else {
      const body = (await fetchJson(
        `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${symbol},${period.source},,${period.count}`,
      )) as { data?: Record<string, Record<string, unknown>> };
      bars = parseRows(body.data?.[symbol]?.[period.source]);
    }
  } catch {
    bars = [];
  }
  if (bars.length >= 60) return bars;
  const scale = period.id === "15" ? 15 : period.id === "60" ? 60 : period.id === "day" ? 240 : 1200;
  const alt = await fetchSina(symbol, scale, period.count).catch(() => [] as Bar[]);
  return alt.length > bars.length ? alt : bars;
}

async function fetchMinutes(symbol: string): Promise<Bar[]> {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .replace(/-/g, "");
  try {
    const body = (await fetchJson(
      `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${symbol},m1,,240`,
    )) as { data?: Record<string, Record<string, unknown>> };
    const bars = parseRows(body.data?.[symbol]?.m1).filter((bar) => bar.t.startsWith(today));
    if (bars.length >= 30) return bars;
  } catch {
    /* sina fallback below */
  }
  const alt = await fetchSina(symbol, 1, 240).catch(() => [] as Bar[]);
  return alt.filter((bar) => bar.t.startsWith(today));
}

function hitOf(args: {
  signal: BoardSignalId;
  symbol: string;
  name: string;
  period: BoardPeriod | "min";
  bar: string;
  fresh: boolean;
  title: string;
  detail: string;
}): BoardHit {
  return {
    id: `${args.symbol}|${args.period}|${args.signal}|${args.bar}`,
    signal: args.signal,
    symbol: args.symbol,
    name: args.name,
    period: args.period,
    fresh: args.fresh,
    title: args.title,
    detail: args.detail,
  };
}

function analyzeBars(name: string, symbol: string, period: BoardPeriod, maLabel: string, bars: Bar[]): IndexCard | null {
  if (bars.length < 60) return null;
  const closes = bars.map((bar) => bar.close);
  const ma = sma(closes, 55);
  const osc = rsi(closes);
  const bands = boll(closes);
  const i = bars.length - 1;
  const prev = i - 1;
  const price = bars[i].close;
  const base = bars[prev]?.close || price;
  const pct = base > 0 ? ((price - base) / base) * 100 : 0;
  const hits: BoardHit[] = [];
  const ma55 = ma[i];
  const up = bands.upper[i];
  const low = bands.lower[i];
  const rsiNow = osc[i];
  const rsiPrev = osc[prev];

  if (up != null && bars[i].high >= up * 0.998) {
    const before = bands.upper[prev];
    hits.push(
      hitOf({
        signal: "bollUpper",
        symbol,
        name,
        period,
        bar: bars[i].t,
        fresh: before == null || bars[prev].high < before * 0.998,
        title: `${name} · ${maLabel.replace("55", "")}触及布林上轨`,
        detail: `${name} ${periodLabel(period)} ${bars[i].t} 高点 ${bars[i].high.toFixed(2)}，上轨 ${up.toFixed(2)}`,
      }),
    );
  }
  if (low != null && bars[i].low <= low * 1.002) {
    const before = bands.lower[prev];
    hits.push(
      hitOf({
        signal: "bollLower",
        symbol,
        name,
        period,
        bar: bars[i].t,
        fresh: before == null || bars[prev].low > before * 1.002,
        title: `${name} · ${periodLabel(period)}触及布林下轨`,
        detail: `${name} ${periodLabel(period)} ${bars[i].t} 低点 ${bars[i].low.toFixed(2)}，下轨 ${low.toFixed(2)}`,
      }),
    );
  }
  if (rsiNow != null && rsiPrev != null && rsiNow >= 70) {
    hits.push(
      hitOf({
        signal: "rsiUpper",
        symbol,
        name,
        period,
        bar: bars[i].t,
        fresh: rsiPrev < 70,
        title: `${name} · ${periodLabel(period)}触及 RSI 上轨`,
        detail: `${name} RSI ${rsiNow.toFixed(1)}，上一根 ${rsiPrev.toFixed(1)}`,
      }),
    );
  }
  if (rsiNow != null && rsiPrev != null && rsiNow <= 30) {
    hits.push(
      hitOf({
        signal: "rsiLower",
        symbol,
        name,
        period,
        bar: bars[i].t,
        fresh: rsiPrev > 30,
        title: `${name} · ${periodLabel(period)}触及 RSI 下轨`,
        detail: `${name} RSI ${rsiNow.toFixed(1)}，上一根 ${rsiPrev.toFixed(1)}`,
      }),
    );
  }

  const maNow = ma[i];
  const maPrev = ma[prev];
  if (maNow != null && maPrev != null) {
    const bar = bars[i];
    const prevClose = bars[prev].close;
    if (prevClose > maPrev && bar.low <= maNow * 1.0035 && bar.low >= maNow * 0.996 && bar.close > maNow) {
      const depth = (maNow - bar.low) / maNow;
      if (depth <= 0.004) {
        hits.push(
          hitOf({
            signal: "maReclaim",
            symbol,
            name,
            period,
            bar: bar.t,
            fresh: true,
            title: `${name} · 轻触收回${maLabel}`,
            detail: `${name} 下影触及 ${maLabel} ${maNow.toFixed(2)} 后收在均线上方 ${bar.close.toFixed(2)}`,
          }),
        );
      }
    }
    if (prevClose < maPrev && bar.high >= maNow * 0.9965 && bar.high <= maNow * 1.004 && bar.close < maNow && bar.close <= bar.open) {
      const poke = (bar.high - maNow) / maNow;
      if (poke <= 0.004) {
        hits.push(
          hitOf({
            signal: "maPressure",
            symbol,
            name,
            period,
            bar: bar.t,
            fresh: true,
            title: `${name} · ${maLabel}压力反应`,
            detail: `${name} 自下触及 ${maLabel} ${maNow.toFixed(2)} 后收阴 ${bar.close.toFixed(2)}`,
          }),
        );
      }
    }
    const crossed = sustainedBreak(bars, ma, i);
    if (crossed) {
      hits.push(
        hitOf({
          signal: crossed === "up" ? "maBreakUp" : "maBreakDown",
          symbol,
          name,
          period,
          bar: bars[i].t,
          fresh: true,
          title: `${name} · 放量持续${crossed === "up" ? "涨破" : "跌破"}${maLabel}`,
          detail: `${name} 放量穿过 ${maLabel} ${maNow.toFixed(2)}，随后收盘仍在均线${crossed === "up" ? "上" : "下"}方`,
        }),
      );
    }
  }

  return {
    symbol,
    name,
    period,
    time: bars[i].t,
    price,
    pct,
    rsi: rsiNow,
    ma55: ma55 ?? null,
    maDist: ma55 ? ((price - ma55) / ma55) * 100 : null,
    bollUp: up,
    bollLow: low,
    hits,
  };
}

function sustainedBreak(bars: Bar[], ma: Array<number | null>, i: number): "up" | "down" | null {
  for (const cross of [i - 1, i - 2]) {
    if (cross < 1 || ma[cross] == null || ma[cross - 1] == null || ma[i] == null) continue;
    const sideUp = bars[cross - 1].close <= (ma[cross - 1] as number) && bars[cross].close > (ma[cross] as number);
    const sideDown = bars[cross - 1].close >= (ma[cross - 1] as number) && bars[cross].close < (ma[cross] as number);
    if (!sideUp && !sideDown) continue;
    let held = true;
    for (let k = cross; k <= i; k++) {
      if (ma[k] == null) held = false;
      else if (sideUp && bars[k].close <= (ma[k] as number)) held = false;
      else if (sideDown && bars[k].close >= (ma[k] as number)) held = false;
    }
    if (!held) continue;
    const base = avgVol(bars, cross, 20);
    if (!(base > 0) || bars[cross].volume < base * 1.45) continue;
    return sideUp ? "up" : "down";
  }
  return null;
}

function periodLabel(period: BoardPeriod | "min"): string {
  if (period === "min") return "分时";
  return BOARD_PERIODS.find((item) => item.id === period)?.label ?? period;
}

function volAround(bars: Bar[], index: number): number {
  let sum = 0;
  for (let k = index - 2; k <= index + 2; k++) if (bars[k]) sum += bars[k].volume;
  return sum;
}

function swings(bars: Bar[], kind: "high" | "low", win = 8): number[] {
  const points: number[] = [];
  for (let i = win; i < bars.length - 3; i++) {
    let extreme = true;
    for (let k = i - win; k <= Math.min(bars.length - 1, i + win); k++) {
      if (k === i) continue;
      if (kind === "high" && bars[k].high > bars[i].high) extreme = false;
      if (kind === "low" && bars[k].low < bars[i].low) extreme = false;
    }
    if (extreme) points.push(i);
  }
  return points;
}

export function minutePatterns(name: string, symbol: string, bars: Bar[]): BoardHit[] {
  if (bars.length < 40) return [];
  const hits: BoardHit[] = [];
  const peaks = swings(bars, "high");
  if (peaks.length >= 2) {
    const a = peaks[peaks.length - 2];
    const b = peaks[peaks.length - 1];
    const pa = bars[a].high;
    const pb = bars[b].high;
    const valley = Math.min(...bars.slice(a, b + 1).map((bar) => bar.low));
    const similar = pb <= pa * 1.0015 && pb >= pa * 0.985;
    const drop = (Math.min(pa, pb) - valley) / pa;
    const lighter = volAround(bars, b) < volAround(bars, a) * 0.65;
    const turned = bars[bars.length - 1].close < pb * 0.998;
    const recent = bars.length - 1 - b <= 40;
    if (similar && drop >= 0.0025 && lighter && turned && recent) {
      hits.push(
        hitOf({
          signal: "mTop",
          symbol,
          name,
          period: "min",
          bar: bars[b].t,
          fresh: true,
          title: `${name} · 分时 M 头，第二顶缩量`,
          detail: `${name} 前顶 ${pa.toFixed(2)}，第二顶 ${pb.toFixed(2)}，第二顶附近量不到前顶的 65%`,
        }),
      );
    }
  }
  const troughs = swings(bars, "low");
  if (troughs.length >= 2) {
    const a = troughs[troughs.length - 2];
    const b = troughs[troughs.length - 1];
    const pa = bars[a].low;
    const pb = bars[b].low;
    const peak = Math.max(...bars.slice(a, b + 1).map((bar) => bar.high));
    const similar = pb >= pa * 0.9985 && pb <= pa * 1.015;
    const bounce = (peak - Math.max(pa, pb)) / Math.max(pa, pb);
    const lighter = volAround(bars, b) < volAround(bars, a) * 0.65;
    const turned = bars[bars.length - 1].close > pb * 1.002;
    const recent = bars.length - 1 - b <= 40;
    if (similar && bounce >= 0.0025 && lighter && turned && recent) {
      hits.push(
        hitOf({
          signal: "wBottom",
          symbol,
          name,
          period: "min",
          bar: bars[b].t,
          fresh: true,
          title: `${name} · 分时 W 底，第二底缩量`,
          detail: `${name} 前底 ${pa.toFixed(2)}，第二底 ${pb.toFixed(2)}，第二底附近量不到前底的 65%`,
        }),
      );
    }
  }
  return hits;
}

function emptyPeriods(): Record<BoardPeriod, IndexCard[]> {
  return { "15": [], "60": [], day: [], week: [] };
}

const SERIES_CAP = { "15": 2400, "60": 1200, day: 800, week: 400, m1: 3000 } as const;

export type BoardSeries = Record<"15" | "60" | "day" | "week" | "m1", Record<string, Bar[]>>;

export function emptyBoardSeries(): BoardSeries {
  return { "15": {}, "60": {}, day: {}, week: {}, m1: {} };
}

function cleanBars(value: unknown, cap: number): Bar[] {
  if (!Array.isArray(value)) return [];
  const bars: Bar[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const bar = row as Partial<Bar>;
    const close = num(bar.close);
    const t = String(bar.t ?? "");
    if (!t || !(close > 0)) continue;
    bars.push({
      t,
      open: num(bar.open) || close,
      close,
      high: num(bar.high) || close,
      low: num(bar.low) || close,
      volume: num(bar.volume),
    });
  }
  return mergeBars([], bars).slice(-cap);
}

export function normalizeBoardSeries(value: unknown): BoardSeries {
  const out = emptyBoardSeries();
  if (!value || typeof value !== "object") return out;
  const raw = value as Partial<Record<keyof BoardSeries, unknown>>;
  for (const key of Object.keys(out) as Array<keyof BoardSeries>) {
    const group = raw[key];
    if (!group || typeof group !== "object") continue;
    for (const [symbol, bars] of Object.entries(group as Record<string, unknown>)) {
      if (!/^(sh|sz|bj)\d{6}$/.test(symbol)) continue;
      const cleaned = cleanBars(bars, SERIES_CAP[key]);
      if (cleaned.length) out[key][symbol] = cleaned;
    }
  }
  return out;
}

function mergeBars(local: Bar[], remote: Bar[]): Bar[] {
  const byTime = new Map<string, Bar>();
  for (const bar of local) byTime.set(bar.t, bar);
  for (const bar of remote) if (bar.t) byTime.set(bar.t, bar);
  return [...byTime.values()].sort((a, b) => a.t.localeCompare(b.t));
}

export function mergeBoardSeries(local: BoardSeries, remote: BoardSeries): BoardSeries {
  const out = emptyBoardSeries();
  for (const key of Object.keys(out) as Array<keyof BoardSeries>) {
    const symbols = new Set([...Object.keys(local[key] ?? {}), ...Object.keys(remote[key] ?? {})]);
    for (const symbol of symbols) {
      const bars = mergeBars(local[key]?.[symbol] ?? [], remote[key]?.[symbol] ?? []).slice(-SERIES_CAP[key]);
      if (bars.length) out[key][symbol] = bars;
    }
  }
  return out;
}

const BOARD_CACHE_KEY = "tape-board-klines-v1";

type DeskKlines = {
  readKlines?: () => Promise<unknown>;
  writeKlines?: (data: BoardSeries) => Promise<boolean>;
};

function deskKlines(): DeskKlines | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { desk?: DeskKlines }).desk;
}

export async function readBoardSeries(): Promise<BoardSeries> {
  const desk = deskKlines();
  if (desk?.readKlines) return normalizeBoardSeries(await desk.readKlines().catch(() => null));
  try {
    return normalizeBoardSeries(JSON.parse(localStorage.getItem(BOARD_CACHE_KEY) || "null"));
  } catch {
    return emptyBoardSeries();
  }
}

export async function writeBoardSeries(series: BoardSeries): Promise<void> {
  const desk = deskKlines();
  if (desk?.writeKlines) {
    await desk.writeKlines(series).catch(() => false);
    return;
  }
  try {
    localStorage.setItem(BOARD_CACHE_KEY, JSON.stringify(series));
  } catch {
    /* 浏览器配额满了就跳过，这次计算仍用内存里的合并结果 */
  }
}

export function snapshotFromSeries(series: BoardSeries): BoardSnapshot {
  const periods = emptyPeriods();
  const minuteHits: BoardHit[] = [];
  for (const index of INDEXES) {
    for (const period of BOARD_PERIODS) {
      const card = analyzeBars(index.name, index.symbol, period.id, period.ma, series[period.id]?.[index.symbol] ?? []);
      if (card) periods[period.id].push(card);
    }
    minuteHits.push(...minutePatterns(index.name, index.symbol, series.m1?.[index.symbol] ?? []));
  }
  return { fetchedAt: Date.now(), periods, minuteHits };
}

export async function fetchBoardSeries(): Promise<BoardSeries> {
  const series = emptyBoardSeries();
  await Promise.all(
    INDEXES.map(async (index) => {
      const [barsByPeriod, minutes] = await Promise.all([
        Promise.all(
          BOARD_PERIODS.map(async (period) => [period.id, await fetchPeriod(index.symbol, period).catch(() => [] as Bar[])] as const),
        ),
        fetchMinutes(index.symbol).catch(() => [] as Bar[]),
      ]);
      for (const [period, bars] of barsByPeriod) {
        if (bars.length) series[period][index.symbol] = bars;
      }
      if (minutes.length) series.m1[index.symbol] = minutes;
    }),
  );
  return series;
}

let cached: { at: number; data: BoardSnapshot } | null = null;
let pending: Promise<BoardSnapshot> | null = null;

export function loadBoard(force = false): Promise<BoardSnapshot> {
  if (!force && cached && Date.now() - cached.at < 45_000) return Promise.resolve(cached.data);
  if (pending) return pending;
  pending = (async () => {
    const local = await readBoardSeries();
    let remote = emptyBoardSeries();
    try {
      remote = await fetchBoardSeries();
    } catch {
      if (!Object.values(local.day).length) throw new Error("指数K线获取失败");
    }
    const merged = mergeBoardSeries(local, remote);
    await writeBoardSeries(merged);
    return snapshotFromSeries(merged);
  })()
    .then((data) => {
      cached = { at: Date.now(), data };
      pending = null;
      return data;
    })
    .catch((err) => {
      pending = null;
      throw err;
    });
  return pending;
}

export function allHits(snapshot: BoardSnapshot): BoardHit[] {
  const hits: BoardHit[] = [...snapshot.minuteHits];
  for (const period of BOARD_PERIODS) {
    for (const card of snapshot.periods[period.id]) hits.push(...card.hits);
  }
  return hits;
}

export function signalLabel(id: BoardSignalId): string {
  return BOARD_SIGNALS.find((item) => item.id === id)?.label ?? id;
}
