import type { Tape, TapeEvent } from "@/lib/market/types";
import { cn } from "@/lib/utils";

const kindLabel: Record<TapeEvent["kind"], string> = {
  inflection: "拐点",
  gap: "缺口",
  cross: "交叉",
  spread: "黄白差",
  stall: "滞涨",
  stabilize: "止跌",
  major: "转折",
  summary: "摘要",
};

export function EventLog({ tape }: { tape: Tape }) {
  const events = [...tape.events].reverse();
  const important = events.filter((e) => e.kind === "stall" || e.kind === "stabilize" || e.kind === "major");
  const rest = events.filter((e) => e.kind !== "stall" && e.kind !== "stabilize" && e.kind !== "major");
  return (
    <section className="rounded-lg bg-surface p-4 shadow-[var(--shadow-border)]">
      <h3 className="text-sm font-semibold tracking-tight">重要提示</h3>
      <p className="mt-0.5 text-2xs text-muted">大幅转折、放量滞涨、缩量止跌。一般拐点仍在下方</p>
      {important.length ? (
        <ul className="mt-3 space-y-2">
          {important.map((e) => (
            <EventRow key={e.id} event={e} pinned />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted">暂无大幅转折、放量滞涨或缩量止跌</p>
      )}
      <h3 className="mt-4 text-sm font-semibold tracking-tight">拐点与预警</h3>
      <p className="mt-0.5 text-2xs text-muted">根据最新分时自动识别，可推送到微信 / QQ</p>
      <ul className="mt-3 space-y-2">
        {rest.map((e) => (
          <EventRow key={e.id} event={e} />
        ))}
      </ul>
    </section>
  );
}

function EventRow({ event: e, pinned = false }: { event: TapeEvent; pinned?: boolean }) {
  return (
    <li className={cn("flex gap-3 rounded-sm px-3 py-2.5", pinned ? "bg-paper" : "bg-paper/70")}>
      <span className="w-12 shrink-0 font-mono text-2xs text-muted">{e.time}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "text-2xs",
              e.level === "high" ? "text-up" : e.level === "warn" ? "text-yellow-line" : "text-muted",
            )}
          >
            {pinned ? "重要" : kindLabel[e.kind]}
          </span>
          <span className="text-sm font-medium">{e.title.replace(/^重要(?:提示|变化) · /, "")}</span>
        </div>
        <p className="mt-0.5 text-xs text-ink-soft">{e.detail}</p>
      </div>
    </li>
  );
}
