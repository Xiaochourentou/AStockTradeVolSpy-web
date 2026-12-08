import { assembleTape, buildMinutes, indexVwap, snapFromQuote, type RawMinute, type RawSession } from "./compute";
import { indexDayTurnover, resolveFuyaoKey, stockDayTurnover } from "./fuyao";
import { hhmmToLabel, sessionStatus, shanghaiStamp } from "./shanghai";
import { MARKET_DEFS, type MarketScope } from "./scopes";
import type { IndexSnap, Tape } from "./types";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

async function fetchText(url: string, timeoutMs = 8000, referer?: string): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const init: RequestInit = { signal: ctrl.signal, cache: "no-store" };
    if (typeof window === "undefined") {
      init.headers = { "User-Agent": UA, Referer: referer || "https://finance.qq.com/" };
    }
    const res = await fetch(url, init);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    const ctype = res.headers.get("content-type") ?? "";
    if (/gbk|gb2312|gb18030/i.test(ctype)) {
      try {
        return new TextDecoder("gb18030").decode(buf);
      } catch {
        /* fall through */
      }
    }
    try {
      return new TextDecoder("utf-8").decode(buf);
    } catch {
      return new TextDecoder("gb18030").decode(buf);
    }
  } finally {
    clearTimeout(t);
  }
}

async function fetchJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const text = await fetchText(url, timeoutMs);
  return JSON.parse(text) as T;
}

type Quote = {
  code: string;
  name: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  pct: number;
  volume: number;
  amountWan: number;
};

function parseQuotes(body: string): Map<string, Quote> {
  const map = new Map<string, Quote>();
  for (const chunk of body.split("v_")) {
    const eq = chunk.indexOf("=");
    if (eq < 0) continue;
    const symbol = chunk.slice(0, eq).trim();
    if (!/^[a-z]{2}\d{6}$/.test(symbol)) continue;
    const q1 = chunk.indexOf('"', eq);
    const q2 = chunk.indexOf('"', q1 + 1);
    if (q1 < 0 || q2 < 0) continue;
    const fields = chunk.slice(q1 + 1, q2).split("~");
    if (fields.length < 38) continue;
    map.set(symbol, {
      code: fields[2],
      name: fields[1],
      price: Number(fields[3]) || 0,
      prevClose: Number(fields[4]) || 0,
      open: Number(fields[5]) || 0,
      high: Number(fields[33]) || 0,
      low: Number(fields[34]) || 0,
      change: Number(fields[31]) || 0,
      pct: Number(fields[32]) || 0,
      volume: Number(fields[6]) || 0,
      amountWan: Number(fields[37]) || 0,
    });
  }
  return map;
}

type MinuteApi = {
  code: number;
  data: Record<
    string,
    {
      data?: { data?: string[]; date?: string };
      qt?: { zhishu?: string[] };
    }
  >;
};

function parseMinuteQuery(symbol: string, payload: MinuteApi): RawSession {
  const node = payload.data?.[symbol];
  const rows = node?.data?.data ?? [];
  const date = String(node?.data?.date ?? "");
  const minutes: RawMinute[] = [];
  let prevVol = 0;
  let prevAmt = 0;
  for (const row of rows) {
    const parts = row.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const hhmm = parts[0].padStart(4, "0");
    const price = Number(parts[1]) || 0;
    const volCum = Number(parts[2]) || 0;
    const amtCum = parts.length >= 4 ? Number(parts[3]) || 0 : 0;
    minutes.push({
      hhmm,
      price,
      volumeDelta: Math.max(0, volCum - prevVol),
      amountDelta: parts.length >= 4 ? Math.max(0, amtCum - prevAmt) : 0,
    });
    prevVol = volCum;
    if (parts.length >= 4) prevAmt = amtCum;
  }
  return { date, prevClose: 0, minutes };
}

type MklineApi = {
  data: Record<string, { m1?: Array<Array<string | number | object>>; prec?: string }>;
};

function parseMkline(symbol: string, payload: MklineApi, ymd: string): RawSession {
  const rows = payload.data?.[symbol]?.m1 ?? [];
  const minutes: RawMinute[] = [];
  for (const row of rows) {
    const ts = String(row[0] ?? "");
    if (!ts.startsWith(ymd)) continue;
    const hhmm = ts.slice(8, 12);
    minutes.push({
      hhmm,
      price: Number(row[2]) || Number(row[1]) || 0,
      volumeDelta: Number(row[5]) || 0,
      amountDelta: 0,
    });
  }
  return { date: ymd, prevClose: Number(payload.data?.[symbol]?.prec) || 0, minutes };
}

