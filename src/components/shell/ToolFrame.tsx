import type { ReactNode } from "react";
import { X } from "lucide-react";
import { iconButtonClass } from "../common/Button";
import { useT } from "../../state/languageStore";
import { useLayoutStore } from "../../state/layoutStore";

/** One tool's head and body; the panel around it is the same for all. */
export function ToolFrame({ title, extra, actions, children }: { title: string; extra?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const t = useT();
  return (
    <>
      <header className="flex h-10 shrink-0 items-center gap-1 border-b border-[var(--cf-border)] pl-4 pr-2">
        <h2 className="shrink-0 text-body font-semibold">{title}</h2>
        {extra}
        <span className="flex-1" />
        {actions}
        <button type="button" aria-label={t("common.close")} title={t("common.close")} onClick={() => useLayoutStore.getState().setTool(null)} className={iconButtonClass()}>
          <X size={15} />
        </button>
      </header>
      {children}
    </>
  );
}
