import type { Tape } from "@/lib/market/types";
import { formatYi } from "@/lib/utils";
import { TapeCharts } from "./TapeCharts";
import { Badge } from "@/components/ui/badge";

export function TapeBoard({ tape }: { tape: Tape }) {
  const up = tape.gapBias === "up";
  return (
    <section className="rounded-lg bg-surface px-3 py-4 shadow-[var(--shadow-border)] sm:px-5">
      <div className="border-b border-line pb-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm sm:text-base">
          <h2 className="font-semibold tracking-tight">{tape.boardTitle}</h2>
          <span className="text-muted">|</span>
          <Badge tone={up ? "up" : tape.gapBias === "down" ? "down" : "neutral"}>{tape.headline}</Badge>
          {tape.inflection ? (
            <>
              <span className="text-muted">|</span>
              <span className="text-ink-soft">
                拐点 {tape.inflection.time} {formatYi(tape.inflection.gapYi, 0)}
                {tape.inflection.confirmed ? `，${tape.inflection.confirmTime} 确认` : "，待确认"}
              </span>
            </>
          ) : null}
          <span className="text-muted">|</span>
          <span className="text-muted">截至 {tape.asOfLabel}</span>
        </div>
        <p className="mt-1.5 text-2xs leading-relaxed text-muted">
          分钟成交额增量：红=较昨日同时分钟放量，绿=缩量；较昨日累计 {formatYi(tape.gapYi, 0)}（
          {up ? "放量" : tape.gapBias === "down" ? "缩量" : "平衡"}）
          {tape.yestComplete ? "" : "。昨日分时不全，缺口仅供参考"}
        </p>
      </div>
      <TapeCharts tape={tape} />
      <p className="mt-2 text-2xs text-muted">
        {tape.yellowNote}。仅供研究参考，不构成投资建议。数据来源：交易所公开行情。
      </p>
    </section>
  );
}
