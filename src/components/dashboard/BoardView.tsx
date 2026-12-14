import { useState } from "react";
import { BOARD_PERIODS, BOARD_SIGNALS, PUSH_CHANNELS, signalLabel, type BoardPeriod, type BoardSignalId } from "@/lib/market/board";
import { useSettings } from "@/lib/store";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useBoardFeed } from "./useBoardAlerts";

export function BoardView({ onBack }: { onBack?: () => void }) {
  const [period, setPeriod] = useState<BoardPeriod>("day");
  const snapshot = useBoardFeed((s) => s.snapshot);
  const error = useBoardFeed((s) => s.error);
  const loading = useBoardFeed((s) => s.loading);
  const rules = useSettings((s) => s.boardRules);
  const setBoardSignal = useSettings((s) => s.setBoardSignal);
  const cards = snapshot?.periods[period] ?? [];
  const minuteHits = snapshot?.minuteHits ?? [];
  const banner = [
    ...cards.flatMap((card) => card.hits),
    ...minuteHits,
  ].filter((hit) => rules[hit.signal]?.enabled !== false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">指数看板</h1>
          <p className="text-2xs text-muted">15分、60分、日线、周线。布林、RSI、55均线，以及分时 M/W 缩量。</p>
        </div>
        {onBack ? (
          <button type="button" className="text-sm text-ink underline-offset-2 hover:underline" onClick={onBack}>
            返回盯盘
          </button>
        ) : (
          <a href="/" className="text-sm text-ink underline-offset-2 hover:underline">
            返回盯盘
          </a>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {BOARD_PERIODS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cn(
              "rounded-sm px-3 py-1.5 text-xs",
              period === item.id ? "bg-ink text-paper" : "bg-surface text-ink-soft shadow-[var(--shadow-border)]",
            )}
            onClick={() => setPeriod(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {banner.length ? (
        <div className="rounded-lg bg-down-soft px-4 py-3 text-sm text-ink">
          <div className="mb-1 text-xs font-semibold">当前触发</div>
          <ul className="space-y-1">
            {banner.map((hit) => (
              <li key={hit.id}>
                {hit.title}
                <span className="ml-2 text-2xs text-muted">{hit.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? <p className="text-sm text-down">{error}</p> : null}
      {loading && !snapshot ? <p className="text-sm text-muted">正在读取各周期指数…</p> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {cards.map((card) => (
          <article key={card.symbol} className="rounded-lg bg-surface p-4 shadow-[var(--shadow-border)]">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-sm font-semibold">{card.name}</h2>
              <span className={cn("font-mono text-sm", card.pct >= 0 ? "text-up" : "text-down")}>
                {card.price.toFixed(2)}
                <span className="ml-1 text-xs">
                  {card.pct >= 0 ? "+" : ""}
                  {card.pct.toFixed(2)}%
                </span>
              </span>
            </div>
            <p className="mt-1 font-mono text-2xs text-muted">{card.time}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">RSI</dt>
                <dd className="font-mono">{card.rsi == null ? "—" : card.rsi.toFixed(1)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">距55</dt>
                <dd className="font-mono">
                  {card.maDist == null ? "—" : `${card.maDist >= 0 ? "+" : ""}${card.maDist.toFixed(2)}%`}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">布林上</dt>
                <dd className="font-mono">{card.bollUp == null ? "—" : card.bollUp.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">布林下</dt>
                <dd className="font-mono">{card.bollLow == null ? "—" : card.bollLow.toFixed(2)}</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {card.hits.length ? (
                card.hits.map((hit) => (
                  <span key={hit.id} className="rounded-sm bg-paper px-2 py-1 text-2xs text-ink">
                    {signalLabel(hit.signal)}
                  </span>
                ))
              ) : (
                <span className="text-2xs text-muted">这一根没有触发</span>
              )}
            </div>
          </article>
        ))}
      </div>
      {minuteHits.length ? (
        <section className="rounded-lg bg-surface p-4 shadow-[var(--shadow-border)]">
          <h2 className="text-sm font-semibold">分时形态</h2>
          <ul className="mt-2 space-y-1 text-xs">
            {minuteHits.map((hit) => (
              <li key={hit.id}>{hit.detail}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="rounded-lg bg-surface p-4 shadow-[var(--shadow-border)]">
        <h2 className="text-sm font-semibold">信号开关</h2>
        <p className="mt-1 text-2xs text-muted">每一项可以单独关闭。通道勾选后，才会发到已经配置好的对应通知。</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">信号</th>
                <th className="py-2 pr-3 font-medium">启用</th>
                {PUSH_CHANNELS.map((channel) => (
                  <th key={channel.id} className="px-1 py-2 font-medium">
                    {channel.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BOARD_SIGNALS.map((signal) => (
                <SignalRow key={signal.id} id={signal.id} label={signal.label} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function SignalRow({ id, label }: { id: BoardSignalId; label: string }) {
  const row = useSettings((s) => s.boardRules[id]);
  const setBoardSignal = useSettings((s) => s.setBoardSignal);
  return (
    <tr className="border-t border-line">
      <td className="py-2 pr-3">{label}</td>
      <td className="py-2 pr-3">
        <Switch checked={row.enabled} onCheckedChange={(on) => setBoardSignal(id, { enabled: on })} />
      </td>
      {PUSH_CHANNELS.map((channel) => (
        <td key={channel.id} className="px-1 py-2">
          <input
            type="checkbox"
            className="size-3.5 accent-[var(--color-ink)]"
            checked={row.channels[channel.id] !== false}
            onChange={(event) => setBoardSignal(id, { channel: channel.id, on: event.target.checked })}
          />
        </td>
      ))}
    </tr>
  );
}
