import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/bind/qr")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const data = new URL(request.url).searchParams.get("data") ?? "";
        if (!data.startsWith("https://q.qq.com/")) {
          return new Response("invalid", { status: 400 });
        }
        const src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(data)}`;
        try {
          const res = await fetch(src, { redirect: "follow" });
          if (!res.ok) return new Response("qr unavailable", { status: 502 });
          const buf = await res.arrayBuffer();
          return new Response(buf, {
            headers: {
              "Content-Type": res.headers.get("content-type") || "image/png",
              "Cache-Control": "no-store",
            },
          });
        } catch {
          return new Response("qr unavailable", { status: 502 });
        }
      },
    },
  },
});
