import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { closePage } from "../../lib/appActions";
import { useT } from "../../state/languageStore";
import { iconButtonClass } from "../common/Button";

/** A part of the app that takes the whole body: its name, what can be done with it, and the way back. */
export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const t = useT();
  useEffect(() => {
    // On the way down: whatever is open over the page is still there to be seen, and it goes first. So does
    // what is being typed, where Escape means something else.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      // Drawn ones only: the editors keep their closed lists in the document.
      if ([...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]')].some((one) => one.getClientRects().length > 0)) return;
      // The console behind the page may still hold the caret: it is out of sight, and nothing is typed there.
      if (event.target instanceof Element && !event.target.closest("[inert]") && event.target.closest("input, textarea, [contenteditable], .monaco-editor")) return;
      closePage();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
  return (
    <section aria-label={title} data-page className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex h-10 shrink-0 items-center gap-1 border-b border-[var(--cf-border)] pl-3.5 pr-2">
        <h1 className="min-w-0 flex-1 truncate text-title font-bold">{title}</h1>
        {actions}
        <button type="button" onClick={closePage} title={t("common.close")} aria-label={t("common.close")} className={iconButtonClass({ size: "sm" })}>
          <X size={15} />
        </button>
      </header>
      {children}
    </section>
  );
}
