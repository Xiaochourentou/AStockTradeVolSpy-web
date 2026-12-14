import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { MarketScope } from "@/lib/market/scopes";
import { fillBoardRules, type BoardRules, type BoardSignalId, type PushChannelId } from "@/lib/market/board";

export type PushSettings = {
  browser: boolean;
  wechatBot: { enabled: boolean; spt: string };
  qqBot: { enabled: boolean; appId: string; appSecret: string; openid: string };
  pushplus: { enabled: boolean; token: string };
  serverchan: { enabled: boolean; sendkey: string };
  qmsg: { enabled: boolean; key: string };
  webhook: { enabled: boolean; url: string };
};

export type AlertRules = {
  inflection: boolean;
  gapThreshold: boolean;
  gapYi: number;
  ywCross: boolean;
  ywSpread: boolean;
  spreadPts: number;
  closeSummary: boolean;
  stall: boolean;
  stabilize: boolean;
  major: boolean;
  importantOnly: boolean;
  /** 用户改过预警规则后才锁住 importantOnly，避免旧的默认关闭盖掉新默认。 */
  importantOnlySet?: boolean;
  alertMarkets: Record<MarketScope, boolean>;
  stockAlerts: boolean;
  alertStocks: Record<string, boolean>;
};

export type InboxItem = {
  id: string;
  at: number;
  title: string;
  body: string;
  kind?: string;
  importance?: "important" | "normal";
  indexLabel?: string;
  marketLabel?: string;
  read: boolean;
};

export type WatchItem = {
  symbol: string;
  name: string;
  thscode: string;
};

export type DataSourceSettings = {
  fuyaoKey: string;
};

type FiredMap = Record<string, number>;

type SettingsState = {
  push: PushSettings;
  rules: AlertRules;
  dataSource: DataSourceSettings;
  watchlist: WatchItem[];
  boardRules: BoardRules;
  fired: FiredMap;
  inbox: InboxItem[];
  setPush: (patch: Partial<PushSettings>) => void;
  setWechatBot: (patch: Partial<PushSettings["wechatBot"]>) => void;
  setQqBot: (patch: Partial<PushSettings["qqBot"]>) => void;
  setPushplus: (patch: Partial<PushSettings["pushplus"]>) => void;
  setServerchan: (patch: Partial<PushSettings["serverchan"]>) => void;
  setQmsg: (patch: Partial<PushSettings["qmsg"]>) => void;
  setWebhook: (patch: Partial<PushSettings["webhook"]>) => void;
  setRules: (patch: Partial<AlertRules>) => void;
  setAlertStock: (symbol: string, on: boolean) => void;
  setFuyaoKey: (key: string) => void;
  setBoardSignal: (id: BoardSignalId, patch: { enabled?: boolean; channel?: PushChannelId; on?: boolean }) => void;
  addWatch: (item: WatchItem) => void;
  removeWatch: (symbol: string) => void;
  markFired: (id: string) => void;
  wasFired: (id: string) => boolean;
  pushInbox: (item: {
    title: string;
    body: string;
    kind?: string;
    id?: string;
    importance?: "important" | "normal";
    indexLabel?: string;
    marketLabel?: string;
  }) => void;
  markInboxRead: () => void;
  clearInbox: () => void;
};

const defaultPush: PushSettings = {
  browser: true,
  wechatBot: { enabled: false, spt: "" },
  qqBot: { enabled: false, appId: "", appSecret: "", openid: "" },
  pushplus: { enabled: false, token: "" },
  serverchan: { enabled: false, sendkey: "" },
  qmsg: { enabled: false, key: "" },
  webhook: { enabled: false, url: "" },
};

const defaultRules: AlertRules = {
  inflection: true,
  gapThreshold: true,
  gapYi: 200,
  ywCross: true,
  ywSpread: true,
  spreadPts: 15,
  closeSummary: true,
  stall: true,
  stabilize: true,
  major: true,
  importantOnly: true,
  alertMarkets: { overview: true, hs: true, cyb: true, star: true, bse: true },
  stockAlerts: true,
  alertStocks: {},
};

