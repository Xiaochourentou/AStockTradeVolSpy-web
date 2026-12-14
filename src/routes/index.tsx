import { HeaderBar } from "@/components/dashboard/HeaderBar";
import { SnapshotStrip } from "@/components/dashboard/SnapshotStrip";
import { TapeBoard } from "@/components/dashboard/TapeBoard";
import { EventLog } from "@/components/dashboard/EventLog";
import { Readout } from "@/components/dashboard/Readout";
import { PushDialog } from "@/components/dashboard/PushDialog";
import { MarketTabs } from "@/components/dashboard/MarketTabs";
import { useTapeAlerts } from "@/components/dashboard/useTapeAlerts";
import { useBoardFeed } from "@/components/dashboard/useBoardAlerts";
import { allHits, type BoardHit } from "@/lib/market/board";
import { getMarketTape } from "@/lib/market/functions";
import { loadReplayDates, loadTape } from "@/lib/market/client";
import { downloadStandaloneHtml } from "@/lib/market/html-export";
import { WatchList } from "@/components/dashboard/WatchList";
import { isTradingHours, refetchMs, shanghaiStamp } from "@/lib/market/shanghai";
import { MARKET_SCOPES, isMarketScope, type MarketScope } from "@/lib/market/scopes";
import type { Tape } from "@/lib/market/types";
import { useSettings } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";

const SCOPE_KEY = "tape-market-scope";

function readScope(): MarketScope {
  if (typeof window === "undefined") return "overview";
  try {
    const raw = window.localStorage.getItem(SCOPE_KEY);
    if (isMarketScope(raw)) return raw;
  } catch {
    /* ignore */
  }
  return "overview";
}

export const Route = createFileRoute("/")({
  loader: async () => {
    try {
      return await getMarketTape({ data: { scope: "overview" } });
    } catch {
      return null;
    }
  },
  component: Home,
});

function tapeKey(scope: MarketScope, date: string | null) {
  return `${scope}|${date ?? "live"}`;
}

function Home() {
  const initial = Route.useLoaderData();
  const [scope, setScope] = useState<MarketScope>("overview");
  const [viewDate, setViewDate] = useState<string | null>(null);
  const [historyDates, setHistoryDates] = useState<string[]>([]);
  const [tapes, setTapes] = useState<Partial<Record<string, Tape>>>(() =>
    initial ? { [tapeKey("overview", null)]: initial } : {},
  );
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(!initial);
  const [pushOpen, setPushOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const board = useBoardFeed((s) => s.snapshot);
  const boardRules = useSettings((s) => s.boardRules);

  const tape = tapes[tapeKey(scope, viewDate)] ?? null;
  const leftReplay = useRef(false);
  const alertTapes = useMemo(() => {
    if (viewDate) return [];
    return MARKET_SCOPES.map((id) => tapes[tapeKey(id, null)]).filter((item): item is Tape => Boolean(item));
  }, [tapes, viewDate]);

  const loadGen = useRef<Record<string, number>>({});
  const refreshingRef = useRef(false);

  async function load(target: MarketScope, date: string | null, silent = false) {
    if (silent && refreshingRef.current) return;
    const key = tapeKey(target, date);
    const gen = (loadGen.current[key] ?? 0) + 1;
    loadGen.current[key] = gen;
    if (!silent) {
      refreshingRef.current = true;
      setRefreshing(true);
    }
    try {
      const next = await loadTape(target, date, !silent, useSettings.getState().dataSource.fuyaoKey);
      if (loadGen.current[key] !== gen) return;
      setTapes((prev) => ({ ...prev, [key]: next }));
      if (!silent) setError(null);
    } catch (err) {
      if (loadGen.current[key] !== gen) return;
      const message = err instanceof Error ? err.message : "行情获取失败";
      if (!silent) {
        setError(message);
        toast.error(message);
      }
    } finally {
      if (!silent && loadGen.current[key] === gen) {
        refreshingRef.current = false;
        setBootstrapping(false);
        setRefreshing(false);
      } else if (loadGen.current[key] === gen) {
        setBootstrapping(false);
      }
    }
  }

  useEffect(() => {
    const saved = readScope();
    if (saved !== "overview") setScope(saved);
    void load(saved, null, saved === "overview" && Boolean(initial));
    void loadReplayDates()
      .then((days) => setHistoryDates(days))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SCOPE_KEY, scope);
    } catch {
      /* ignore */
    }
    if (!tapes[tapeKey(scope, viewDate)] || (viewDate === null && leftReplay.current)) {
      leftReplay.current = false;
      void load(scope, viewDate);
    }
    leftReplay.current = viewDate !== null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, viewDate]);

  useEffect(() => {
    if (viewDate) return;
    const ms = refetchMs(tape?.marketStatus ?? "closed");
    const id = window.setInterval(() => {
      void load(scope, null, true);
    }, ms);
    return () => window.clearInterval(id);
  }, [tape?.marketStatus, scope, viewDate]);

  function changeScope(next: MarketScope) {
    setScope(next);
  }

  async function exportHtml() {
    if (!tape) return;
    setExporting(true);
    try {
      await downloadStandaloneHtml(tape);
      toast.success("已导出单文件 HTML");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "导出失败");
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    if (viewDate) return;
    const status = tape?.marketStatus ?? "closed";
    if (!isTradingHours(status)) return;
    const pull = () => {
      const markets = useSettings.getState().rules.alertMarkets;
      for (const id of MARKET_SCOPES) {
        if (id === scope) continue;
        if (markets && markets[id] === false) continue;
        void load(id, null, true);
      }
    };
    pull();
    const id = window.setInterval(pull, refetchMs(status));
    return () => window.clearInterval(id);
  }, [viewDate, tape?.marketStatus, scope]);

  const stale = isTapeStale(tape);
  const staleOnce = useRef("");

  useEffect(() => {
    if (!tape || !stale || viewDate) return;
    const mark = `${tape.market}|${tape.asOfLabel}`;
    if (staleOnce.current === mark) return;
    staleOnce.current = mark;
    void load(scope, null, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, tape?.asOfLabel, tape?.market, viewDate, scope]);

  useTapeAlerts(alertTapes);

  return (
    <main className="mx-auto flex min-h-dvh w-full flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6 xl:px-8">
      <HeaderBar
        tape={tape}
        onRefresh={() => void load(scope, viewDate)}
        refreshing={refreshing || bootstrapping}
        onOpenPush={() => setPushOpen(true)}
        onExport={() => void exportHtml()}
        exporting={exporting}
        historyDates={historyDates}
        viewDate={viewDate}
        onViewDate={setViewDate}
      />
      {stale ? (
        <div className="rounded-lg bg-down-soft px-4 py-2 text-sm text-down">
          行情已超过 5 分钟没有更新（截至 {tape?.asOfLabel}），正在重新拉取。
        </div>
      ) : null}
      <MarketTabs value={scope} onChange={changeScope} />
      {board ? (
        <BoardBanner hits={allHits(board).filter((hit) => hit.fresh && boardRules[hit.signal]?.enabled !== false)} />
      ) : null}
      {tape && (tape.majorTurns?.length ?? 0) > 0 ? <MajorBanner tape={tape} /> : null}

      {tape ? (
        <>
          <SnapshotStrip tape={tape} onSelect={changeScope} />
          <WatchList viewDate={viewDate} />
          <TapeBoard tape={tape} />
          <div className="grid gap-4 lg:grid-cols-2">
            <EventLog tape={tape} />
            <Readout tape={tape} />
          </div>
        </>
      ) : bootstrapping || refreshing ? (
        <LoadingState />
      ) : (
        <EmptyState message={error} onRetry={() => void load(scope, viewDate)} loading={refreshing} />
      )}

      <PushDialog open={pushOpen} onOpenChange={setPushOpen} tape={tape} />
    </main>
  );
}

