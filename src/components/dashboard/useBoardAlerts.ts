import { useEffect, useRef } from "react";
import { create } from "zustand";
import { mergeBoardSeries, readBoardSeries, snapshotFromSeries, writeBoardSeries, allHits, emptyBoardSeries, type BoardSnapshot } from "@/lib/market/board";
import { getIndexBoard } from "@/lib/market/functions";
import { dispatchAlert } from "@/lib/push/dispatch";
import { useSettings } from "@/lib/store";

type Feed = {
  snapshot: BoardSnapshot | null;
  error: string | null;
  loading: boolean;
  setSnapshot: (snapshot: BoardSnapshot) => void;
  setError: (error: string) => void;
  setLoading: (loading: boolean) => void;
};

export const useBoardFeed = create<Feed>((set) => ({
  snapshot: null,
  error: null,
  loading: false,
  setSnapshot: (snapshot) => set({ snapshot, error: null, loading: false }),
  setError: (error) => set({ error, loading: false }),
  setLoading: (loading) => set({ loading }),
}));

export function useBoardAlerts() {
  const primed = useRef(false);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (!useBoardFeed.getState().snapshot) useBoardFeed.getState().setLoading(true);
      try {
        const local = await readBoardSeries();
        let remote = emptyBoardSeries();
        try {
          remote = await getIndexBoard();
        } catch (err) {
          if (!local.day || !Object.keys(local.day).length) throw err;
        }
        const merged = mergeBoardSeries(local, remote);
        await writeBoardSeries(merged);
        const snapshot = snapshotFromSeries(merged);
        if (stop) return;
        useBoardFeed.getState().setSnapshot(snapshot);
        const { boardRules, push, wasFired, markFired } = useSettings.getState();
        const hits = allHits(snapshot);
        if (!primed.current) {
          primed.current = true;
          for (const hit of hits) markFired(`board:${hit.id}`);
          return;
        }
        for (const hit of hits) {
          if (!hit.fresh) continue;
          const rule = boardRules[hit.signal];
          const id = `board:${hit.id}`;
          if (!rule?.enabled) {
            markFired(id);
            continue;
          }
          if (wasFired(id)) continue;
          markFired(id);
          void dispatchAlert({
            title: `【重要】${hit.title}`,
            content: hit.detail,
            push,
            includeBrowser: rule.channels.browser !== false,
            channels: rule.channels,
            kind: hit.signal,
            importance: "important",
            indexLabel: hit.name,
            marketLabel: hit.period === "min" ? "分时" : hit.period,
          }).catch(() => undefined);
        }
      } catch (err) {
        if (!stop) useBoardFeed.getState().setError(err instanceof Error ? err.message : "指数看板获取失败");
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 60_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);
}
