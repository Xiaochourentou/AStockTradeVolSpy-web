import { Inbox, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/lib/store";
import { cn } from "@/lib/utils";

function formatAt(at: number) {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${mo}-${day} ${hh}:${mm}`;
}

export function MessageInbox() {
  const inbox = useSettings((s) => s.inbox);
  const markInboxRead = useSettings((s) => s.markInboxRead);
  const clearInbox = useSettings((s) => s.clearInbox);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const unread = inbox.filter((x) => !x.read).length;

  useEffect(() => {
    if (!open) return;
    markInboxRead();
  }, [open, inbox.length, markInboxRead]);

  useEffect(() => {
    if (!pinned) return;
    function onDoc(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) {
        setPinned(false);
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [pinned]);

  return (
    <div
      ref={boxRef}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!pinned) setOpen(false);
      }}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={unread ? `${unread} 条未读消息` : "消息历史"}
        aria-expanded={open}
        onClick={() => {
          setPinned((v) => !v);
          setOpen(true);
        }}
      >
        <Inbox />
        消息
        {unread > 0 ? (
          <span className="min-w-4 rounded-full bg-up px-1 text-center font-mono text-[10px] leading-4 text-surface">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Button>

      {open ? (
        <div className="absolute top-full right-0 z-[80] pt-1.5">
          <div className="w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-lg bg-surface shadow-[var(--shadow-border)]">
          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
            <div className="text-xs font-medium">
              消息历史
              <span className="ml-1.5 font-mono text-muted">{inbox.length}</span>
            </div>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-2xs text-muted hover:bg-paper-2 hover:text-ink disabled:opacity-40"
              onClick={() => clearInbox()}
              disabled={!inbox.length}
            >
              <Trash2 className="size-3" />
              清空
            </button>
          </div>
          {inbox.length ? (
            <ul className="max-h-[min(70vh,440px)] overflow-y-auto">
              {inbox.map((n) => (
                <li
                  key={n.id}
                  className={cn("border-b border-line px-3 py-2.5 last:border-b-0", !n.read && "bg-paper")}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={cn(
                          "shrink-0 rounded-sm px-1 py-px text-[10px] font-semibold",
                          n.importance === "important" ? "bg-up text-surface" : "bg-paper-2 text-ink-soft",
                        )}
                      >
                        {n.importance === "important" ? "重要" : "一般"}
                      </span>
                      {n.indexLabel ? (
                        <span className="shrink-0 font-mono text-2xs text-muted">{n.indexLabel}</span>
                      ) : null}
                      <div className="min-w-0 truncate text-sm font-medium">{n.title}</div>
                    </div>
                    <time className="shrink-0 font-mono text-2xs text-muted">{formatAt(n.at)}</time>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-2xs leading-relaxed text-ink-soft">{n.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-6 text-center text-xs text-muted">暂无消息。预警会留在这里，悬停查看详情。</p>
          )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
