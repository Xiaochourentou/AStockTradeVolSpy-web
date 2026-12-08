import { useEffect, useState } from "react";
import { getStockTape, getWatchBoard, searchStocks, testFuyaoKey } from "@/lib/market/functions";
import type { Tape } from "@/lib/market/types";
import { useSettings, type WatchItem } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { TapeCharts } from "./TapeCharts";
import { useTapeAlerts } from "./useTapeAlerts";

type Row = {
  symbol: string;
  name: string;
  price: number;
  pct: number;
  amountYi: number;
  yestYi: number;
  gapPct: number | null;
};

export function WatchList({ viewDate = null }: { viewDate?: string | null }) {
  const watchlist = useSettings((s) => s.watchlist);
  const fuyaoKey = useSettings((s) => s.dataSource.fuyaoKey);
  const setFuyaoKey = useSettings((s) => s.setFuyaoKey);
  const addWatch = useSettings((s) => s.addWatch);
  const removeWatch = useSettings((s) => s.removeWatch);
  const stockAlerts = useSettings((s) => s.rules.stockAlerts);
  const alertStocks = useSettings((s) => s.rules.alertStocks);
  const setAlertStock = useSettings((s) => s.setAlertStock);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<WatchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState(fuyaoKey);
  const [keyTest, setKeyTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingKey, setTestingKey] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [tapes, setTapes] = useState<Record<string, Tape>>({});

  useEffect(() => {
    setKeyDraft(fuyaoKey);
  }, [fuyaoKey]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 && !/^\d{6}$/.test(q)) {
      setHits([]);
      return;
    }
    let cancel = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void searchStocks({ data: { q, fuyaoKey } })
        .then((items) => {
          if (cancel) return;
          setHits(
            items.map((item) => ({
              thscode: item.thscode,
              name: item.name,
              symbol: `${item.exchange === "SH" ? "sh" : item.exchange === "BJ" ? "bj" : "sz"}${item.ticker}`,
            })),
          );
        })
        .catch((err: unknown) => {
          if (!cancel) setError(err instanceof Error ? err.message : "搜索失败");
        })
        .finally(() => {
          if (!cancel) setSearching(false);
        });
    }, 280);
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [query, fuyaoKey]);

  useEffect(() => {
    if (!watchlist.length) {
      setRows([]);
      return;
    }
    let cancel = false;
    const pull = () => {
      void getWatchBoard({ data: { symbols: watchlist.map((item) => item.symbol), fuyaoKey } })
        .then((next) => {
          if (!cancel) {
            setRows(next);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (!cancel) setError(err instanceof Error ? err.message : "个股行情失败");
        });
    };
    pull();
    const timer = window.setInterval(pull, 20000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [watchlist, fuyaoKey]);

  useEffect(() => {
    const symbols = watchlist.map((item) => item.symbol);
    if (!symbols.length) {
      setTapes({});
      return;
    }
    let cancel = false;
    const pull = () => {
      void Promise.all(
        watchlist.map(async (item) => {
          try {
            const tape = await getStockTape({
              data: { symbol: item.symbol, name: item.name, fuyaoKey, date: viewDate ?? undefined },
            });
            return [item.symbol, tape] as const;
          } catch (err) {
            if (!cancel) setError(err instanceof Error ? err.message : "个股分时失败");
            return null;
          }
        }),
      ).then((pairs) => {
        if (cancel) return;
        setTapes((prev) => {
          const next: Record<string, Tape> = {};
          for (const pair of pairs) {
            if (pair) next[pair[0]] = pair[1];
            else if (prev[watchlist.find((item) => item.symbol === pair)?.symbol ?? ""]) {
              /* keep previous */
            }
          }
          for (const item of watchlist) {
            const old = prev[item.symbol];
            const sameDay = viewDate ? old?.tradeDate === viewDate : old?.replay !== true;
            if (!next[item.symbol] && old && sameDay) next[item.symbol] = old;
          }
          return next;
        });
      });
    };
    pull();
    const timer = window.setInterval(pull, 20000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [watchlist, fuyaoKey, viewDate]);

  useTapeAlerts(Object.values(tapes));

  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));

  return (
    <section className="rounded-lg bg-surface p-4 shadow-[var(--shadow-border)]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">个股监控</h3>
          <p className="text-2xs text-muted">点开个股查看和指数相同的分时、量能图。异动可按只股票推送。</p>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setFuyaoKey(keyDraft);
          }}
        >
          <Input
            value={keyDraft}
            onChange={(event) => setKeyDraft(event.target.value)}
            placeholder="同花顺 API Key，可随时修改"
            className="h-8 w-56 font-mono text-xs"
            type="password"
            autoComplete="off"
          />
          <Button type="submit" size="sm" variant="outline">
            保存 Key
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={testingKey}
            onClick={() => {
              setTestingKey(true);
              setKeyTest(null);
              void testFuyaoKey({ data: { fuyaoKey: keyDraft } })
                .then((result) => {
                  setKeyTest(result);
                  if (result.ok) setFuyaoKey(keyDraft);
                })
                .catch((err: unknown) => {
                  setKeyTest({ ok: false, message: err instanceof Error ? err.message : "验证失败" });
                })
                .finally(() => setTestingKey(false));
            }}
          >
            {testingKey ? "测试中…" : "测试 Key"}
          </Button>
          {keyTest ? <span className={keyTest.ok ? "text-xs text-up" : "text-xs text-down"}>{keyTest.message}</span> : null}
        </form>
      </div>
      <div className="relative mt-3 max-w-md">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索个股，如 茅台 或 600519"
          className="h-8"
        />
        {query.trim() && (searching || hits.length > 0) ? (
          <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-md bg-surface shadow-[var(--shadow-border)]">
            {hits.length === 0 ? (
              <li className="px-3 py-2 text-xs text-muted">{searching ? "搜索中…" : "没有匹配的 A 股"}</li>
            ) : (
              hits.map((hit) => (
                <li key={hit.thscode}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-paper"
                    onClick={() => {
                      addWatch(hit);
                      setQuery("");
                      setHits([]);
                    }}
                  >
                    <span>{hit.name}</span>
                    <span className="font-mono text-xs text-muted">{hit.symbol.slice(2)}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        ) : null}
      </div>
      {error ? <p className="mt-2 text-xs text-down">{error}</p> : null}
      {watchlist.length ? (
        <ul className="mt-3 divide-y divide-line">
          {watchlist.map((item) => {
            const row = bySymbol.get(item.symbol);
            const raw = tapes[item.symbol];
            const tape = viewDate ? (raw?.tradeDate === viewDate ? raw : undefined) : raw?.replay ? undefined : raw;
            const price = viewDate ? tape?.white : row?.price ?? tape?.white;
            const pct = viewDate ? tape?.indices.sh.pct : row?.pct ?? tape?.indices.sh.pct;
            const amount = viewDate ? tape?.totalAmountYi : row?.amountYi ?? tape?.totalAmountYi;
            const gapPct = viewDate
              ? tape && tape.yestAmountYi > 0
                ? ((tape.totalAmountYi - tape.yestAmountYi) / tape.yestAmountYi) * 100
                : null
              : row?.gapPct ?? null;
            const up = (pct ?? 0) >= 0;
            const loose = (gapPct ?? 0) >= 0;
            const pushOn = stockAlerts !== false && alertStocks?.[item.symbol] !== false;
            const shown = open === item.symbol;
            return (
              <li key={item.symbol} className="py-2 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className="min-w-36 text-left" onClick={() => setOpen(shown ? null : item.symbol)}>
                    <div className="font-medium">{item.name}</div>
                    <div className="font-mono text-2xs text-muted">{item.symbol.slice(2)} · {shown ? "收起图表" : "展开图表"}</div>
                  </button>
                  <div className={cn("font-mono", up ? "text-up" : "text-down")}>
                    {price == null ? "—" : price.toFixed(2)}
                    <span className="ml-1 text-xs">{pct == null ? "" : `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`}</span>
                  </div>
                  <div className="font-mono text-xs text-ink-soft">{amount == null ? "加载中" : `${amount.toFixed(1)}亿`}</div>
                  <div className={cn("text-xs", gapPct == null ? "text-muted" : loose ? "text-up" : "text-down")}>
                    {gapPct == null ? "昨日同期 —" : `${loose ? "放量" : "缩量"} ${gapPct >= 0 ? "+" : ""}${gapPct.toFixed(1)}%`}
                  </div>
                  <label className="inline-flex items-center gap-1 text-2xs text-ink-soft">
                    <input
                      type="checkbox"
                      className="size-3.5 accent-[var(--color-ink)]"
                      checked={pushOn}
                      onChange={(event) => setAlertStock(item.symbol, event.target.checked)}
                    />
                    推送
                  </label>
                  <button type="button" className="ml-auto text-2xs text-muted hover:text-ink" onClick={() => removeWatch(item.symbol)}>
                    移除
                  </button>
                </div>
                {shown ? (
                  <div className="mt-2 rounded-md bg-paper/60 px-2 py-2">
                    {tape ? (
                      <>
                        <p className="mb-1 text-2xs text-muted">
                          {tape.caption} · 截至 {tape.asOfLabel}
                          {tape.yestComplete ? "" : " · 昨日分时不全"}
                        </p>
                        <TapeCharts tape={tape} />
                      </>
                    ) : (
                      <p className="py-6 text-center text-xs text-muted">正在读取分时…</p>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-muted">还没有个股。搜索后加入，最多 12 只。</p>
      )}
    </section>
  );
}
