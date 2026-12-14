import { Bell, ChevronLeft, ChevronRight, Download, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MessageInbox } from "@/components/dashboard/MessageInbox";
import { formatYmd, shanghaiStamp, statusLabel } from "@/lib/market/shanghai";
import type { Tape } from "@/lib/market/types";

export function HeaderBar({
  tape,
  onRefresh,
  refreshing,
  onOpenPush,
  onExport,
  exporting,
  historyDates,
  viewDate,
  onViewDate,
}: {
  tape: Tape | null;
  onRefresh: () => void;
  refreshing: boolean;
  onOpenPush: () => void;
  onExport: () => void;
  exporting: boolean;
  historyDates: string[];
  viewDate: string | null;
  onViewDate: (date: string | null) => void;
}) {
  const live =
    !tape?.replay &&
    (tape?.marketStatus === "morning" || tape?.marketStatus === "afternoon" || tape?.marketStatus === "auction");
  const today = shanghaiStamp().ymd;
  const liveDay = !tape?.replay && tape?.tradeDate ? tape.tradeDate : today;
  const past = historyDates.filter((day) => day !== liveDay && day !== today);
  const index = viewDate ? past.indexOf(viewDate) : -1;
  const canPrev = past.length > 0 && (viewDate === null || index > 0);
  const canNext = viewDate !== null;

  function step(dir: -1 | 1) {
    if (dir < 0) {
      if (!viewDate) onViewDate(past[past.length - 1] ?? null);
      else if (index > 0) onViewDate(past[index - 1]);
      return;
    }
    if (index >= 0 && index < past.length - 1) onViewDate(past[index + 1]);
    else onViewDate(null);
  }

  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-surface shadow-[var(--shadow-border)]">
          <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
            <rect x="4" y="8" width="2" height="12" rx="0.5" fill="var(--color-up)" />
            <rect x="8" y="5" width="2" height="15" rx="0.5" fill="var(--color-up)" />
            <rect x="12" y="14" width="2" height="10" rx="0.5" fill="var(--color-down)" />
            <path d="M4 22 C10 20 16 18 28 19" fill="none" stroke="var(--color-white-line)" strokeWidth="1.6" />
            <path d="M4 19 C12 16 18 17 28 14" fill="none" stroke="var(--color-yellow-line)" strokeWidth="1.6" />
          </svg>
        </div>
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-ink">量能黄白线</h1>
          <p className="text-xs text-muted">A股分市场日内量能与黄白线盯盘</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {tape ? (
          <Badge tone={tape.replay ? "neutral" : live ? "live" : "muted"}>
            {live ? <span className="size-1.5 rounded-full bg-up" /> : null}
            {tape.replay ? "历史回看" : statusLabel(tape.marketStatus)}
          </Badge>
        ) : null}
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => step(-1)} disabled={!canPrev} aria-label="前一交易日">
            <ChevronLeft />
          </Button>
          <select
            className="h-8 rounded-sm bg-surface px-2 font-mono text-xs text-ink shadow-[var(--shadow-border)]"
            value={viewDate ?? "live"}
            onChange={(e) => onViewDate(e.target.value === "live" ? null : e.target.value)}
            aria-label="选择交易日"
          >
            <option value="live">最新{tape && !tape.replay ? ` ${tape.tradeDateLabel}` : ""}</option>
            {[...past].reverse().map((day) => (
              <option key={day} value={day}>
                {formatYmd(day)}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={() => step(1)} disabled={!canNext} aria-label="后一交易日">
            <ChevronRight />
          </Button>
        </div>
        {tape ? <span className="font-mono text-xs text-muted">截至 {tape.asOfLabel}</span> : null}
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw className={refreshing ? "animate-spin" : ""} />
          刷新
        </Button>
        <Button variant="outline" size="sm" onClick={onExport} disabled={!tape || exporting}>
          <Download />
          {exporting ? "导出中…" : "导出 HTML"}
        </Button>
        <MessageInbox />
        <a href="/board" className="inline-flex h-8 items-center rounded-sm bg-surface px-3 text-xs text-ink shadow-[var(--shadow-border)]">
          指数看板
        </a>
        <Button size="sm" onClick={onOpenPush}>
          <Bell />
          推送设置
        </Button>
      </div>
    </header>
  );
}