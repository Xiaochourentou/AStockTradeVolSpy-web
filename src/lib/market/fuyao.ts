const BASE = "https://fuyao.aicubes.cn";

export type TickerHit = { thscode: string; ticker: string; name: string; exchange: string };

export function resolveFuyaoKey(explicit?: string): string {
  const fromEnv = typeof process !== "undefined" ? (process.env.FUYAO_API_KEY ?? "") : "";
  return (explicit || fromEnv).trim();
}

export function symbolToThscode(symbol: string): string | null {
  const raw = symbol.trim().toLowerCase();
  const m = /^(sh|sz|bj)(\d{6})$/.exec(raw);
  if (!m) return null;
  const suffix = m[1] === "sh" ? "SH" : m[1] === "sz" ? "SZ" : "BJ";
  return `${m[2]}.${suffix}`;
}

export function thscodeToSymbol(thscode: string): string {
  const [code, ex] = thscode.split(".");
  const prefix = ex === "SH" ? "sh" : ex === "BJ" ? "bj" : "sz";
  return `${prefix}${code}`;
}

function ymdFromMs(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
  return parts.replace(/-/g, "");
}

function dayStartMs(ymd: string): number {
  return Date.parse(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T00:00:00+08:00`);
}

async function fuyaoGet<T>(path: string, key: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "X-api-key": key, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`同花顺 HTTP ${res.status}`);
  const body = (await res.json()) as { code?: number; message?: string; data?: T };
  if (body.code !== 0) throw new Error(body.message || `同花顺错误 ${body.code}`);
  return body.data as T;
}

export async function searchTickers(query: string, key: string): Promise<TickerHit[]> {
  const q = query.trim();
  if (!q || !key) return [];
  const data = await fuyaoGet<{ item?: TickerHit[] }>(
    `/api/meta/tickers/search?q=${encodeURIComponent(q)}&asset_type=a-share&limit=8`,
    key,
  );
  return (data.item ?? []).filter((item) => item.thscode && item.name);
}

type DailyItem = { date_ms: number; turnover?: number };

export async function indexDayTurnover(
  key: string,
  symbols: string[],
  ymd: string,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!key || !ymd) return out;
  const codes = symbols.map(symbolToThscode).filter((code): code is string => Boolean(code));
  if (!codes.length) return out;
  const start = dayStartMs(ymd);
  const end = start + 36 * 60 * 60 * 1000;
  type DayRow = { thscode?: string; date_ms?: number; turnover?: number; item?: DailyItem[] };
  const data = await fuyaoGet<{ item?: DayRow[] }>(
    `/api/a-share-index/prices/historical-batch?thscodes=${codes.join(",")}&interval=1d&start=${start}&end=${end}`,
    key,
  ).catch(async (): Promise<{ item: DayRow[] }> => {
    const merged: DayRow[] = [];
    for (const code of codes) {
      const one = await fuyaoGet<{ item?: DailyItem[]; thscode?: string }>(
        `/api/a-share-index/prices/historical?thscode=${code}&interval=1d&start=${start}&end=${end}`,
        key,
      ).catch(() => null);
      for (const row of one?.item ?? []) merged.push({ ...row, thscode: one?.thscode ?? code });
    }
    return { item: merged };
  });
  const flat: Array<DailyItem & { thscode?: string }> = [];
  for (const row of data.item ?? []) {
    if (row.item) {
      for (const bar of row.item) flat.push({ ...bar, thscode: row.thscode });
    } else if (row.date_ms) {
      flat.push({ date_ms: row.date_ms, turnover: row.turnover, thscode: row.thscode });
    }
  }
  for (const row of flat) {
    if (!row.thscode || ymdFromMs(row.date_ms) !== ymd || !(row.turnover && row.turnover > 0)) continue;
    const symbol = thscodeToSymbol(row.thscode);
    out.set(symbol, row.turnover);
  }
  return out;
}

export async function stockDayTurnover(key: string, symbol: string, ymd: string): Promise<number> {
  const code = symbolToThscode(symbol);
  if (!key || !code || !ymd) return 0;
  const start = dayStartMs(ymd);
  const data = await fuyaoGet<{ item?: DailyItem[] }>(
    `/api/a-share/prices/historical?thscode=${code}&interval=1d&adjust=none&start=${start}&end=${start + 36 * 60 * 60 * 1000}`,
    key,
  );
  const row = (data.item ?? []).find((item) => ymdFromMs(item.date_ms) === ymd);
  return row?.turnover && row.turnover > 0 ? row.turnover : 0;
}

export async function probeFuyaoKey(key: string): Promise<{ ok: boolean; message: string }> {
  const token = key.trim();
  if (!token) return { ok: false, message: "未填写 Key" };
  try {
    const res = await fetch(
      `${BASE}/api/meta/tickers/search?q=${encodeURIComponent("平安")}&asset_type=a-share&limit=1`,
      { headers: { "X-api-key": token, Accept: "application/json" } },
    );
    if (res.status === 401 || res.status === 403) return { ok: false, message: "Key 无效" };
    if (!res.ok) return { ok: false, message: `验证失败（HTTP ${res.status}）` };
    const body = (await res.json()) as { code?: number; message?: string };
    if (body.code === 0) return { ok: true, message: "Key 有效" };
    return { ok: false, message: body.message || "Key 无效" };
  } catch {
    return { ok: false, message: "验证失败，网络不可用" };
  }
}
