import { MARKET_TAB_LIST, type MarketScope } from "@/lib/market/scopes";
import { cn } from "@/lib/utils";

export function MarketTabs({
  value,
  onChange,
}: {
  value: MarketScope;
  onChange: (scope: MarketScope) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="分市场">
      {MARKET_TAB_LIST.map((m) => {
        const on = m.id === value;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(m.id)}
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
              on
                ? "bg-ink text-surface shadow-[var(--shadow-border)]"
                : "bg-surface text-ink-soft shadow-[var(--shadow-border)] hover:text-ink",
            )}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
