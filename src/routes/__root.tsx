import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { useBoardAlerts } from "@/components/dashboard/useBoardAlerts";
import { Toaster } from "sonner";
import appCss from "../styles.css?url";

const APP_NAME = "量能黄白线";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      { name: "theme-color", content: "#F3EFE4" },
      {
        name: "description",
        content: "A股日内量能缺口与上证黄白线盯盘，支持微信 / QQ 预警推送",
      },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Noto+Sans+SC:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  component: () => (
    <html lang="zh-CN" className="antialiased" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="min-h-dvh bg-paper text-ink">
        <PreviewHostBridge />
        <BoardAlertHost />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Toaster
          position="bottom-right"
          offset={16}
          toastOptions={{
            className: "font-sans !z-[90]",
            style: {
              background: "#FBF8F1",
              color: "#2C2A26",
              border: "1px solid #DDD6C7",
              zIndex: 90,
            },
          }}
        />
        <Scripts />
      </body>
    </html>
  ),
});

function BoardAlertHost() {
  useBoardAlerts();
  return null;
}
