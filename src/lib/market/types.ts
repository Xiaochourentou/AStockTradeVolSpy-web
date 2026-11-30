import type { MarketScope } from "./scopes";

export type { MarketScope };

export type MarketStatus =
  | "weekend"
  | "pre"
  | "auction"
  | "morning"
  | "lunch"
  | "afternoon"
  | "closed";

export type IndexSnap = {
  code: string;
  name: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  pct: number;
  amountYi: number;
  volume: number;
};

export type MinuteBar = {
  hhmm: string;
  label: string;
  white: number;
  yellow: number;
  amountDelta: number;
  yestAmountDelta: number;
  gapDelta: number;
  gapCum: number;
  amountCum: number;
};

export type VolumeInterval = {
  start: string;
  end: string;
  startIdx: number;
  endIdx: number;
  minutes: number;
  sumYi: number;
  speedYi: number;
  kind: "up" | "down";
};

export type Inflection = {
  idx: number;
  time: string;
  gapYi: number;
  confirmed: boolean;
  confirmTime: string | null;
  from: "up" | "down";
  to: "up" | "down";
  beforeSpeedYi: number;
  afterSpeedYi: number;
  turnYi: number;
};

export type MajorTurn = {
  idx: number;
  endIdx: number;
  time: string;
  endTime: string;
  to: "up" | "down";
  gapYi: number;
  legYi: number;
  burstYi: number;
};

export type VolumePriceSpan = {
  kind: "stall" | "stabilize";
  fromIdx: number;
  toIdx: number;
  fromTime: string;
  toTime: string;
  detail: string;
};

export type GapMark = {
  kind: "peak" | "trough" | "inflection" | "major";
  idx: number;
  time: string;
  gapYi: number;
  title: string;
  from: "up" | "down" | null;
  to: "up" | "down" | null;
  beforeSpeedYi: number;
  afterSpeedYi: number;
  turnYi: number;
  confirmed: boolean;
  confirmTime: string | null;
};

export type TapeEvent = {
  id: string;
  time: string;
  kind: "inflection" | "gap" | "cross" | "spread" | "summary" | "stall" | "stabilize" | "major";
  title: string;
  detail: string;
  level: "info" | "warn" | "high";
  importance: "important" | "normal";
};

export type Tape = {
  asOf: string;
  asOfLabel: string;
  tradeDate: string;
  tradeDateLabel: string;
  prevTradeDate: string;
  marketStatus: MarketStatus;
  source: "live" | "partial";
  replay: boolean;
  market: MarketScope;
  subject?: "index" | "stock";
  symbol?: string;
  marketLabel: string;
  boardTitle: string;
  amountLabel: string;
  indexLabel: string;
  caption: string;
  yestComplete: boolean;
  yestSource: "sina" | "scaled";
  headline: string;
  headlineDetail: string;
  gapYi: number;
  gapBias: "up" | "down" | "flat";
  totalAmountYi: number;
  yestAmountYi: number;
  white: number;
  yellow: number;
  whiteOpen: number;
  spread: number;
  peak: { time: string; gapYi: number };
  trough: { time: string; gapYi: number };
  inflection: Inflection | null;
  inflections: Inflection[];
  majorTurns: MajorTurn[];
  gapMarks: GapMark[];
  volumeMarks: VolumePriceSpan[];
  breadth: { up: number; flat: number; down: number } | null;
  indices: {
    sh: IndexSnap;
    sz: IndexSnap;
    cyb: IndexSnap;
    kcb: IndexSnap;
    bse: IndexSnap;
    zz1000: IndexSnap;
  };
  minutes: MinuteBar[];
  intervals: VolumeInterval[];
  events: TapeEvent[];
  yellowNote: string;
};
