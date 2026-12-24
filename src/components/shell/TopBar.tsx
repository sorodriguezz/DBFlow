import { Search } from "lucide-react";
import { useShortcutChord } from "../../lib/useShortcutHint";
import { useT } from "../../state/languageStore";
import { useUiStore } from "../../state/uiStore";
import { UpdateButton } from "./UpdateButton";

/** The strip the window is dragged by, and the way to everything. */
export function TopBar() {
  const t = useT();
  const chord = useShortcutChord()("app.palette");
  return (
    // As much at the right as the rail takes at the left: the search is in the middle of the window.
    <header data-tauri-drag-region className="mx-1.5 my-1 grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_76px] items-center">
      <button
        type="button"
        onClick={() => useUiStore.getState().openPalette()}
        aria-label={t("app.palette")}
        className="col-start-2 flex h-7 shrink-0 items-center gap-2 rounded-lg px-2.5 text-note shadow-[inset_0_0_0_1px_var(--cf-border-strong)] hover:bg-[var(--cf-hover)] lg:w-[clamp(240px,28vw,440px)]"
      >
        <Search size={14} aria-hidden />
        <span className="hidden text-[var(--cf-text-muted)] lg:inline">{t("app.paletteShort")}</span>
        {chord && <span className="ml-auto hidden text-[var(--cf-text-muted)] lg:inline">{chord}</span>}
      </button>
      <UpdateButton className="col-span-2 ml-2 justify-self-end" />
    </header>
  );
}
