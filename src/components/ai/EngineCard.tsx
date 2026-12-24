import type { ReactNode } from "react";

export function EngineCard({
  mark,
  name,
  detail,
  badge,
  current,
  disabled = false,
  className = "",
  onPick,
}: {
  /** Whose it is: a logo, or an icon where there is none. */
  mark: ReactNode;
  name: string;
  detail: string;
  badge?: string;
  current: boolean;
  disabled?: boolean;
  className?: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={current}
      disabled={disabled}
      onClick={onPick}
      className={`flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left disabled:opacity-55 ${
        current ? "bg-[var(--cf-tab)] text-[var(--cf-tab-text)]" : "shadow-[inset_0_0_0_1.5px_var(--cf-border)] enabled:hover:shadow-[inset_0_0_0_1.5px_var(--cf-border-strong)]"
      } ${className}`}
    >
      {mark}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body font-semibold">{name}</span>
        <span className="truncate text-note opacity-75">{detail}</span>
      </span>
      {badge && <span className="shrink-0 text-note font-semibold">{badge}</span>}
    </button>
  );
}
