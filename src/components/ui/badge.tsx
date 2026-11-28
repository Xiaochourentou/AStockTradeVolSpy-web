import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Badge({
  className,
  tone = "neutral",
  children,
}: {
  className?: string;
  tone?: "neutral" | "up" | "down" | "live" | "muted";
  children: ReactNode;
}) {
  const tones = {
    neutral: "bg-paper-2 text-ink-soft",
    up: "bg-up-soft text-up",
    down: "bg-down-soft text-down",
    live: "bg-ink text-surface",
    muted: "bg-transparent text-muted shadow-[var(--shadow-border)]",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-2xs font-medium",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
