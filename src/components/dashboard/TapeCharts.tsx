import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { GapMark, MinuteBar, Tape, VolumeInterval, VolumePriceSpan } from "@/lib/market/types";
import { lastTradedIndex } from "@/lib/market/compute";
import { AXIS_HHMM, PAD, barWidth, niceMax, niceTicks, xAt, yMap } from "@/lib/market/chart-scale";
import { TRADING_MINUTES } from "@/lib/market/shanghai";
import { formatNumber, formatSpeed, formatYi, yi } from "@/lib/utils";

type Hover = {
  i: number;
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  source: "volume" | "interval" | "yw";
} | null;

type Zoom = { from: number; to: number; follow: boolean } | null;
type RangePick = { a: number; b: number };

const zoomByChart = new Map<string, Zoom>();
const pickByChart = new Map<string, RangePick | null>();

function chartKeyOf(tape: Tape) {
  const id = tape.subject === "stock" && tape.symbol ? `stock:${tape.symbol}` : `index:${tape.market}`;
  return `${id}:${tape.tradeDate}`;
}

function spanOf(from: number, to: number) {
  return Math.max(1, to - from + 1);
}

function xWin(i: number, width: number, from: number, to: number, padR = PAD.r) {
  return xAt(i - from, width, PAD.l, padR, spanOf(from, to));
}

function indexAt(
  x: number,
  width: number,
  from: number,
  to: number,
  padR: number,
  until: number,
  clamp = false,
): number | null {
  const plotLeft = PAD.l;
  const plotRight = width - padR;
  if (!clamp && (x < plotLeft || x > plotRight)) return null;
  const inner = Math.max(1, plotRight - plotLeft);
  const n = spanOf(from, to);
  const xClamped = clamp ? Math.min(plotRight - 0.01, Math.max(plotLeft, x)) : x;
  const i = Math.round(((xClamped - plotLeft) / inner) * n - 0.5) + from;
  return Math.max(from, Math.min(until, to, i));
}

function dayGapExtent(minutes: MinuteBar[], until: number) {
  let lo = 0;
  let hi = 0;
  const end = Math.max(0, Math.min(until, minutes.length - 1));
  for (let i = 0; i <= end; i++) {
    const value = yi(minutes[i]?.gapCum ?? 0);
    if (value < lo) lo = value;
    if (value > hi) hi = value;
  }
  const span = Math.max(hi - lo, 0.4);
  const pad = span * 0.08;
  return { min: lo - (lo < 0 ? pad : 0), max: hi + (hi > 0 ? pad : 0) };
}

function withSpeedRoom(min: number, max: number, speeds: number[]) {
  let yMin = min;
  let yMax = max;
  const neg = speeds.some((speed) => speed < -0.05);
  const pos = speeds.some((speed) => speed > 0.05);
  const ratio = 0.18 / 0.82;
  if (neg && -yMin < ratio * Math.max(yMax, 0.4)) yMin = -ratio * Math.max(yMax, 0.4);
  if (pos && yMax < ratio * Math.max(-yMin, 0.4)) yMax = ratio * Math.max(-yMin, 0.4);
  return { min: yMin, max: Math.max(yMax, yMin + 0.4) };
}

