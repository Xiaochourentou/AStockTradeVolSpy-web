import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "flex h-10 w-full rounded-sm bg-surface px-3 text-sm text-ink shadow-[var(--shadow-border)]",
        "placeholder:text-muted outline-none transition-[box-shadow] duration-150",
        "focus-visible:shadow-[0_0_0_2px_var(--color-ring)]",
        "disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
