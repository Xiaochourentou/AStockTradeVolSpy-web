import { useEffect, useRef } from "react";
import { dispatchAlert } from "@/lib/push/dispatch";
import { isTradingHours } from "@/lib/market/shanghai";
import { useSettings } from "@/lib/store";
import type { Tape, TapeEvent } from "@/lib/market/types";

function isImportant(event: TapeEvent) {
  return event.importance === "important" || event.kind === "major" || event.kind === "stall" || event.kind === "stabilize";
}

function allowed(event: TapeEvent, rules: ReturnType<typeof useSettings.getState>["rules"]) {
  if (event.kind === "major") return rules.major !== false;
  if (event.kind === "inflection") return rules.inflection;
  if (event.kind === "gap") {
    if (!rules.gapThreshold) return false;
    const n = Number(event.detail.replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? Math.abs(n) >= rules.gapYi : true;
  }
  if (event.kind === "cross") return rules.ywCross;
  if (event.kind === "spread") return rules.ywSpread;
  if (event.kind === "stall") return rules.stall !== false;
  if (event.kind === "stabilize") return rules.stabilize !== false;
  if (event.kind === "summary") return rules.closeSummary;
  return false;
}

function closeSummaryNow(tape: Tape): boolean {
  return tape.marketStatus === "afternoon" && tape.asOfLabel >= "14:57";
}

const recentAlert = new Map<string, number>();
const DEDUPE_MS = 3 * 60 * 1000;

function claimAlert(key: string): boolean {
  const now = Date.now();
  for (const [id, at] of recentAlert) {
    if (now - at > DEDUPE_MS) recentAlert.delete(id);
  }
  if (recentAlert.has(key)) return false;
  recentAlert.set(key, now);
  return true;
}

export function useTapeAlerts(tapes: Tape[]) {
  const primed = useRef<Set<string>>(new Set());

  useEffect(() => {
    const { rules, push, wasFired, markFired } = useSettings.getState();
    for (const tape of tapes) {
      if (!tape || tape.replay) continue;
      const key = tape.subject === "stock" && tape.symbol ? `stock:${tape.symbol}` : tape.market;
      const live = isTradingHours(tape.marketStatus);
      const watch =
        tape.subject === "stock"
          ? rules.stockAlerts !== false && rules.alertStocks?.[tape.symbol ?? ""] !== false
          : rules.alertMarkets?.[tape.market] !== false;

      if (!primed.current.has(key)) {
        primed.current.add(key);
        for (const event of tape.events) markFired(`${key}:${event.id}`);
        continue;
      }

      if (!live || !watch) {
        for (const event of tape.events) markFired(`${key}:${event.id}`);
        continue;
      }

      for (const event of tape.events) {
        if (event.kind === "summary" && !closeSummaryNow(tape)) continue;
        if (!allowed(event, rules)) continue;
        const id = `${key}:${event.id}`;
        if (wasFired(id)) continue;
        if (rules.importantOnly !== false && !isImportant(event)) {
          markFired(id);
          continue;
        }
        markFired(id);
        const rank = isImportant(event) ? "重要" : "一般";
        const clean = event.title.replace(/^重要(?:提示|变化) · /, "");
        const dedupeKey = `${tape.indexLabel}|${event.kind}|${clean}`;
        if (!claimAlert(dedupeKey)) continue;
        const title = `【${rank}】${tape.indexLabel} · ${clean}`;
        const content = `${tape.marketLabel} · ${tape.indexLabel}\n${tape.tradeDateLabel} ${event.time}\n${event.detail}\n白 ${tape.white.toFixed(2)}  黄 ${tape.yellow.toFixed(2)}  缺口 ${tape.gapYi.toFixed(0)}亿`;
        void dispatchAlert({
          title,
          content,
          push,
          includeBrowser: true,
          kind: event.kind,
          importance: rank === "重要" ? "important" : "normal",
          indexLabel: tape.indexLabel,
          marketLabel: tape.marketLabel,
        }).catch(() => undefined);
      }
    }
  }, [tapes]);
}