import { createServerFn } from "@tanstack/react-start";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { searchTickers, probeFuyaoKey } from "./fuyao";
import { fetchReplayTape, fetchStockTape, fetchTape, fetchWatchBoard, listReplayDates } from "./tencent.server";
import { fetchBoardSeries } from "./board";
import { MARKET_SCOPES } from "./scopes";

function serverFuyaoKey(explicit?: string): string {
  const given = explicit?.trim();
  if (given) return given;
  if (process.env.FUYAO_API_KEY?.trim()) return process.env.FUYAO_API_KEY.trim();
  try {
    const text = readFileSync(".env.local", "utf8");
    const matched = text.match(/^FUYAO_API_KEY=(.*)$/m);
    return matched?.[1]?.trim() ?? "";
  } catch {
    return "";
  }
}

const TapeQuery = z
  .object({
    scope: z.enum(MARKET_SCOPES).optional(),
    date: z.string().regex(/^\d{8}$/).optional(),
    fresh: z.boolean().optional(),
    fuyaoKey: z.string().max(4000).optional(),
  })
  .optional();

export const getMarketTape = createServerFn({ method: "GET" })
  .validator(TapeQuery)
  .handler(async ({ data }) => {
    const scope = data?.scope ?? "overview";
    const fresh = data?.fresh === true;
    const key = serverFuyaoKey(data?.fuyaoKey);
    if (data?.date) return fetchReplayTape(scope, data.date, fresh, key);
    return fetchTape(scope, fresh, key);
  });

export const getReplayDates = createServerFn({ method: "GET" }).handler(async () => {
  return listReplayDates();
});

export const getIndexBoard = createServerFn({ method: "GET" }).handler(async () => {
  return fetchBoardSeries();
});

export const getStockTape = createServerFn({ method: "GET" })
  .validator(
    z.object({
      symbol: z.string().regex(/^(sh|sz|bj)\d{6}$/),
      name: z.string().max(32).optional(),
      fresh: z.boolean().optional(),
      fuyaoKey: z.string().max(4000).optional(),
      date: z.string().regex(/^\d{8}$/).optional(),
    }),
  )
  .handler(async ({ data }) => {
    return fetchStockTape(data.symbol, data.name ?? "", data.fresh === true, serverFuyaoKey(data.fuyaoKey), data.date ?? "");
  });

export const testFuyaoKey = createServerFn({ method: "GET" })
  .validator(z.object({ fuyaoKey: z.string().max(4000) }))
  .handler(async ({ data }) => {
    return probeFuyaoKey(data.fuyaoKey);
  });

export const searchStocks = createServerFn({ method: "GET" })
  .validator(z.object({ q: z.string().min(1).max(32), fuyaoKey: z.string().max(4000).optional() }))
  .handler(async ({ data }) => {
    return searchTickers(data.q, serverFuyaoKey(data.fuyaoKey));
  });

export const getWatchBoard = createServerFn({ method: "GET" })
  .validator(
    z.object({
      symbols: z.array(z.string().regex(/^(sh|sz|bj)\d{6}$/)).max(12),
      fuyaoKey: z.string().max(4000).optional(),
    }),
  )
  .handler(async ({ data }) => {
    return fetchWatchBoard(data.symbols, serverFuyaoKey(data.fuyaoKey));
  });