function tickLabel(value: number) {
  if (Math.abs(value) < 0.05) return "0";
  const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2;
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}亿`;
}

function speedYi(minutes: MinuteBar[], i: number, win = 5) {
  const a = Math.max(0, i - win);
  const dt = Math.max(1, i - a);
  return yi(minutes[i].gapCum - minutes[a].gapCum) / dt;
}

function useWidth(min = 640) {
  const ro = useRef<ResizeObserver | null>(null);
  const [w, setW] = useState(min);
  const setNode = useCallback(
    (node: HTMLDivElement | null) => {
      if (ro.current) {
        ro.current.disconnect();
        ro.current = null;
      }
      if (!node) return;
      const apply = () => setW(Math.max(min, node.clientWidth));
      apply();
      ro.current = new ResizeObserver(apply);
      ro.current.observe(node);
    },
    [min],
  );
  return { setNode, w };
}

function GridX({
  width,
  height,
  padT,
  padB,
  from,
  to,
  padR,
  minutes,
}: {
  width: number;
  height: number;
  padT: number;
  padB: number;
  from: number;
  to: number;
  padR: number;
  minutes: MinuteBar[];
}) {
  const span = spanOf(from, to);
  const marks: number[] = [];
  if (span <= 24) {
    const step = span <= 10 ? 1 : span <= 16 ? 2 : 4;
    for (let i = from; i <= to; i += step) marks.push(i);
    if (marks[marks.length - 1] !== to) marks.push(to);
  } else {
    for (const hhmm of AXIS_HHMM) {
      const i = TRADING_MINUTES.indexOf(hhmm);
      if (i >= from && i <= to) marks.push(i);
    }
  }
  return (
    <>
      {marks.map((i) => {
        const x = xWin(i, width, from, to, padR);
        const label = minutes[i]?.label ?? "";
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={padT} y2={height - padB} stroke="var(--color-line)" strokeWidth={1} />
            <text
              x={x}
              y={height - 7}
              textAnchor="middle"
              fill="var(--color-muted)"
              fontSize={10}
              fontFamily="var(--font-mono)"
            >
              {label}
            </text>
          </g>
        );
      })}
    </>
  );
}

function VolumePriceBands({
  marks,
  width,
  from,
  to,
  padR,
  top,
  bot,
  labels,
}: {
  marks: VolumePriceSpan[];
  width: number;
  from: number;
  to: number;
  padR: number;
  top: number;
  bot: number;
  labels?: boolean;
}) {
  const visible = marks.filter((mark) => mark.toIdx >= from && mark.fromIdx <= to);
  return (
    <g>
      {visible.map((mark, n) => {
        const lo = Math.max(mark.fromIdx, from);
        const hi = Math.min(mark.toIdx, to);
        const x1 = xWin(lo, width, from, to, padR);
        const x2 = xWin(hi, width, from, to, padR);
        const w = Math.max(8, x2 - x1);
        const stall = mark.kind === "stall";
        const color = stall ? "var(--color-up)" : "var(--color-down)";
        const text = w >= 78 ? (stall ? "放量滞涨" : "缩量止跌") : stall ? "滞涨" : "止跌";
        const tagW = text.length * 11 + 10;
        const tagX = Math.min(x1 + 3, width - padR - tagW - 2);
        const tagY = top + 4 + (n % 2) * 16;
        if (!labels) {
          return (
            <g key={`${mark.kind}-${mark.fromIdx}`}>
              <rect x={x1 - 1} y={top} width={w + 2} height={bot - top} fill={color} opacity={0.12} />
              <line x1={x1} x2={x1} y1={top} y2={bot} stroke={color} strokeWidth={1.4} />
            </g>
          );
        }
        return (
          <g key={`${mark.kind}-${mark.fromIdx}-label`}>
            <rect x={tagX} y={tagY} width={tagW} height={15} rx={2} fill="var(--color-surface)" stroke={color} />
            <text x={tagX + 5} y={tagY + 11} fill={color} fontSize={10} fontWeight={600}>
              {text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function Cursor({ x, y1, y2 }: { x: number; y1: number; y2: number }) {
  return (
    <line
      x1={x}
      x2={x}
      y1={y1}
      y2={y2}
      stroke="var(--color-ink)"
      strokeOpacity={0.28}
      strokeDasharray="3 3"
    />
  );
}

function VolumeChart({
  tape,
  width,
  height = 236,
  until,
  from,
  to,
  padR,
  showSpeed,
  showMarks,
  brush,
  hover,
  onHover,
  onBrush,
  onPick,
  onReset,
}: {
  tape: Tape;
  width: number;
  height?: number;
  until: number;
  from: number;
  to: number;
  padR: number;
  showSpeed: boolean;
  showMarks: boolean;
  brush: { a: number; b: number } | null;
  hover: Hover;
  onHover: (h: Hover) => void;
  onBrush: (b: { a: number; b: number } | null) => void;
  onPick: (b: { a: number; b: number }) => void;
  onReset: () => void;
}) {
  const minutes = tape.minutes;
  const view = minutes.slice(from, to + 1);
  const speeds = view.map((_, k) => speedYi(minutes, from + k));
  const gap = dayGapExtent(minutes, until);
  const daySpeeds = Array.from({ length: Math.max(0, Math.min(until, minutes.length - 1)) + 1 }, (_, i) => speedYi(minutes, i));
  const extent = withSpeedRoom(gap.min, gap.max, daySpeeds);
  const yMin = extent.min;
  const yMax = extent.max;
  const bw = Math.min(18, barWidth(width, PAD.l, padR, spanOf(from, to)));
  const innerTop = 10;
  const innerBot = height - PAD.b;
  const zeroY = yMap(0, yMin, yMax, innerTop, innerBot);
  const ticks = niceTicks(yMin, yMax, 5).filter(
    (tick, index, all) => all.indexOf(tick) === index && tick >= yMin - 1e-6 && tick <= yMax + 1e-6,
  );
  const marks = (tape.gapMarks ?? []).filter((mk) => mk.idx >= from && mk.idx <= to);
  const activeMark = hover ? nearestMark(marks, hover.i) : null;
  const sMax = niceMax(Math.max(...speeds.map((s) => Math.abs(s)), 0.8) * 1.15);
  const drag = useRef<{ start: number; moved: boolean } | null>(null);

  function ySpeed(speed: number) {
    if (speed >= 0) return yMap(speed, 0, sMax, innerTop, Math.max(innerTop, zeroY));
    return yMap(speed, -sMax, 0, Math.min(innerBot, zeroY), innerBot);
  }

  function readIndex(e: PointerEvent<SVGSVGElement>, clamp = false) {
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = width / rect.width;
    const x = (e.clientX - rect.left) * scale;
    return {
      i: indexAt(x, width, from, to, padR, until, clamp),
      x,
      clientX: e.clientX,
      clientY: e.clientY,
      y: e.clientY - rect.top,
    };
  }

  const speedPath = speeds
    .map((s, k) => {
      const x = xWin(from + k, width, from, to, padR);
      const y = ySpeed(s);
      return `${k === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");

  const brushRect = brush
    ? {
        x1: xWin(Math.min(brush.a, brush.b), width, from, to, padR),
        x2: xWin(Math.max(brush.a, brush.b), width, from, to, padR),
      }
    : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      className="block cursor-crosshair touch-none select-none"
      onPointerLeave={() => {
        if (!drag.current) onHover(null);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const p = readIndex(e);
        if (p.i == null) return;
        drag.current = { start: p.i, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = readIndex(e, Boolean(drag.current));
        if (p.i == null) {
          if (!drag.current) onHover(null);
          return;
        }
        onHover({
          i: p.i,
          x: xWin(p.i, width, from, to, padR),
          y: p.y,
          clientX: p.clientX,
          clientY: p.clientY,
          source: "volume",
        });
        if (!drag.current) return;
        if (Math.abs(p.i - drag.current.start) >= 1) drag.current.moved = true;
        if (drag.current.moved) onBrush({ a: drag.current.start, b: p.i });
      }}
      onPointerUp={(e) => {
        const p = readIndex(e, true);
        const start = drag.current;
        drag.current = null;
        onBrush(null);
        if (!start?.moved || p.i == null) return;
        onPick({ a: start.start, b: p.i });
      }}
      onPointerCancel={() => {
        drag.current = null;
        onBrush(null);
      }}
      onDoubleClick={() => onReset()}
    >
      {ticks.map((t) => {
        const y = yMap(t, yMin, yMax, innerTop, innerBot);
        return (
          <g key={t}>
            <line x1={PAD.l} x2={width - padR} y1={y} y2={y} stroke="var(--color-line)" strokeWidth={1} />
            <text
              x={PAD.l - 8}
              y={y + 3}
              textAnchor="end"
              fill="var(--color-muted)"
              fontSize={10}
              fontFamily="var(--font-mono)"
            >
              {tickLabel(t)}
            </text>
          </g>
        );
      })}
      {showSpeed
        ? [-sMax, 0, sMax].map((t) => {
            const y = t === 0 ? zeroY : ySpeed(t);
            return (
              <text
                key={`s-${t}`}
                x={width - padR + 6}
                y={y + 3}
                fill="var(--color-ink-soft)"
                fontSize={10}
                fontFamily="var(--font-mono)"
              >
                {t > 0 ? `+${t.toFixed(1)}` : t.toFixed(1)}
              </text>
            );
          })
        : null}
      <GridX width={width} height={height} padT={innerTop} padB={PAD.b} from={from} to={to} padR={padR} minutes={minutes} />
      <line x1={PAD.l} x2={width - padR} y1={zeroY} y2={zeroY} stroke="var(--color-ink)" strokeOpacity={0.35} />
      {showMarks ? (
        <VolumePriceBands
          marks={tape.volumeMarks ?? []}
          width={width}
          from={from}
          to={to}
          padR={padR}
          top={innerTop}
          bot={innerBot}
        />
      ) : null}
      {view.map((m, k) => {
        const i = from + k;
        const x = xWin(i, width, from, to, padR);
        const y = yMap(yi(m.gapCum), yMin, yMax, innerTop, innerBot);
        const top = Math.min(y, zeroY);
        const h = Math.max(1.2, Math.abs(y - zeroY));
        const fill = yi(m.gapCum) >= 0 ? "var(--color-up)" : "var(--color-down)";
        const onMark = marks.some((mk) => Math.abs(mk.idx - i) <= 2);
        return <rect key={m.hhmm} x={x - bw / 2} y={top} width={bw} height={h} fill={fill} opacity={onMark ? 1 : 0.92} />;
      })}
      {showSpeed ? (
        <path d={speedPath} fill="none" stroke="var(--color-ink)" strokeWidth={1.6} strokeLinejoin="round" />
      ) : null}
      {marks.map((mk) => {
        const x = xWin(mk.idx, width, from, to, padR);
        const y = yMap(mk.gapYi, yMin, yMax, innerTop, innerBot);
        const active = activeMark === mk;
        const major = mk.kind === "major";
        const stroke = mk.to === "down" || mk.kind === "trough" ? "var(--color-down)" : "var(--color-up)";
        const arm = major ? 8 : 5.5;
        return (
          <g key={`${mk.kind}-${mk.idx}`}>
            <line
              x1={x}
              x2={x}
              y1={innerTop}
              y2={innerBot}
              stroke={stroke}
              strokeWidth={major ? 1.6 : 1}
              strokeOpacity={major ? 0.72 : active ? 0.35 : 0.16}
              strokeDasharray={major ? undefined : "3 3"}
            />
            <polygon
              points={`${x},${y - arm} ${x + arm},${y} ${x},${y + arm} ${x - arm},${y}`}
              fill={major ? stroke : "var(--color-surface)"}
              stroke={stroke}
              strokeWidth={major ? 1.4 : active ? 1.8 : 1.3}
            />
          </g>
        );
      })}
      {placeMarkLabels(marks, width, yMin, yMax, innerTop, innerBot, from, to, padR).map((lab) => (
        <PeakTag
          key={`lab-${lab.mk.kind}-${lab.mk.idx}`}
          x={lab.x}
          y={lab.y}
          maxX={width - padR}
          text={lab.text}
          strong={lab.mk.kind === "major"}
        />
      ))}
      {showMarks ? (
        <VolumePriceBands
          marks={tape.volumeMarks ?? []}
          width={width}
          from={from}
          to={to}
          padR={padR}
          top={innerTop}
          bot={innerBot}
          labels
        />
      ) : null}
      {brushRect ? (
        <rect
          x={brushRect.x1}
          y={innerTop}
          width={Math.max(2, brushRect.x2 - brushRect.x1)}
          height={innerBot - innerTop}
          fill="var(--color-ink)"
          opacity={0.08}
          stroke="var(--color-ink)"
          strokeOpacity={0.35}
        />
      ) : null}
      {hover?.source === "volume" ? <Cursor x={hover.x} y1={innerTop} y2={innerBot} /> : null}
    </svg>
  );
}