function scaleAmountFromVolume(session: RawSession, yuanPerVol: number): RawSession {
  return {
    ...session,
    minutes: session.minutes.map((m) => ({
      ...m,
      amountDelta: m.volumeDelta * yuanPerVol,
    })),
  };
}

function alignAmount(session: RawSession, targetAmount: number | undefined): RawSession {
  if (!targetAmount || targetAmount <= 0 || session.minutes.length < 200) return session;
  const sum = session.minutes.reduce((total, minute) => total + minute.amountDelta, 0);
  if (sum <= 0) return session;
  const ratio = targetAmount / sum;
  if (Math.abs(ratio - 1) < 0.03) return session;
  return {
    ...session,
    minutes: session.minutes.map((minute) => ({ ...minute, amountDelta: minute.amountDelta * ratio })),
  };
}

function emptySession(date: string, prevClose: number): RawSession {
  return { date, prevClose, minutes: [] };
}

const SNAP_CODES = "sh000001,sz399001,sz399006,sh000688,sh000680,sh000852,bj899050";

async function fetchQuotes(): Promise<Map<string, Quote>> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`https://qt.gtimg.cn/q=${SNAP_CODES}`, {
      signal: ctrl.signal,
      cache: "no-store",
      ...(typeof window === "undefined"
        ? { headers: { "User-Agent": UA, Referer: "https://finance.qq.com/" } }
        : {}),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    let body: string;
    try {
      body = new TextDecoder("gb18030").decode(buf);
    } catch {
      body = new TextDecoder("utf-8").decode(buf);
    }
    const parsed = parseQuotes(body);
    if (parsed.size === 0) throw new Error("行情解析为空");
    return parsed;
  } finally {
    clearTimeout(t);
  }
}

async function fetchMinute(symbol: string): Promise<MinuteApi> {
  const urls = [
    `https://proxy.finance.qq.com/ifzqgtimg/appstock/app/minute/query?code=${symbol}`,
    `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${symbol}`,
  ];
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const payload = await fetchJson<MinuteApi>(url);
      const rows = payload.data?.[symbol]?.data?.data;
      if (rows && rows.length > 0) return payload;
      lastErr = new Error("分时为空");
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("分时获取失败");
}

async function fetchMkline(symbol: string): Promise<MklineApi> {
  return fetchJson<MklineApi>(
    `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${symbol},m1,,480`,
  );
}

type DailyBar = { ymd: string; amount: number; volumeShares: number };

async function fetchJqDaily(jqCode: string): Promise<DailyBar[]> {
  const text = await fetchText(
    `https://d.10jqka.com.cn/v6/line/${jqCode}/01/last.js`,
    8000,
    "https://q.10jqka.com.cn/",
  );
  const match = text.match(/\(({[\s\S]*})\)/);
  if (!match) throw new Error("同花顺日线解析失败");
  const payload = JSON.parse(match[1]) as { data?: string };
  const rows: DailyBar[] = [];
  for (const part of (payload.data ?? "").split(";")) {
    const f = part.split(",");
    if (f.length < 7 || f[0].length !== 8) continue;
    const amount = Number(f[6]) || 0;
    const volumeShares = Number(f[5]) || 0;
    if (amount <= 0) continue;
    rows.push({ ymd: f[0], amount, volumeShares });
  }
  if (!rows.length) throw new Error("同花顺日线为空");
  return rows;
}

function lastDailyBefore(rows: DailyBar[], tradeDate: string): DailyBar | null {
  const prev = rows.filter((r) => r.ymd < tradeDate);
  return prev[prev.length - 1] ?? null;
}

type JqTime = { ymd: string; minutes: RawMinute[] };

async function fetchJqTime(jqCode: string): Promise<JqTime> {
  const text = await fetchText(
    `https://d.10jqka.com.cn/v6/time/${jqCode}/last.js`,
    8000,
    "https://q.10jqka.com.cn/",
  );
  const match = text.match(/\(({[\s\S]*})\)/);
  if (!match) throw new Error("同花顺分时解析失败");
  const payload = JSON.parse(match[1]) as Record<string, { date?: string; data?: string }>;
  const node = payload[jqCode] ?? Object.values(payload)[0];
  if (!node?.data) throw new Error("同花顺分时为空");
  const minutes: RawMinute[] = [];
  for (const part of node.data.split(";")) {
    const f = part.split(",");
    if (f.length < 4) continue;
    const hhmm = f[0].padStart(4, "0");
    const avg = Number(f[3]) || 0;
    if (!/^\d{4}$/.test(hhmm) || avg <= 0) continue;
    minutes.push({ hhmm, price: avg, volumeDelta: 0, amountDelta: 0 });
  }
  if (!minutes.length) throw new Error("同花顺均价为空");
  return { ymd: String(node.date ?? ""), minutes };
}

