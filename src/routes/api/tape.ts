import { createFileRoute } from "@tanstack/react-router";
import { fetchTape } from "@/lib/market/tencent.server";

export const Route = createFileRoute("/api/tape")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const tape = await fetchTape();
          return Response.json(tape);
        } catch (err) {
          const message = err instanceof Error ? err.message : "行情获取失败";
          return Response.json({ error: message }, { status: 502 });
        }
      },
    },
  },
});