function nearestMark(marks: GapMark[], i: number, radius = 4): GapMark | null {
  let best: GapMark | null = null;
  let bestD = radius + 1;
  for (const mk of marks) {
    const d = Math.abs(mk.idx - i);
    if (d < bestD) {
      best = mk;
      bestD = d;
    }
  }
  return best;
}

function markAt(marks: GapMark[], i: number): GapMark | null {
  return marks.find((mk) => mk.idx === i) ?? null;
}

function placeMarkLabels(
  marks: GapMark[],
  width: number,
  yMin: number,
  yMax: number,
  innerTop: number,
  innerBot: number,
  from: number,
  to: number,
  padR: number,
) {
  const majors = marks.filter((mk) => mk.kind === "major");
  const rest = marks.filter((mk) => mk.kind !== "major");
  const placed: { mk: GapMark; x: number }[] = [];
  const out: { mk: GapMark; x: number; y: number; text: string }[] = [];

  function push(mk: GapMark, force: boolean) {
    const x = xWin(mk.idx, width, from, to, padR);
    if (!force && placed.some((p) => Math.abs(p.x - x) < 86)) return;
    const y = yMap(mk.gapYi, yMin, yMax, innerTop, innerBot);
    const text =
      mk.kind === "major"
        ? `${mk.time} ${mk.to === "up" ? "缩量转放量" : "放量转缩量"} ${formatYi(mk.turnYi, 0)}`
        : mk.kind === "peak"
          ? `${mk.time} 峰值 ${formatYi(mk.gapYi, 0)}`
          : mk.kind === "trough"
            ? `${mk.time} 谷值 ${formatYi(mk.gapYi, 0)}`
            : `${mk.time} ${mk.to === "down" ? "转缩量" : "转放量"}`;
    out.push({ mk, x, y, text });
    placed.push({ mk, x });
  }

  for (const mk of majors) push(mk, true);
  for (const mk of rest) push(mk, false);
  return out;
}