function sessionVol(session: RawSession): number {
  return session.minutes.reduce((s, m) => s + m.volumeDelta, 0);
}

function parseBreadth(payload: MinuteApi, symbol: string): Tape["breadth"] {
  const zs = payload.data?.[symbol]?.qt?.zhishu;
  if (!zs || zs.length < 5) return null;
  const up = Number(zs[2]);
  const flat = Number(zs[3]);
  const down = Number(zs[4]);
  if (![up, flat, down].every((n) => Number.isFinite(n))) return null;
  if (up + flat + down < 100) return null;
  return { up, flat, down };
}

type CacheEntry = { at: number; tape: Tape };
const cache = new Map<string, CacheEntry>();
const CACHE_MS = 15_000;
const REPLAY_CACHE_MS = 10 * 60_000;

function quoteYuanPerVol(q: Quote | undefined): number {
  if (!q || q.volume <= 0) return 0;
  return (q.amountWan * 10000) / q.volume;
}

function fillAmounts(session: RawSession, yuanPerVol: number): RawSession {
  if (session.minutes.some((m) => m.amountDelta > 0) || yuanPerVol <= 0) return session;
  return scaleAmountFromVolume(session, yuanPerVol);
}

function yestDateOf(symbol: string, mk: MklineApi, tradeDate: string): string {
  const rows = mk.data?.[symbol]?.m1 ?? [];
  const days = [...new Set(rows.map((r) => String(r[0]).slice(0, 8)))].sort();
  const prev = days.filter((d) => d < tradeDate);
  return prev[prev.length - 1] ?? "";
}

function snapOf(code: string, fallback: string, q: Quote | undefined): IndexSnap {
  return snapFromQuote(
    code,
    q?.name || fallback,
    q?.price ?? 0,
    q?.prevClose ?? 0,
    q?.open ?? 0,
    q?.high ?? 0,
    q?.low ?? 0,
    (q?.amountWan ?? 0) / 10000,
    q?.volume ?? 0,
  );
}

async function sinaSessionBefore(symbol: string, tradeDate: string): Promise<RawSession | null> {
  if (typeof window !== "undefined" || !tradeDate) return null;
  try {
    const bars = await fetchSinaBars(symbol);
    const ymd = [...new Set(bars.map((bar) => bar.ymd))].filter((day) => day < tradeDate).sort().at(-1);
    if (!ymd) return null;
    return sinaSession(symbol, ymd);
  } catch {
    return null;
  }
}

async function sinaSession(symbol: string, ymd: string): Promise<RawSession | null> {
  if (typeof window !== "undefined") return null;
  try {
    const bars = await fetchSinaBars(symbol);
    const session = sessionOf(bars, ymd);
    const amount = session.minutes.reduce((sum, minute) => sum + minute.amountDelta, 0);
    if (session.minutes.length < 30 || amount <= 0) return null;
    return session;
  } catch {
    return null;
  }
}

