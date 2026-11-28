import { TRADING_MINUTES } from "./shanghai";

export const PAD = { l: 58, r: 16, t: 8, b: 22 };

export const AXIS_HHMM = ["0930", "1000", "1030", "1100", "1130", "1300", "1330", "1400", "1430", "1500"];

export function indexOfHhmm(hhmm: string): number {
  return TRADING_MINUTES.indexOf(hhmm);
}

export function xAt(i: number, width: number, padL: number, padR: number, n = TRADING_MINUTES.length) {
  const inner = Math.max(1, width - padL - padR);
  return padL + ((i + 0.5) / n) * inner;
}

export function barWidth(width: number, padL: number, padR: number, n = TRADING_MINUTES.length) {
  const inner = Math.max(1, width - padL - padR);
  return (inner / n) * 0.92;
}

export function niceMax(value: number): number {
  const v = Math.abs(value);
  if (v === 0) return 100;
  const mag = 10 ** Math.floor(Math.log10(v));
  const r = v / mag;
  const nice = r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 4 ? 4 : r <= 5 ? 5 : r <= 8 ? 8 : 10;
  return nice * mag;
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min || 1;
  const step = niceMax(span / (count - 1));
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= max + step * 0.01; t += step) ticks.push(t);
  return ticks;
}

export function yMap(value: number, min: number, max: number, top: number, bottom: number) {
  const span = max - min || 1;
  return bottom - ((value - min) / span) * (bottom - top);
}