function PeakTag({
  x,
  y,
  maxX,
  text,
  strong = false,
}: {
  x: number;
  y: number;
  maxX: number;
  text: string;
  strong?: boolean;
}) {
  const w = Math.min(280, text.length * 11 + 16);
  const preferRight = x + w + 10 < maxX;
  const tx = preferRight ? x + 8 : x - w - 8;
  const ty = Math.max(6, y - 18);
  return (
    <g>
      <line
        x1={x}
        x2={preferRight ? tx : tx + w}
        y1={y}
        y2={ty + 8}
        stroke="var(--color-ink-soft)"
        strokeWidth={1}
      />
      <rect
        x={tx}
        y={ty}
        width={w}
        height={18}
        rx={2}
        fill={strong ? "var(--color-ink)" : "var(--color-surface)"}
        stroke={strong ? "var(--color-ink)" : "var(--color-line-strong)"}
      />
      <text
        x={tx + 6}
        y={ty + 12.5}
        fill={strong ? "var(--color-surface)" : "var(--color-ink)"}
        fontSize={strong ? 11 : 10}
        fontWeight={strong ? 650 : 400}
        fontFamily="var(--font-mono)"
      >
        {text}
      </text>
    </g>
  );
}

function IntervalTrack({
  tape,
  width,
  until,
  from,
  to,
  padR,
  hover,
  onHover,
  onPick,
}: {
  tape: Tape;
  width: number;
  until: number;
  from: number;
  to: number;
  padR: number;
  hover: Hover;
  onHover: (h: Hover) => void;
  onPick: (it: VolumeInterval) => void;
}) {
  const height = 78;
  const innerTop = 8;
  const innerBot = 52;
  const active = hover
    ? tape.intervals.find((it) => hover.i >= it.startIdx && hover.i <= it.endIdx)
    : undefined;
  const labels =
    spanOf(from, to) <= 24
      ? Array.from({ length: spanOf(from, to) }, (_, k) => from + k).filter((_, i, arr) => i === 0 || i === arr.length - 1 || i % 4 === 0)
      : AXIS_HHMM.map((hhmm) => TRADING_MINUTES.indexOf(hhmm)).filter((i) => i >= from && i <= to);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      className="block cursor-crosshair"
      onMouseLeave={() => onHover(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const scale = width / rect.width;
        const x = (e.clientX - rect.left) * scale;
        const clamped = indexAt(x, width, from, to, padR, until);
        if (clamped == null) {
          onHover(null);
          return;
        }
        onHover({
          i: clamped,
          x: xWin(clamped, width, from, to, padR),
          y: e.clientY - rect.top,
          clientX: e.clientX,
          clientY: e.clientY,
          source: "interval",
        });
      }}
    >
      <line
        x1={PAD.l}
        x2={width - padR}
        y1={(innerTop + innerBot) / 2}
        y2={(innerTop + innerBot) / 2}
        stroke="var(--color-line)"
      />
      {tape.intervals
        .filter((it) => it.endIdx >= from && it.startIdx <= to)
        .map((it) => (
          <IntervalBox
            key={`${it.start}-${it.end}`}
            it={it}
            width={width}
            from={from}
            to={to}
            padR={padR}
            top={innerTop}
            bot={innerBot}
            active={active === it}
            onPick={() => onPick(it)}
          />
        ))}
      {hover?.source === "interval" ? <Cursor x={hover.x} y1={innerTop} y2={innerBot} /> : null}
      {labels.map((i) => {
        const x = xWin(i, width, from, to, padR);
        return (
          <text
            key={i}
            x={x}
            y={height - 6}
            textAnchor="middle"
            fill="var(--color-muted)"
            fontSize={10}
            fontFamily="var(--font-mono)"
          >
            {tape.minutes[i]?.label}
          </text>
        );
      })}
    </svg>
  );
}