export async function fetchTape(scope: MarketScope = "overview", fresh = false, fuyaoKey = ""): Promise<Tape> {
  if (!fresh) {
    const hit = cache.get(scope);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.tape;
  }

  const def = MARKET_DEFS[scope];
  const stamp = shanghaiStamp();
  const { status } = sessionStatus();

  const emptyMin: MinuteApi = { code: 1, data: {} };
  const emptyMk: MklineApi = { data: {} };

  const symbols = [...new Set([def.whiteSymbol, ...def.amount.map((a) => a.symbol)])];
  const jqDailyCodes = [...new Set(def.amount.map((a) => a.jqDaily).filter((x): x is string => Boolean(x)))];

  const [quotes, minuteMap, mkMap, dailyMap, jqTime] = await Promise.all([
    fetchQuotes(),
    Promise.all(symbols.map(async (s) => [s, await fetchMinute(s).catch(() => emptyMin)] as const)).then(
      (rows) => new Map(rows),
    ),
    Promise.all(symbols.map(async (s) => [s, await fetchMkline(s).catch(() => emptyMk)] as const)).then(
      (rows) => new Map(rows),
    ),
    Promise.all(jqDailyCodes.map(async (c) => [c, await fetchJqDaily(c).catch(() => [] as DailyBar[])] as const)).then(
      (rows) => new Map(rows),
    ),
    def.whiteJq ? fetchJqTime(def.whiteJq).catch(() => null as JqTime | null) : Promise.resolve(null as JqTime | null),
  ]);

  const whiteMin = minuteMap.get(def.whiteSymbol) ?? emptyMin;
  const whiteToday = parseMinuteQuery(def.whiteSymbol, whiteMin);
  const whiteQ = quotes.get(def.whiteSymbol);
  if (!whiteQ && whiteToday.minutes.length === 0) throw new Error(`${def.label}行情获取失败`);
  whiteToday.prevClose = whiteQ?.prevClose ?? whiteToday.prevClose;

  const tradeDate = whiteToday.date || stamp.ymd;
  const whiteMk = mkMap.get(def.whiteSymbol) ?? emptyMk;
  const yestDate = yestDateOf(def.whiteSymbol, whiteMk, tradeDate);
  const fuyaoTotals = await indexDayTurnover(resolveFuyaoKey(fuyaoKey), def.amount.map((leg) => leg.symbol), yestDate).catch(
    () => new Map<string, number>(),
  );

  const todayLegs: RawSession[] = [];
  const yestLegs: RawSession[] = [];
  let yestComplete = true;
  let yestFromSina = 0;

  for (const leg of def.amount) {
    const q = quotes.get(leg.symbol);
    const todayRaw = fillAmounts(parseMinuteQuery(leg.symbol, minuteMap.get(leg.symbol) ?? emptyMin), quoteYuanPerVol(q));
    const mk = mkMap.get(leg.symbol) ?? emptyMk;
    const yestYmd = yestDateOf(leg.symbol, mk, tradeDate);
    let yestVol = yestYmd ? parseMkline(leg.symbol, mk, yestYmd) : emptySession("", q?.prevClose ?? 0);
    let sinaYest = yestYmd ? await sinaSession(leg.symbol, yestYmd) : null;
    if (!sinaYest) sinaYest = await sinaSessionBefore(leg.symbol, tradeDate);
    if (!sinaYest && yestVol.minutes.length === 0 && !(leg.symbol === "bj899050" && def.amount.length > 1)) {
      yestComplete = false;
    }
    const daily = leg.jqDaily ? (dailyMap.get(leg.jqDaily) ?? []) : [];
    const yestDay = daily.find((d) => d.ymd === yestYmd) ?? lastDailyBefore(daily, tradeDate);
    const yestVolSum = sessionVol(yestVol);
    const todayVolSum = sessionVol(todayRaw);
    const todayAmt = todayRaw.minutes.reduce((s, m) => s + m.amountDelta, 0);
    const yestYuanPerVol =
      yestDay && yestVolSum > 0
        ? yestDay.amount / yestVolSum
        : todayVolSum > 0 && todayAmt > 0
          ? todayAmt / todayVolSum
          : quoteYuanPerVol(q);

    const yest =
      (sinaYest ? alignAmount(sinaYest, fuyaoTotals.get(leg.symbol) || yestDay?.amount) : null) ??
      fillAmounts(scaleAmountFromVolume(yestVol, yestYuanPerVol || 1), yestYuanPerVol);
    if (sinaYest) yestFromSina += 1;
    todayLegs.push(todayRaw);
    yestLegs.push(yest);
  }

  const yellowToday: RawSession =
    jqTime && jqTime.minutes.length
      ? { date: jqTime.ymd || tradeDate, prevClose: whiteToday.prevClose, minutes: jqTime.minutes }
      : indexVwap(whiteToday);

  const minutes = buildMinutes({
    white: whiteToday,
    yellow: yellowToday,
    todayLegs,
    yestLegs,
  });

  const indices = {
    sh: snapOf("000001", "上证指数", quotes.get("sh000001")),
    sz: snapOf("399001", "深证成指", quotes.get("sz399001")),
    cyb: snapOf("399006", "创业板指", quotes.get("sz399006")),
    kcb: snapOf("000688", "科创50", quotes.get("sh000688")),
    bse: snapOf("899050", "北证50", quotes.get("bj899050")),
    zz1000: snapOf("000852", "中证1000", quotes.get("sh000852")),
  };

  const lastMinute = [...whiteToday.minutes].reverse().find((m) => m.price > 0);
  const asOfLabel = lastMinute ? hhmmToLabel(lastMinute.hhmm) : stamp.label;

  const tape = assembleTape({
    asOf: stamp.isoLike,
    asOfLabel,
    tradeDate,
    prevTradeDate: yestDate,
    marketStatus: status,
    source: yestComplete ? "live" : "partial",
    market: def.id,
    marketLabel: def.label,
    boardTitle: def.boardTitle,
    amountLabel: def.amountLabel,
    indexLabel: def.indexLabel,
    caption: def.caption,
    yestComplete,
    yestSource: yestFromSina > 0 ? "sina" : "scaled",
    yellowNote: def.yellowNote,
    indices,
    minutes,
    breadth: parseBreadth(minuteMap.get("sh000001") ?? emptyMin, "sh000001"),
  });

  if (yestFromSina > 0) cache.set(scope, { at: Date.now(), tape });
  return tape;
}

