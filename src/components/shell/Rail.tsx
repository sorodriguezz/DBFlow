import { useCallback, useState, type MouseEvent } from "react";
import { Contrast, FileSpreadsheet, Plus, RadioTower, Settings } from "lucide-react";
import { newWorkspace, showSidebar, togglePage, usePage } from "../../lib/appActions";
import { switchWorkspace } from "../../lib/leaving";
import { monograms } from "../../lib/monogram";
import { isMac } from "../../lib/platform";
import { useShortcutHint } from "../../lib/useShortcutHint";
import { useT } from "../../state/languageStore";
import { useUiStore } from "../../state/uiStore";
import { useWorkspaceStore } from "../../state/workspaceStore";
import type { Workspace } from "../../types/domain";
import { ContextMenu } from "../common/ContextMenu";
import { Tooltip } from "../common/Tooltip";
import { LookMenu } from "./LookMenu";
import { PILL, QUIET, RailTool } from "./RailTool";
import { workspaceMenu } from "./workspaceMenu";

const TILE = "flex h-11 w-11 items-center justify-center rounded-xl text-body font-semibold transition-colors duration-100";

/** The workspaces, one tile each; what is in the chosen one is in the panel beside it. At the foot, smaller,
 *  what takes the whole body and the app itself. On macOS the traffic lights sit over it. */
export function Rail() {
  const t = useT();
  const hint = useShortcutHint();
  const page = usePage();
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const activeId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const [menu, setMenu] = useState<{ x: number; y: number; of: Workspace } | null>(null);
  const [look, setLook] = useState<DOMRect | null>(null);
  const closeLook = useCallback(() => setLook(null), []);

  const letters = monograms(workspaces.map((one) => one.name));
  const show = async (id: string) => {
    // It may be declined: a transaction or an edit left open is asked about first.
    if (await switchWorkspace(id)) showSidebar();
  };
  const openMenu = (event: MouseEvent, of: Workspace) => {
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY, of });
  };

  return (
    <nav
      aria-label={t("app.rail.workspaces")}
      data-tauri-drag-region
      className={`flex w-[76px] shrink-0 flex-col items-center gap-3 pb-2 ${isMac() ? "pt-[52px]" : "pt-3"}`}
    >
      <ul data-tauri-drag-region className="flex min-h-0 w-full flex-1 flex-col gap-2 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {workspaces.map((one, at) => {
          const active = one.id === activeId;
          return (
            <li key={one.id} className="group relative flex shrink-0 justify-center">
              <span aria-hidden className={`absolute left-0 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-[var(--cf-text)] transition-[height] duration-100 ${active ? "h-6" : "h-0 group-hover:h-2"}`} />
              <Tooltip label={one.name} rail>
                <button
                  type="button"
                  data-workspace={one.id}
                  aria-label={one.name}
                  aria-current={active || undefined}
                  onClick={() => void show(one.id)}
                  onContextMenu={(event) => openMenu(event, one)}
                  className={`${TILE} ${active ? "bg-[var(--cf-accent-fill)] text-[var(--cf-on-accent)]" : "bg-[var(--cf-frame-hover)] text-[var(--cf-text)] hover:bg-[color-mix(in_oklab,var(--cf-text)_18%,transparent)]"}`}
                >
                  {letters[at]}
                </button>
              </Tooltip>
            </li>
          );
        })}
        <li className="flex shrink-0 justify-center">
          <Tooltip label={t("app.workspaceNew")} rail>
            <button
              type="button"
              data-workspace="new"
              aria-label={t("app.workspaceNew")}
              onClick={() => void newWorkspace()}
              className={`${TILE} border border-dashed border-[var(--cf-border-strong)] ${QUIET}`}
            >
              <Plus size={18} strokeWidth={1.75} />
            </button>
          </Tooltip>
        </li>
      </ul>

      <div className="flex shrink-0 flex-col items-center gap-1">
        <RailTool icon={FileSpreadsheet} label={t("datafiles.title")} active={page === "files"} onClick={() => togglePage("files")} />
        <RailTool icon={RadioTower} label={t("app.messaging")} title={hint("view.messaging", t("app.messaging"))} active={page === "messaging"} onClick={() => togglePage("messaging")} />
        <span aria-hidden className="my-1 h-px w-8 bg-[var(--cf-border)]" />
        <Tooltip label={t("settings.appearance")} rail disabled={look !== null}>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={look !== null}
            aria-label={t("settings.appearance")}
            onClick={(event) => setLook(look ? null : event.currentTarget.getBoundingClientRect())}
            className={`${PILL} ${QUIET}`}
          >
            <Contrast size={18} strokeWidth={1.75} />
          </button>
        </Tooltip>
        <RailTool icon={Settings} label={t("app.settings")} title={hint("app.settings", t("app.settings"))} onClick={() => useUiStore.getState().openSettings()} />
      </div>
      {look && <LookMenu anchor={look} onClose={closeLook} />}
      {menu && <ContextMenu x={menu.x} y={menu.y} heading={menu.of.name} items={workspaceMenu(menu.of)} onClose={() => setMenu(null)} />}
    </nav>
  );
}
