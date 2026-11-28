import type { Tape } from "@/lib/market/types";
import { formatYi } from "@/lib/utils";

function forecastYi(tape: Tape): number | null {
  let until = -1;
  for (let i = tape.minutes.length - 1; i >= 0; i--) {
    if (tape.minutes[i].amountDelta > 0) {
      until = i;
      break;
    }
  }
  if (until < 15) return null;
  let today = 0;
  let same = 0;
  let full = 0;
  tape.minutes.forEach((minute, index) => {
    full += minute.yestAmountDelta;
    if (index <= until) {
      today += minute.amountDelta;
      same += minute.yestAmountDelta;
    }
  });
  if (today <= 0 || same <= 0 || full <= same * 1.05) return null;
  return (today / same) * (full / 1e8);
}

export function Readout({ tape }: { tape: Tape }) {
  const forecast = forecastYi(tape);
  const items = [
    {
      k: "量能结论",
      v: tape.headline,
      d: tape.headlineDetail,
    },
    {
      k: tape.amountLabel,
      v: `${tape.totalAmountYi.toFixed(0)}亿`,
      d: `昨日同期约 ${tape.yestAmountYi.toFixed(0)}亿，缺口 ${formatYi(tape.gapYi, 0)}${tape.yestComplete ? "" : "（昨日分时不完整）"}${forecast != null ? `。按昨日节奏预计全天约 ${forecast.toFixed(0)} 亿` : ""}`,
    },
    {
      k: "黄白结构",
      v: tape.spread >= 0 ? "黄线在上 · 现价低于均价" : "白线在上 · 现价高于均价",
      d: `${tape.indexLabel} ${tape.white.toFixed(2)}，均价 ${tape.yellow.toFixed(2)}，黄白差 ${tape.spread >= 0 ? "+" : ""}${tape.spread.toFixed(2)}`,
    },
    {
      k: "极值",
      v: `峰值 ${tape.peak.time} ${formatYi(tape.peak.gapYi, 0)}`,
      d: `谷值 ${tape.trough.time} ${formatYi(tape.trough.gapYi, 0)}`,
    },
  ];

  return (
    <section className="rounded-lg bg-surface p-4 shadow-[var(--shadow-border)]">
      <h3 className="text-sm font-semibold tracking-tight">今日量能解读</h3>
      <ul className="mt-3 space-y-3">
        {items.map((it) => (
          <li key={it.k} className="border-l-2 border-line pl-3">
            <div className="text-2xs text-muted">{it.k}</div>
            <div className="text-sm font-medium">{it.v}</div>
            <div className="text-xs text-ink-soft">{it.d}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
