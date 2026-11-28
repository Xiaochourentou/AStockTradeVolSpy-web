const TZ = "Asia/Shanghai";

export function shanghaiStamp(date = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
  ymd: string;
  hhmm: string;
  label: string;
  isoLike: string;
} {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour === "24" ? "0" : map.hour);
  const minute = Number(map.minute);
  const second = Number(map.second);
  const weekday = weekdayMap[map.weekday ?? "Mon"] ?? 1;
  const ymd = `${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}`;
  const hhmm = `${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday,
    ymd,
    hhmm,
    label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    isoLike: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`,
  };
}

export function formatYmd(ymd: string): string {
  if (ymd.length !== 8) return ymd;
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

export function hhmmToLabel(hhmm: string): string {
  const p = hhmm.padStart(4, "0");
  return `${p.slice(0, 2)}:${p.slice(2, 4)}`;
}

export function tradingMinutes(): string[] {
  const out: string[] = [];
  for (let h = 9; h <= 11; h++) {
    for (let m = 0; m < 60; m++) {
      const hhmm = `${String(h).padStart(2, "0")}${String(m).padStart(2, "0")}`;
      if (hhmm < "0930" || hhmm > "1130") continue;
      out.push(hhmm);
    }
  }
  for (let h = 13; h <= 15; h++) {
    for (let m = 0; m < 60; m++) {
      const hhmm = `${String(h).padStart(2, "0")}${String(m).padStart(2, "0")}`;
      if (hhmm < "1300" || hhmm > "1500") continue;
      out.push(hhmm);
    }
  }
  return out;
}

export const TRADING_MINUTES = tradingMinutes();

export function isWeekend(weekday: number): boolean {
  return weekday === 0 || weekday === 6;
}

export function sessionStatus(now = new Date()): {
  status: import("./types").MarketStatus;
  live: boolean;
} {
  const s = shanghaiStamp(now);
  if (isWeekend(s.weekday)) return { status: "weekend", live: false };
  const t = s.hhmm;
  if (t < "0915") return { status: "pre", live: false };
  if (t < "0930") return { status: "auction", live: true };
  if (t <= "1130") return { status: "morning", live: true };
  if (t < "1300") return { status: "lunch", live: false };
  if (t <= "1500") return { status: "afternoon", live: true };
  return { status: "closed", live: false };
}

export function isTradingHours(status: import("./types").MarketStatus): boolean {
  return status === "auction" || status === "morning" || status === "afternoon";
}

export function statusLabel(status: import("./types").MarketStatus): string {
  switch (status) {
    case "weekend":
      return "周末休市";
    case "pre":
      return "未开盘";
    case "auction":
      return "集合竞价";
    case "morning":
      return "早盘交易中";
    case "lunch":
      return "午间休市";
    case "afternoon":
      return "午盘交易中";
    case "closed":
      return "已收盘";
  }
}

export function refetchMs(status: import("./types").MarketStatus): number {
  if (status === "morning" || status === "afternoon" || status === "auction") {
    return 20_000;
  }
  if (status === "lunch") return 60_000;
  return 180_000;
}
