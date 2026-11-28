export const MARKET_SCOPES = ["overview", "hs", "cyb", "star", "bse"] as const;
export type MarketScope = (typeof MARKET_SCOPES)[number];

export function isMarketScope(v: string | null | undefined): v is MarketScope {
  return !!v && (MARKET_SCOPES as readonly string[]).includes(v);
}

type AmountLeg = {
  symbol: string;
  jqDaily: string | null;
};

export type MarketDef = {
  id: MarketScope;
  label: string;
  boardTitle: string;
  amountLabel: string;
  indexLabel: string;
  yellowNote: string;
  caption: string;
  whiteSymbol: string;
  whiteJq: string | null;
  amount: AmountLeg[];
};

export const MARKET_DEFS: Record<MarketScope, MarketDef> = {
  overview: {
    id: "overview",
    label: "总览",
    boardTitle: "A股量能与黄白线",
    amountLabel: "沪深京成交",
    indexLabel: "上证",
    yellowNote: "橙：黄线 = 上证分时均价",
    caption: "沪深京合计较昨日累计成交额缺口",
    whiteSymbol: "sh000001",
    whiteJq: "hs_1A0001",
    amount: [
      { symbol: "sh000001", jqDaily: "hs_1A0001" },
      { symbol: "sz399001", jqDaily: "hs_399001" },
      { symbol: "bj899050", jqDaily: null },
    ],
  },
  hs: {
    id: "hs",
    label: "沪深",
    boardTitle: "沪深量能与上证黄白线",
    amountLabel: "沪深成交",
    indexLabel: "上证",
    yellowNote: "橙：黄线 = 上证分时均价",
    caption: "沪深两市较昨日累计成交额缺口",
    whiteSymbol: "sh000001",
    whiteJq: "hs_1A0001",
    amount: [
      { symbol: "sh000001", jqDaily: "hs_1A0001" },
      { symbol: "sz399001", jqDaily: "hs_399001" },
    ],
  },
  cyb: {
    id: "cyb",
    label: "创业板",
    boardTitle: "创业板量能与黄白线",
    amountLabel: "创业板成交",
    indexLabel: "创业板指",
    yellowNote: "橙：黄线 = 创业板指分时均价",
    caption: "创业板较昨日累计成交额缺口",
    whiteSymbol: "sz399006",
    whiteJq: "hs_399006",
    amount: [{ symbol: "sz399006", jqDaily: "hs_399006" }],
  },
  star: {
    id: "star",
    label: "科创",
    boardTitle: "科创板量能与黄白线",
    amountLabel: "科创板成交",
    indexLabel: "科创综指",
    yellowNote: "橙：黄线 = 科创综指分时均价",
    caption: "科创板（综指口径）较昨日累计成交额缺口",
    whiteSymbol: "sh000680",
    whiteJq: null,
    amount: [{ symbol: "sh000680", jqDaily: null }],
  },
  bse: {
    id: "bse",
    label: "北交所",
    boardTitle: "北交所量能与黄白线",
    amountLabel: "北交所成交",
    indexLabel: "北证50",
    yellowNote: "橙：黄线 = 北证50分时均价",
    caption: "北交所较昨日累计成交额缺口",
    whiteSymbol: "bj899050",
    whiteJq: null,
    amount: [{ symbol: "bj899050", jqDaily: null }],
  },
};

export const MARKET_TAB_LIST: MarketDef[] = MARKET_SCOPES.map((id) => MARKET_DEFS[id]);