type SinaBar = {
  ymd: string;
  hhmm: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
};

const sinaCache = new Map<string, { at: number; bars: SinaBar[] }>();

async function fetchSinaBars(symbol: string): Promise<SinaBar[]> {
  const hit = sinaCache.get(symbol);
  if (hit && Date.now() - hit.at < REPLAY_CACHE_MS) return hit.bars;
  const text = await fetchText(
    `https://quotes.sina.cn/cn/api/jsonp.php/var=/CN_MarketDataService.getKLineData?symbol=${symbol}&scale=1&ma=no&datalen=1023`,
    12000,
    "https://finance.sina.com.cn/",
  );
  const start = text.indexOf("[{");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error("历史分时解析失败");
  const rows = JSON.parse(text.slice(start, end + 1)) as Array<Record<string, string>>;
  const bars: SinaBar[] = [];
  for (const row of rows) {
    const day = String(row.day ?? "");
    const matched = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(day);
    if (!matched) continue;
    const hhmm = `${matched[4]}${matched[5]}`;
    if (hhmm < "0930" || (hhmm > "1130" && hhmm < "1300") || hhmm > "1500") continue;
    bars.push({
      ymd: `${matched[1]}${matched[2]}${matched[3]}`,
      hhmm,
      open: Number(row.open) || 0,
      close: Number(row.close) || 0,
      high: Number(row.high) || 0,
      low: Number(row.low) || 0,
      volume: Number(row.volume) || 0,
      amount: Number(row.amount) || 0,
    });
  }
  if (!bars.length) throw new Error("历史分时为空");
  sinaCache.set(symbol, { at: Date.now(), bars });
  return bars;
}

export async function listReplayDates(): Promise<string[]> {
  const bars = await fetchSinaBars("sh000001");
  return [...new Set(bars.map((b) => b.ymd))].sort();
}

function barsOn(bars: SinaBar[], ymd: string): SinaBar[] {
  const byHhmm = new Map<string, SinaBar>();
  for (const bar of bars) {
    if (bar.ymd === ymd) byHhmm.set(bar.hhmm, bar);
  }
  return [...byHhmm.values()].sort((a, b) => a.hhmm.localeCompare(b.hhmm));
}

function prevCloseOf(bars: SinaBar[], ymd: string): number {
  let close = 0;
  for (const bar of bars) {
    if (bar.ymd < ymd && bar.close > 0) close = bar.close;
  }
  return close;
}

function sessionOf(bars: SinaBar[], ymd: string): RawSession {
  return {
    date: ymd,
    prevClose: prevCloseOf(bars, ymd),
    minutes: barsOn(bars, ymd).map((bar) => ({
      hhmm: bar.hhmm,
      price: bar.close,
      volumeDelta: bar.volume,
      amountDelta: bar.amount,
    })),
  };
}

const REPLAY_INDEXES = [
  ["sh", "sh000001", "000001", "上证指数"],
  ["sz", "sz399001", "399001", "深证成指"],
  ["cyb", "sz399006", "399006", "创业板指"],
  ["kcb", "sh000688", "000688", "科创50"],
  ["bse", "bj899050", "899050", "北证50"],
  ["zz1000", "sh000852", "000852", "中证1000"],
] as const;

