import { useEffect, useState } from "react";
import { getWatchBoard, searchStocks } from "@/lib/market/functions";
import { useSettings, type WatchItem } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Row = {
  symbol: string;
  name: string;
  price: number;
  pct: number;
  amountYi: number;
  yestYi: number;
  gapPct: number | null;
};

export function WatchList() {
  const watchlist = useSettings((s) => s.watchlist);
  const fuyaoKey = useSettings((s) => s.dataSource.fuyaoKey);
  const setFuyaoKey = useSettings((s) => s.setFuyaoKey);
  const addWatch = useSettings((s) => s.addWatch);
  const removeWatch = useSettings((s) => s.removeWatch);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<WatchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState(fuyaoKey);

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

  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));

  return (
    <section className="rounded-lg bg-surface p-4 shadow-[var(--shadow-border)]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">个股监控</h3>
          <p className="text-2xs text-muted">按代码或名称搜索添加，对比该股昨日同一分钟的成交额。</p>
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
            const up = (row?.pct ?? 0) >= 0;
            const loose = (row?.gapPct ?? 0) >= 0;
            return (
              <li key={item.symbol} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <div className="min-w-36">
                  <div className="font-medium">{item.name}</div>
                  <div className="font-mono text-2xs text-muted">{item.symbol.slice(2)}</div>
                </div>
                <div className={cn("font-mono", up ? "text-up" : "text-down")}>
                  {row ? row.price.toFixed(2) : "—"}
                  <span className="ml-1 text-xs">{row ? `${row.pct >= 0 ? "+" : ""}${row.pct.toFixed(2)}%` : ""}</span>
                </div>
                <div className="font-mono text-xs text-ink-soft">
                  {row ? `${row.amountYi.toFixed(1)}亿` : "加载中"}
                </div>
                <div className={cn("text-xs", row?.gapPct == null ? "text-muted" : loose ? "text-up" : "text-down")}>
                  {row?.gapPct == null ? "昨日同期 —" : `${loose ? "放量" : "缩量"} ${row.gapPct >= 0 ? "+" : ""}${row.gapPct.toFixed(1)}%`}
                </div>
                <button type="button" className="ml-auto text-2xs text-muted hover:text-ink" onClick={() => removeWatch(item.symbol)}>
                  移除
                </button>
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