function IntervalBox({
  it,
  width,
  from,
  to,
  padR,
  top,
  bot,
  active,
  onPick,
}: {
  it: VolumeInterval;
  width: number;
  from: number;
  to: number;
  padR: number;
  top: number;
  bot: number;
  active: boolean;
  onPick: () => void;
}) {
  const lo = Math.max(it.startIdx, from);
  const hi = Math.min(it.endIdx, to);
  const x1 = xWin(lo, width, from, to, padR);
  const x2 = xWin(hi, width, from, to, padR);
  const x = Math.min(x1, x2) - 2;
  const w = Math.max(3, Math.abs(x2 - x1) + 4);
  const fill = it.kind === "up" ? "var(--color-up-soft)" : "var(--color-down-soft)";
  const stroke = it.kind === "up" ? "var(--color-up)" : "var(--color-down)";
  const cid = `clip-${it.startIdx}-${it.endIdx}`;
  const showFull = w >= 118 && it.minutes >= 8;
  const showAmt = w >= 36 && Math.abs(it.sumYi) >= 8;
  const label = showFull
    ? `${it.start}-${it.end} ${it.kind === "up" ? "放量" : "缩量"} ${it.sumYi > 0 ? "+" : ""}${it.sumYi.toFixed(0)}亿`
    : `${it.sumYi > 0 ? "+" : ""}${Math.abs(it.sumYi) >= 10 ? it.sumYi.toFixed(0) : it.sumYi.toFixed(1)}亿`;

  return (
    <g>
      <defs>
        <clipPath id={cid}>
          <rect x={x + 4} y={top} width={Math.max(0, w - 6)} height={bot - top} />
        </clipPath>
      </defs>
      <rect
        x={x}
        y={top}
        width={w}
        height={bot - top}
        rx={3}
        fill={fill}
        opacity={active ? 1 : 0.92}
        stroke={active ? stroke : "none"}
        strokeWidth={active ? 1.2 : 0}
        className="cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          onPick();
        }}
      />
      <rect x={x} y={top} width="2.5" height={bot - top} fill={stroke} />
      {showAmt ? (
        <text
          x={x + w / 2}
          y={(top + bot) / 2 + 3}
          textAnchor="middle"
          fill={stroke}
          fontSize={showFull ? 10 : 9}
          fontFamily="var(--font-mono)"
          clipPath={`url(#${cid})`}
        >
          {label}
        </text>
      ) : null}
    </g>
  );
}

function YellowWhiteChart({
  tape,
  width,
  until,
  from,
  to,
  padR,
  showMarks,
  hover,
  onHover,
}: {
  tape: Tape;
  width: number;
  until: number;
  from: number;
  to: number;
  padR: number;
  showMarks: boolean;
  hover: Hover;
  onHover: (h: Hover) => void;
}) {
  const height = 268;
  const minutes = tape.minutes.slice(from, to + 1);
  const lows = minutes.map((m) => Math.min(m.white, m.yellow));
  const highs = minutes.map((m) => Math.max(m.white, m.yellow));
  const minV = Math.min(...lows);
  const maxV = Math.max(...highs);
  const pad = (maxV - minV) * 0.12 || 8;
  const domainMin = minV - pad;
  const domainMax = maxV + pad;
  const ticks = niceTicks(domainMin, domainMax, 5);
  const innerTop = 10;
  const innerBot = height - PAD.b;

  const whitePath = pathOf(minutes, (m) => m.white, width, domainMin, domainMax, innerTop, innerBot, padR);
  const yellowPath = pathOf(minutes, (m) => m.yellow, width, domainMin, domainMax, innerTop, innerBot, padR);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      className="block"
      onMouseLeave={() => onHover(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const scale = width / rect.width;
        const x = (e.clientX - rect.left) * scale;
        const clamped = indexAt(x, width, from, to, padR, until);
        if (clamped == null) {
          onHover(null);
          return;
        }
        onHover({
          i: clamped,
          x: xWin(clamped, width, from, to, padR),
          y: e.clientY - rect.top,
          clientX: e.clientX,
          clientY: e.clientY,
          source: "yw",
        });
      }}
    >
      {ticks.map((t) => {
        const y = yMap(t, domainMin, domainMax, innerTop, innerBot);
        return (
          <g key={t}>
            <line x1={PAD.l} x2={width - padR} y1={y} y2={y} stroke="var(--color-line)" />
            <text
              x={PAD.l - 8}
              y={y + 3}
              textAnchor="end"
              fill="var(--color-muted)"
              fontSize={10}
              fontFamily="var(--font-mono)"
            >
              {t.toFixed(0)}
            </text>
          </g>
        );
      })}
      <GridX
        width={width}
        height={height}
        padT={innerTop}
        padB={PAD.b}
        from={from}
        to={to}
        padR={padR}
        minutes={tape.minutes}
      />
      {showMarks ? (
        <VolumePriceBands
          marks={tape.volumeMarks ?? []}
          width={width}
          from={from}
          to={to}
          padR={padR}
          top={innerTop}
          bot={innerBot}
        />
      ) : null}
      <path d={yellowPath} fill="none" stroke="var(--color-yellow-line)" strokeWidth={1.8} />
      <path d={whitePath} fill="none" stroke="var(--color-white-line)" strokeWidth={1.8} />
      {showMarks ? (
        <VolumePriceBands
          marks={tape.volumeMarks ?? []}
          width={width}
          from={from}
          to={to}
          padR={padR}
          top={innerTop}
          bot={innerBot}
          labels
        />
      ) : null}
      {hover?.source === "yw" ? <Cursor x={hover.x} y1={innerTop} y2={innerBot} /> : null}
    </svg>
  );
}