function isTapeStale(tape: Tape | null): boolean {
  if (!tape || tape.replay) return false;
  if (tape.marketStatus !== "morning" && tape.marketStatus !== "afternoon") return false;
  const match = /^(\d{2}):(\d{2})$/.exec(tape.asOfLabel);
  if (!match) return false;
  const now = shanghaiStamp();
  const lag = now.hour * 60 + now.minute - (Number(match[1]) * 60 + Number(match[2]));
  return lag >= 5;
}

function BoardBanner({ hits }: { hits: BoardHit[] }) {
  if (!hits.length) return null;
  return (
    <a href="/board" className="block rounded-lg bg-down-soft px-4 py-2.5 text-sm text-ink">
      <span className="mr-2 rounded-sm bg-ink px-1.5 py-0.5 text-2xs font-semibold text-surface">指数看板</span>
      {hits
        .slice(0, 3)
        .map((hit) => hit.title)
        .join("；")}
      {hits.length > 3 ? ` 等 ${hits.length} 条` : ""}
    </a>
  );
}

function MajorBanner({ tape }: { tape: Tape }) {
  const turn = tape.majorTurns[tape.majorTurns.length - 1];
  if (!turn) return null;
  const up = turn.to === "up";
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-2.5 text-sm",
        up ? "bg-up-soft text-up" : "bg-down-soft text-down",
      )}
    >
      <span className="rounded-sm bg-ink px-1.5 py-0.5 text-2xs font-semibold text-surface">重要变化</span>
      <span className="font-medium text-ink">
        {tape.marketLabel} · {tape.indexLabel}
      </span>
      <span className="font-mono">{turn.time}</span>
      <span className="font-semibold">{up ? "缩量转放量" : "放量转缩量"}</span>
      <span className="font-mono text-ink">
        10分钟 {turn.burstYi >= 0 ? "+" : ""}
        {turn.burstYi.toFixed(0)}亿，此后 {turn.legYi >= 0 ? "+" : ""}
        {turn.legYi.toFixed(0)}亿，至 {turn.endTime}
      </span>
    </div>
  );
}

function LoadingState() {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg bg-surface px-6 py-16 text-center shadow-[var(--shadow-border)]">
      <h2 className="text-base font-semibold">正在读取行情</h2>
      <p className="max-w-md text-sm text-ink-soft">从浏览器直连交易所公开行情，稍候即可盯盘。</p>
    </section>
  );
}

function EmptyState({
  message,
  onRetry,
  loading,
}: {
  message: string | null;
  onRetry: () => void;
  loading: boolean;
}) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg bg-surface px-6 py-16 text-center shadow-[var(--shadow-border)]">
      <h2 className="text-base font-semibold">无法加载行情</h2>
      <p className="max-w-md text-sm text-ink-soft">{message ?? "请稍后重试。"}</p>
      <Button onClick={onRetry} disabled={loading}>
        {loading ? "正在重试…" : "重新加载"}
      </Button>
    </section>
  );
}