export async function fetchReplayTape(scope: MarketScope, ymd: string, fresh = false, fuyaoKey = ""): Promise<Tape> {
  if (!/^\d{8}$/.test(ymd)) throw new Error("日期无效");
  const cacheKey = `replay:${scope}:${ymd}`;
  if (!fresh) {
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < REPLAY_CACHE_MS) return hit.tape;
  }

  const def = MARKET_DEFS[scope];
  const symbols = [
    ...new Set([def.whiteSymbol, ...def.amount.map((leg) => leg.symbol), ...REPLAY_INDEXES.map((row) => row[1])]),
  ];
  const loaded = await Promise.all(
    symbols.map(async (symbol) => [symbol, await fetchSinaBars(symbol).catch(() => [] as SinaBar[])] as const),
  );
  const book = new Map(loaded);
  const jqCodes = [
    ...new Set(
      def.amount
        .map((leg) => leg.jqDaily)
        .filter((code): code is string => Boolean(code)),
    ),
  ];
  const dailyMap = new Map(
    await Promise.all(
      jqCodes.map(async (code) => [code, await fetchJqDaily(code).catch(() => [] as DailyBar[])] as const),
    ),
  );
  const whiteBars = book.get(def.whiteSymbol) ?? [];
  const days = [...new Set(whiteBars.map((bar) => bar.ymd))].sort();
  if (!days.includes(ymd)) throw new Error("这一天没有分钟行情，只能回看最近约 5 个交易日");
  const prev = [...days].reverse().find((day) => day < ymd) ?? "";
  const white = sessionOf(whiteBars, ymd);
  if (!white.minutes.length) throw new Error("该日分时为空");
  const amountSymbols = def.amount.map((leg) => leg.symbol);
  const key = resolveFuyaoKey(fuyaoKey);
  const [fuyaoToday, fuyaoYest] = await Promise.all([
    indexDayTurnover(key, amountSymbols, ymd).catch(() => new Map<string, number>()),
    prev ? indexDayTurnover(key, amountSymbols, prev).catch(() => new Map<string, number>()) : Promise.resolve(new Map<string, number>()),
  ]);

  let yestComplete = Boolean(prev);
  const todayLegs: RawSession[] = [];
  const yestLegs: RawSession[] = [];
  for (const leg of def.amount) {
    const rows = book.get(leg.symbol) ?? [];
    const daily = leg.jqDaily ? (dailyMap.get(leg.jqDaily) ?? []) : [];
    const yest = prev ? sessionOf(rows, prev) : emptySession("", 0);
    if (yest.minutes.length < 200) yestComplete = false;
    todayLegs.push(alignAmount(sessionOf(rows, ymd), fuyaoToday.get(leg.symbol) || daily.find((bar) => bar.ymd === ymd)?.amount));
    yestLegs.push(alignAmount(yest, fuyaoYest.get(leg.symbol) || daily.find((bar) => bar.ymd === prev)?.amount));
  }

  const indices = {} as Tape["indices"];
  for (const [key, symbol, code, name] of REPLAY_INDEXES) {
    const rows = book.get(symbol) ?? [];
    const day = barsOn(rows, ymd);
    const prevClose = prevCloseOf(rows, ymd);
    if (!day.length) {
      indices[key] = snapFromQuote(code, name, 0, prevClose, 0, 0, 0, 0, 0);
      continue;
    }
    const close = day[day.length - 1].close;
    const jqCode = def.amount.find((leg) => leg.symbol === symbol)?.jqDaily;
    const official = fuyaoToday.get(symbol) || (jqCode ? dailyMap.get(jqCode)?.find((bar) => bar.ymd === ymd)?.amount : undefined);
    const amount = official ?? day.reduce((sum, bar) => sum + bar.amount, 0);
    indices[key] = snapFromQuote(
      code,
      name,
      close,
      prevClose,
      day[0].open || close,
      Math.max(...day.map((bar) => bar.high || bar.close)),
      Math.min(...day.map((bar) => bar.low || bar.close)),
      amount / 1e8,
      day.reduce((sum, bar) => sum + bar.volume, 0),
    );
  }

  const last = white.minutes[white.minutes.length - 1];
  const tape = assembleTape({
    asOf: `${formatReplayStamp(ymd)} ${hhmmToLabel(last.hhmm)}:00`,
    asOfLabel: hhmmToLabel(last.hhmm),
    tradeDate: ymd,
    prevTradeDate: prev,
    marketStatus: "closed",
    source: yestComplete ? "live" : "partial",
    replay: true,
    market: def.id,
    marketLabel: def.label,
    boardTitle: def.boardTitle,
    amountLabel: def.amountLabel,
    indexLabel: def.indexLabel,
    caption: def.caption,
    yestComplete,
    yestSource: "sina",
    yellowNote: `${def.yellowNote}（回看为成交量加权均价）`,
    indices,
    minutes: buildMinutes({ white, yellow: indexVwap(white), todayLegs, yestLegs }),
    breadth: null,
  });
  cache.set(cacheKey, { at: Date.now(), tape });
  return tape;
}

