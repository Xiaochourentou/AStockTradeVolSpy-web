import type { IndexSnap, MarketScope, Tape } from "@/lib/market/types";
import { formatNumber, formatPct, formatPts } from "@/lib/utils";
import { cn } from "@/lib/utils";

function Card({
  label,
  snap,
  extra,
  active,
  onClick,
}: {
  label: string;
  snap: IndexSnap;
  extra?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const up = snap.change >= 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-w-0 rounded-md bg-surface px-3.5 py-3 text-left shadow-[var(--shadow-border)]",
        active && "ring-1 ring-ink/40",
        onClick && "hover:bg-paper-2",
      )}
    >
      <div className="text-2xs text-muted">{label}</div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="font-mono text-base font-medium tabular-nums tracking-tight sm:text-lg">
          {formatNumber(snap.price)}
        </span>
        <span className={cn("font-mono text-xs tabular-nums", up ? "text-up" : "text-down")}>
          {formatPct(snap.pct)}
        </span>
      </div>
      <div className="mt-1 flex justify-between font-mono text-2xs text-muted tabular-nums">
        <span>{formatPts(snap.change)}</span>
        <span>{extra}</span>
      </div>
    </button>
  );
}

export function SnapshotStrip({
  tape,
  onSelect,
}: {
  tape: Tape;
  onSelect?: (scope: MarketScope) => void;
}) {
  const scope = tape.market;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <Card
        label="上证指数"
        snap={tape.indices.sh}
        extra={`成交 ${tape.indices.sh.amountYi.toFixed(0)}亿`}
        active={scope === "overview" || scope === "hs"}
        onClick={() => onSelect?.("hs")}
      />
      <Card
        label="深证成指"
        snap={tape.indices.sz}
        extra={`成交 ${tape.indices.sz.amountYi.toFixed(0)}亿`}
        active={scope === "overview" || scope === "hs"}
        onClick={() => onSelect?.("hs")}
      />
      <Card
        label="创业板指"
        snap={tape.indices.cyb}
        extra={`成交 ${tape.indices.cyb.amountYi.toFixed(0)}亿`}
        active={scope === "cyb"}
        onClick={() => onSelect?.("cyb")}
      />
      <Card
        label="科创50"
        snap={tape.indices.kcb}
        extra={`成交 ${tape.indices.kcb.amountYi.toFixed(0)}亿`}
        active={scope === "star"}
        onClick={() => onSelect?.("star")}
      />
      <Card
        label="北证50"
        snap={tape.indices.bse}
        extra={`成交 ${tape.indices.bse.amountYi.toFixed(0)}亿`}
        active={scope === "bse"}
        onClick={() => onSelect?.("bse")}
      />
      <div className="min-w-0 rounded-md bg-surface px-3.5 py-3 shadow-[var(--shadow-border)]">
        <div className="text-2xs text-muted">{tape.amountLabel}</div>
        <div className="mt-1 font-mono text-lg font-medium tabular-nums">{tape.totalAmountYi.toFixed(0)}亿</div>
        <div className="mt-1 font-mono text-2xs text-muted tabular-nums">
          较昨日同期 {tape.gapYi >= 0 ? "+" : ""}
          {tape.gapYi.toFixed(0)}亿
        </div>
      </div>
    </div>
  );
}