function pathOf(
  minutes: MinuteBar[],
  pick: (m: MinuteBar) => number,
  width: number,
  min: number,
  max: number,
  top: number,
  bot: number,
  padR: number,
) {
  const n = Math.max(1, minutes.length);
  return minutes
    .map((m, i) => {
      const x = xAt(i, width, PAD.l, padR, n);
      const y = yMap(pick(m), min, max, top, bot);
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}

function intervalOf(tape: Tape, i: number): VolumeInterval | undefined {
  return tape.intervals.find((it) => i >= it.startIdx && i <= it.endIdx);
}

function Tooltip({ tape, hover, until }: { tape: Tape; hover: Hover; until: number }) {
  if (!hover || hover.source === "interval") return null;
  if (hover.source === "volume" && markAt(tape.gapMarks ?? [], hover.i)) return null;
  const m = tape.minutes[hover.i];
  if (!m) return null;
  const it = intervalOf(tape, hover.i);
  const left = hover.i > until * 0.62;
  const speed = it ? it.speedYi || it.sumYi / Math.max(1, it.minutes) : yi(m.gapDelta);
  const vp = (tape.volumeMarks ?? []).find((span) => hover.i >= span.fromIdx && hover.i <= span.toIdx);
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-52 rounded-sm bg-surface/95 p-2.5 text-2xs shadow-[var(--shadow-border)]"
      style={{
        left: left ? hover.x - 228 : hover.x + 12,
        top: 56,
      }}
    >
      <div className="mb-1 font-mono text-xs text-ink">{m.label}</div>
      {vp ? (
        <div className={vp.kind === "stall" ? "mb-1 text-up" : "mb-1 text-down"}>
          {vp.kind === "stall" ? "放量滞涨" : "缩量止跌"} {vp.fromTime}–{vp.toTime}
        </div>
      ) : null}
      <div className="flex justify-between gap-3">
        <span className="text-muted">累计缺口</span>
        <span className={yi(m.gapCum) >= 0 ? "text-up" : "text-down"}>{formatYi(yi(m.gapCum), 1)}</span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-muted">本分钟差</span>
        <span className={yi(m.gapDelta) >= 0 ? "text-up" : "text-down"}>{formatYi(yi(m.gapDelta), 2)}</span>
      </div>
      {it ? (
        <>
          <div className="my-1.5 h-px bg-line" />
          <div className="mb-0.5 font-mono text-ink">
            {it.start}–{it.end} {it.kind === "up" ? "放量" : "缩量"}
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">区间变化</span>
            <span className={it.sumYi >= 0 ? "text-up" : "text-down"}>{formatYi(it.sumYi, 1)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">变化速度</span>
            <span className={speed >= 0 ? "text-up" : "text-down"}>{formatSpeed(speed)}</span>
          </div>
        </>
      ) : (
        <div className="flex justify-between gap-3">
          <span className="text-muted">变化速度</span>
          <span className={speed >= 0 ? "text-up" : "text-down"}>{formatSpeed(speed)}</span>
        </div>
      )}
      <div className="mt-1 flex justify-between gap-3">
        <span className="text-white-line">白线</span>
        <span className="font-mono">{formatNumber(m.white)}</span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-yellow-line">黄线</span>
        <span className="font-mono">{formatNumber(m.yellow)}</span>
      </div>
    </div>
  );
}

function IntervalTooltip({ tape, hover }: { tape: Tape; hover: Hover }) {
  if (!hover || hover.source !== "interval") return null;
  const it = intervalOf(tape, hover.i);
  if (!it) return null;
  const speed = it.speedYi || it.sumYi / Math.max(1, it.minutes);
  const kind = it.kind === "up" ? "放量" : "缩量";
  return (
    <div
      className="pointer-events-none fixed z-50 whitespace-nowrap rounded-sm border border-line-strong bg-surface px-2.5 py-1.5 font-mono text-2xs text-ink shadow-[var(--shadow-border)]"
      style={{
        left: Math.min(hover.clientX + 14, window.innerWidth - 280),
        top: Math.max(8, hover.clientY - 42),
      }}
    >
      <span>
        {it.start}–{it.end} {kind}
        <span className={it.sumYi >= 0 ? "text-up" : "text-down"}> {formatYi(it.sumYi, 0)}</span>
        {" 速度"}
        <span className={speed >= 0 ? "text-up" : "text-down"}> {formatSpeed(speed)}</span>
      </span>
    </div>
  );
}

function GapMarkTooltip({ tape, hover }: { tape: Tape; hover: Hover }) {
  if (!hover || hover.source !== "volume") return null;
  const mk = markAt(tape.gapMarks ?? [], hover.i);
  if (!mk) return null;
  const turn = mk.to === "down" ? "放量转缩量" : mk.to === "up" ? "缩量转放量" : mk.title;
  return (
    <div
      className="pointer-events-none fixed z-50 min-w-52 rounded-sm border border-line-strong bg-surface px-2.5 py-2 text-2xs text-ink shadow-[var(--shadow-border)]"
      style={{
        left: Math.min(hover.clientX + 14, window.innerWidth - 260),
        top: Math.max(8, hover.clientY - 88),
      }}
    >
      <div className="mb-1 font-mono text-xs">
        {mk.time} {mk.title}
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted">累计缺口</span>
        <span className={mk.gapYi >= 0 ? "text-up" : "text-down"}>{formatYi(mk.gapYi, 1)}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted">转向前速度</span>
        <span className={mk.beforeSpeedYi >= 0 ? "text-up" : "text-down"}>{formatSpeed(mk.beforeSpeedYi)}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted">转向后速度</span>
        <span className={mk.afterSpeedYi >= 0 ? "text-up" : "text-down"}>{formatSpeed(mk.afterSpeedYi)}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-muted">随后变化</span>
        <span className={mk.turnYi >= 0 ? "text-up" : "text-down"}>{formatYi(mk.turnYi, 1)}</span>
      </div>
      {mk.to ? (
        <div className="mt-1 text-ink-soft">
          {turn}
          {mk.confirmed ? ` · ${mk.confirmTime ?? ""}已确认` : " · 待确认"}
        </div>
      ) : null}
    </div>
  );
}

function ChartCaption({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mt-3 mb-1 flex flex-wrap items-baseline justify-between gap-2 pl-1">
      <p className="text-2xs text-muted">{children}</p>
      {right}
    </div>
  );
}

function RangeCard({
  tape,
  range,
  until,
  onZoom,
  onClear,
}: {
  tape: Tape;
  range: RangePick;
  until: number;
  onZoom: () => void;
  onClear: () => void;
}) {
  const lo = Math.max(0, Math.min(range.a, range.b));
  const hi = Math.min(tape.minutes.length - 1, Math.max(range.a, range.b));
  const slice = tape.minutes.slice(lo, hi + 1);
  const amount = slice.reduce((sum, minute) => sum + minute.amountDelta, 0);
  const yest = slice.reduce((sum, minute) => sum + minute.yestAmountDelta, 0);
  const gap = (tape.minutes[hi]?.gapCum ?? 0) - (lo > 0 ? tape.minutes[lo - 1].gapCum : 0);
  const open = slice.find((minute) => minute.white > 0)?.white ?? 0;
  const close = [...slice].reverse().find((minute) => minute.white > 0)?.white ?? 0;
  const pct = open > 0 ? ((close - open) / open) * 100 : 0;
  const live = hi >= until;
  const vs = yest > 0 ? ((amount - yest) / yest) * 100 : null;
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-md bg-paper/80 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-mono text-ink">
          {tape.minutes[lo]?.label}–{tape.minutes[hi]?.label}
          {live ? " · 含最新" : ""}
        </span>
        <span>
          成交 <b className="font-mono">{formatYi(yi(amount), 1)}</b>
        </span>
        <span className={amount >= yest ? "text-up" : "text-down"}>
          较昨日 {vs == null ? "—" : `${vs >= 0 ? "+" : ""}${vs.toFixed(1)}%`}
        </span>
        <span className={gap >= 0 ? "text-up" : "text-down"}>区间缺口 {formatYi(yi(gap), 1)}</span>
        <span className={pct >= 0 ? "text-up" : "text-down"}>
          价格 {pct >= 0 ? "+" : ""}
          {pct.toFixed(2)}%
        </span>
      </div>
      <span className="flex items-center gap-2">
        <button type="button" className="rounded-sm bg-ink px-2 py-1 text-2xs text-paper" onClick={onZoom}>
          {live ? "放大并跟随" : "放大"}
        </button>
        <button type="button" className="text-2xs text-muted hover:text-ink" onClick={onClear}>
          取消
        </button>
      </span>
    </div>
  );
}

export function TapeCharts({ tape }: { tape: Tape }) {
  const { setNode, w } = useWidth(720);
  const until = useMemo(() => lastTradedIndex(tape.minutes), [tape.minutes]);
  const chartKey = chartKeyOf(tape);
  const [hover, setHover] = useState<Hover>(null);
  const [zoom, setZoom] = useState<Zoom>(() => zoomByChart.get(chartKey) ?? null);
  const [brush, setBrush] = useState<RangePick | null>(null);
  const [pick, setPick] = useState<RangePick | null>(() => pickByChart.get(chartKey) ?? null);
  const [showSpeed, setShowSpeed] = useState(true);
  const [showMarks, setShowMarks] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [frameH, setFrameH] = useState(720);

  useEffect(() => {
    if (!expanded) return;
    const fit = () => setFrameH(window.innerHeight);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  useEffect(() => {
    setZoom(zoomByChart.get(chartKey) ?? null);
    setPick(pickByChart.get(chartKey) ?? null);
    setBrush(null);
  }, [chartKey]);

  const from = zoom ? Math.max(0, Math.min(zoom.from, until)) : 0;
  const to = zoom ? (zoom.follow ? until : Math.min(zoom.to, until)) : until;
  const padR = showSpeed ? 54 : PAD.r;
  const zoomed = zoom !== null;
  const shown = brush ?? pick;

  function rememberZoom(next: Zoom) {
    zoomByChart.set(chartKey, next);
    setZoom(next);
  }

  function rememberPick(next: RangePick | null) {
    pickByChart.set(chartKey, next);
    setPick(next);
  }

  function applyZoom(a: number, b: number, follow: boolean) {
    const lo = Math.max(0, Math.min(a, b));
    const hi = Math.min(until, Math.max(a, b));
    if (hi < lo) return;
    rememberZoom({ from: lo, to: hi, follow: follow || hi >= until });
    rememberPick(null);
    setBrush(null);
  }

  return (
    <div ref={setNode} className={expanded ? "fixed inset-0 z-50 overflow-auto bg-paper px-4 py-3" : "relative"}>
      <ChartCaption
        right={
          <span className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-2xs text-ink-soft">
              <input
                type="checkbox"
                className="size-3.5 accent-[var(--color-ink)]"
                checked={showMarks}
                onChange={(e) => setShowMarks(e.target.checked)}
              />
              量价提示
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-2xs text-ink-soft">
              <input
                type="checkbox"
                className="size-3.5 accent-[var(--color-ink)]"
                checked={showSpeed}
                onChange={(e) => setShowSpeed(e.target.checked)}
              />
              叠加速度线
            </label>
            {zoomed ? (
              <button type="button" className="text-2xs text-ink underline-offset-2 hover:underline" onClick={() => rememberZoom(null)}>
                还原全天{zoom?.follow ? " · 跟随最新" : ""}
              </button>
            ) : (
              <span className="text-2xs text-muted">拖选后查看区间，再点放大</span>
            )}
            <button type="button" className="text-2xs text-ink underline-offset-2 hover:underline" onClick={() => setExpanded((on) => !on)}>
              {expanded ? "退出全屏" : "全屏"}
            </button>
          </span>
        }
      >
        {tape.caption}（亿元）：红=累计放量，绿=累计缩量
        {showSpeed ? "。墨线为近5分钟缺口变化速度（亿/分，右侧刻度，与柱零轴对齐）" : ""}
        {zoomed ? `。${tape.minutes[from]?.label ?? ""}–${tape.minutes[to]?.label ?? ""}` : ""}
      </ChartCaption>
      <VolumeChart
        tape={tape}
        width={w}
        height={expanded ? Math.max(420, frameH - 148) : 236}
        until={until}
        from={from}
        to={to}
        padR={padR}
        showSpeed={showSpeed}
        showMarks={showMarks}
        brush={shown}
        hover={hover}
        onHover={setHover}
        onBrush={setBrush}
        onPick={rememberPick}
        onReset={() => rememberZoom(null)}
      />
      {shown ? (
        <RangeCard
          tape={tape}
          range={shown}
          until={until}
          onZoom={() => {
            const lo = Math.min(shown.a, shown.b);
            const hi = Math.max(shown.a, shown.b);
            applyZoom(lo, hi, hi >= until);
          }}
          onClear={() => {
            rememberPick(null);
            setBrush(null);
          }}
        />
      ) : null}
      <GapMarkTooltip tape={tape} hover={hover} />
      {expanded ? null : (
        <>
      <ChartCaption>区间累计变化（点一段可查看；放大后若选区含最新一根，新数据会继续画进来）</ChartCaption>
      <div className="relative">
        <IntervalTrack
          tape={tape}
          width={w}
          until={until}
          from={from}
          to={to}
          padR={padR}
          hover={hover}
          onHover={setHover}
          onPick={(it) => rememberPick({ a: it.startIdx, b: Math.max(it.endIdx, it.startIdx) })}
        />
        <IntervalTooltip tape={tape} hover={hover} />
      </div>
      <ChartCaption
        right={
          <span className="font-mono text-2xs text-ink-soft">
            白 {formatNumber(tape.white)} | 黄 {formatNumber(tape.yellow)} | 黄白差{" "}
            {tape.spread >= 0 ? "+" : ""}
            {tape.spread.toFixed(2)}
          </span>
        }
      >
        {tape.indexLabel}黄白线（蓝：白线 = 现价；橙：黄线 = 均价）
      </ChartCaption>
      <YellowWhiteChart
        tape={tape}
        width={w}
        until={until}
        from={from}
        to={to}
        padR={padR}
        showMarks={showMarks}
        hover={hover}
        onHover={setHover}
      />
        </>
      )}
      <Tooltip tape={tape} hover={hover} until={until} />
    </div>
  );
}