function formatReplayStamp(ymd: string): string {
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

export type WatchRow = {
  symbol: string;
  name: string;
  price: number;
  pct: number;
  amountYi: number;
  yestYi: number;
  gapPct: number | null;
};

export async function fetchWatchBoard(symbols: string[], fuyaoKey = ""): Promise<WatchRow[]> {
  const list = [...new Set(symbols.map((symbol) => symbol.toLowerCase()))].slice(0, 12);
  if (!list.length) return [];
  const quotes = await fetchQuoteMap(list);
  const key = resolveFuyaoKey(fuyaoKey);
  return Promise.all(
    list.map(async (symbol) => {
      const quote = quotes.get(symbol);
      const minute = await fetchMinute(symbol).catch(() => null);
      const today = minute ? parseMinuteQuery(symbol, minute) : emptySession("", quote?.prevClose ?? 0);
      const amount = today.minutes.reduce((sum, bar) => sum + bar.amountDelta, 0);
      const lastHhmm = [...today.minutes].reverse().find((bar) => bar.price > 0)?.hhmm ?? "";
      let yest = 0;
      const bars = await fetchSinaBars(symbol).catch(() => [] as SinaBar[]);
      const days = [...new Set(bars.map((bar) => bar.ymd))].filter((day) => day < (today.date || "99999999")).sort();
      const prev = days.at(-1) ?? "";
      if (prev) {
        const session = sessionOf(bars, prev);
        const same = session.minutes.filter((bar) => !lastHhmm || bar.hhmm <= lastHhmm).reduce((sum, bar) => sum + bar.amountDelta, 0);
        const full = session.minutes.reduce((sum, bar) => sum + bar.amountDelta, 0);
        const official = await stockDayTurnover(key, symbol, prev).catch(() => 0);
        const ratio = official > 0 && full > 0 ? official / full : 1;
        yest = same * ratio;
      }
      const amountYi = (amount > 0 ? amount : (quote?.amountWan ?? 0) * 10000) / 1e8;
      const yestYi = yest / 1e8;
      return {
        symbol,
        name: quote?.name || symbol,
        price: quote?.price || today.minutes.at(-1)?.price || 0,
        pct: quote?.pct || 0,
        amountYi,
        yestYi,
        gapPct: yest > 0 && amount > 0 ? ((amount - yest) / yest) * 100 : null,
      };
    }),
  );
}

async function fetchQuoteMap(symbols: string[]): Promise<Map<string, Quote>> {
  const res = await fetch(`https://qt.gtimg.cn/q=${symbols.join(",")}`, {
    cache: "no-store",
    ...(typeof window === "undefined" ? { headers: { "User-Agent": UA, Referer: "https://finance.qq.com/" } } : {}),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  let body = "";
  try {
    body = new TextDecoder("gb18030").decode(buf);
  } catch {
    body = new TextDecoder("utf-8").decode(buf);
  }
  return parseQuotes(body);
}

function tradedCount(session: RawSession): number {
  return session.minutes.filter((minute) => minute.amountDelta > 0 || minute.volumeDelta > 0).length;
}

export async function fetchStockTape(symbol: string, name = "", fresh = false, fuyaoKey = "", ymd = ""): Promise<Tape> {
  const sym = symbol.toLowerCase();
  const stamp = shanghaiStamp();
  const want = /^\d{8}$/.test(ymd) && ymd !== stamp.ymd ? ymd : "";
  if (want) return fetchStockReplay(sym, name, want, fresh, fuyaoKey);
  const cached = cache.get(`stock:${sym}`);
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.tape;

  const { status } = sessionStatus();
  const [quotes, minutePayload, mk] = await Promise.all([
    fetchQuoteMap([sym]),
    fetchMinute(sym).catch(() => null),
    fetchMkline(sym).catch(() => ({ data: {} }) as MklineApi),
  ]);
  const quote = quotes.get(sym);
  const ypv = quoteYuanPerVol(quote);
  let today = minutePayload ? fillAmounts(parseMinuteQuery(sym, minutePayload), ypv) : emptySession("", quote?.prevClose ?? 0);
  const tradeDate = today.date || stamp.ymd;
  const fromMk = fillAmounts(parseMkline(sym, mk, tradeDate), ypv || 1);
  if (tradedCount(fromMk) > tradedCount(today) + 2) today = fromMk;
  today.prevClose = quote?.prevClose ?? today.prevClose;
  if (!quote && today.minutes.length === 0) throw new Error("个股行情获取失败");

  const yestYmd = yestDateOf(sym, mk, tradeDate);
  const key = resolveFuyaoKey(fuyaoKey);
  const official = yestYmd ? await stockDayTurnover(key, sym, yestYmd).catch(() => 0) : 0;
  let sinaYest = yestYmd ? await sinaSession(sym, yestYmd) : null;
  if (!sinaYest && yestYmd) sinaYest = await sinaSessionBefore(sym, tradeDate);
  let yest: RawSession;
  let yestSource: Tape["yestSource"] = "scaled";
  if (sinaYest) {
    yest = alignAmount(sinaYest, official || undefined);
    yestSource = "sina";
  } else if (yestYmd) {
    const vol = parseMkline(sym, mk, yestYmd);
    const yuan = official > 0 && sessionVol(vol) > 0 ? official / sessionVol(vol) : ypv || 1;
    yest = scaleAmountFromVolume(vol, yuan);
  } else {
    yest = emptySession("", today.prevClose);
  }

  const price = quote?.price || [...today.minutes].reverse().find((minute) => minute.price > 0)?.price || 0;
  const prevClose = quote?.prevClose || today.prevClose || price;
  const snap = snapFromQuote(
    sym.slice(2),
    quote?.name || name || sym,
    price,
    prevClose,
    quote?.open || price,
    quote?.high || price,
    quote?.low || price,
    ((quote?.amountWan ?? 0) * 10000) / 1e8,
    quote?.volume ?? 0,
  );
  const blank = snapFromQuote("", "", 0, 0, 0, 0, 0, 0, 0);
  const lastMinute = [...today.minutes].reverse().find((minute) => minute.price > 0);
  const label = quote?.name || name || sym;
  const tape = assembleTape({
    asOf: stamp.isoLike,
    asOfLabel: lastMinute ? hhmmToLabel(lastMinute.hhmm) : stamp.label,
    tradeDate,
    prevTradeDate: yestYmd,
    marketStatus: status,
    source: yest.minutes.length > 30 ? "live" : "partial",
    market: "overview",
    subject: "stock",
    symbol: sym,
    profile: "stock",
    marketLabel: label,
    boardTitle: `${label} 量能`,
    amountLabel: "成交额",
    indexLabel: label,
    caption: `${label}较昨日累计成交额缺口`,
    yestComplete: yest.minutes.length > 30,
    yestSource,
    yellowNote: "橙：黄线 = 分时均价",
    indices: { sh: snap, sz: blank, cyb: blank, kcb: blank, bse: blank, zz1000: blank },
    minutes: buildMinutes({ white: today, yellow: indexVwap(today), todayLegs: [today], yestLegs: [yest] }),
    breadth: null,
  });
  cache.set(`stock:${sym}`, { at: Date.now(), tape });
  return tape;
}

async function fetchStockReplay(symbol: string, name: string, ymd: string, fresh: boolean, fuyaoKey: string): Promise<Tape> {
  const cacheKey = `stock:${symbol}:${ymd}`;
  if (!fresh) {
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < REPLAY_CACHE_MS) return hit.tape;
  }
  const bars = await fetchSinaBars(symbol).catch(() => [] as SinaBar[]);
  const today = bars.some((bar) => bar.ymd === ymd) ? sessionOf(bars, ymd) : null;
  if (!today?.minutes.length) throw new Error("这一天没有该股的分钟行情，只能回看最近约 5 个交易日");
  const days = [...new Set(bars.map((bar) => bar.ymd))].sort();
  const prev = [...days].reverse().find((day) => day < ymd) ?? "";
  const yest = prev && bars.some((bar) => bar.ymd === prev) ? sessionOf(bars, prev) : null;
  const key = resolveFuyaoKey(fuyaoKey);
  const official = prev ? await stockDayTurnover(key, symbol, prev).catch(() => 0) : 0;
  const todayOfficial = await stockDayTurnover(key, symbol, ymd).catch(() => 0);
  const todayAligned = alignAmount(today, todayOfficial || undefined);
  const yestAligned = yest ? alignAmount(yest, official || undefined) : emptySession(prev, today.prevClose);
  const last = todayAligned.minutes[todayAligned.minutes.length - 1];
  const price = last?.price || 0;
  const prevClose = todayAligned.prevClose || price;
  const amount = todayAligned.minutes.reduce((sum, minute) => sum + minute.amountDelta, 0);
  const snap = snapFromQuote(
    symbol.slice(2),
    name || symbol,
    price,
    prevClose,
    todayAligned.minutes[0]?.price || price,
    price,
    price,
    amount / 1e8,
    0,
  );
  const blank = snapFromQuote("", "", 0, 0, 0, 0, 0, 0, 0);
  const tape = assembleTape({
    asOf: `${formatReplayStamp(ymd)} ${hhmmToLabel(last?.hhmm ?? "1500")}:00`,
    asOfLabel: hhmmToLabel(last?.hhmm ?? "1500"),
    tradeDate: ymd,
    prevTradeDate: prev,
    marketStatus: "closed",
    source: yestAligned.minutes.length > 30 ? "live" : "partial",
    replay: true,
    market: "overview",
    subject: "stock",
    symbol,
    profile: "stock",
    marketLabel: name || symbol,
    boardTitle: `${name || symbol} 量能`,
    amountLabel: "成交额",
    indexLabel: name || symbol,
    caption: `${name || symbol}较昨日累计成交额缺口`,
    yestComplete: yestAligned.minutes.length > 30,
    yestSource: "sina",
    yellowNote: "橙：黄线 = 分时均价（回看）",
    indices: { sh: snap, sz: blank, cyb: blank, kcb: blank, bse: blank, zz1000: blank },
    minutes: buildMinutes({ white: todayAligned, yellow: indexVwap(todayAligned), todayLegs: [todayAligned], yestLegs: [yestAligned] }),
    breadth: null,
  });
  cache.set(cacheKey, { at: Date.now(), tape });
  return tape;
}
