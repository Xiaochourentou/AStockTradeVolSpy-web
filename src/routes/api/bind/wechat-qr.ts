import { createFileRoute } from "@tanstack/react-router";

const SRC =
  "https://wxpusher.zjiecode.com/api/qrcode/RwjGLMOPTYp35zSYQr0HxbCPrV9eU0wKVBXU1D5VVtya0cQXEJWPjqBdW3gKLifS.jpg";

export const Route = createFileRoute("/api/bind/wechat-qr")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const res = await fetch(SRC, { redirect: "follow", cache: "no-store" });
          if (!res.ok) return new Response("qr unavailable", { status: 502 });
          const buf = await res.arrayBuffer();
          return new Response(buf, {
            headers: {
              "Content-Type": res.headers.get("content-type") || "image/jpeg",
              "Cache-Control": "public, max-age=120",
            },
          });
        } catch {
          return new Response("qr unavailable", { status: 502 });
        }
      },
    },
  },
});