const INBOX_CAP = 80;
let inboxSeq = 0;

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      push: defaultPush,
      rules: defaultRules,
      dataSource: { fuyaoKey: "" },
      watchlist: [],
      boardRules: fillBoardRules(null),
      fired: {},
      inbox: [],
      setPush: (patch) => set({ push: { ...get().push, ...patch } }),
      setWechatBot: (patch) =>
        set({ push: { ...get().push, wechatBot: { ...get().push.wechatBot, ...patch } } }),
      setQqBot: (patch) => set({ push: { ...get().push, qqBot: { ...get().push.qqBot, ...patch } } }),
      setPushplus: (patch) =>
        set({ push: { ...get().push, pushplus: { ...get().push.pushplus, ...patch } } }),
      setServerchan: (patch) =>
        set({ push: { ...get().push, serverchan: { ...get().push.serverchan, ...patch } } }),
      setQmsg: (patch) => set({ push: { ...get().push, qmsg: { ...get().push.qmsg, ...patch } } }),
      setWebhook: (patch) =>
        set({ push: { ...get().push, webhook: { ...get().push.webhook, ...patch } } }),
      setRules: (patch) => set({ rules: { ...get().rules, ...patch, importantOnlySet: true } }),
      setAlertStock: (symbol, on) =>
        set({
          rules: {
            ...get().rules,
            alertStocks: { ...get().rules.alertStocks, [symbol.toLowerCase()]: on },
          },
        }),
      setFuyaoKey: (key) => set({ dataSource: { fuyaoKey: key.trim() } }),
      setBoardSignal: (id, patch) => {
        const current = get().boardRules[id];
        const channels = { ...current.channels };
        if (patch.channel) channels[patch.channel] = patch.on !== false;
        set({
          boardRules: {
            ...get().boardRules,
            [id]: { enabled: patch.enabled ?? current.enabled, channels },
          },
        });
      },
      addWatch: (item) => {
        const symbol = item.symbol.trim().toLowerCase();
        if (!symbol || get().watchlist.some((row) => row.symbol === symbol)) return;
        set({ watchlist: [...get().watchlist, { ...item, symbol }].slice(0, 12) });
      },
      removeWatch: (symbol) => set({ watchlist: get().watchlist.filter((row) => row.symbol !== symbol) }),
      markFired: (id) => set({ fired: { ...get().fired, [id]: Date.now() } }),
      wasFired: (id) => Boolean(get().fired[id]),
      pushInbox: (item) => {
        inboxSeq += 1;
        const next: InboxItem = {
          id: item.id || `${Date.now()}-${inboxSeq}`,
          at: Date.now(),
          title: item.title,
          body: item.body,
          kind: item.kind,
          importance: item.importance,
          indexLabel: item.indexLabel,
          marketLabel: item.marketLabel,
          read: false,
        };
        const inbox = [next, ...get().inbox.filter((x) => x.id !== next.id)].slice(0, INBOX_CAP);
        set({ inbox });
      },
      markInboxRead: () =>
        set({
          inbox: get().inbox.map((x) => (x.read ? x : { ...x, read: true })),
        }),
      clearInbox: () => set({ inbox: [] }),
    }),
    {
      name: "tape-settings-v1",
      partialize: (s) => ({
        push: s.push,
        rules: s.rules,
        dataSource: s.dataSource,
        watchlist: s.watchlist,
        boardRules: s.boardRules,
        fired: s.fired,
        inbox: s.inbox,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return {
          ...current,
          ...p,
          push: { ...current.push, ...p.push },
          rules: (() => {
            const saved = { ...current.rules, ...p.rules };
            if (!p.rules?.importantOnlySet) saved.importantOnly = true;
            if (saved.stockAlerts == null) saved.stockAlerts = true;
            saved.alertStocks = { ...current.rules.alertStocks, ...p.rules?.alertStocks };
            return saved;
          })(),
          fired: { ...current.fired, ...p.fired },
          dataSource: { fuyaoKey: "", ...p.dataSource },
          watchlist: Array.isArray(p.watchlist) ? p.watchlist : current.watchlist,
          boardRules: fillBoardRules(p.boardRules),
          inbox: Array.isArray(p.inbox) ? p.inbox : current.inbox,
        };
      },
    },
  ),
);
