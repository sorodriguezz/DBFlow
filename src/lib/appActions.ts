import { useDbStore } from "../state/dbStore";
import { translate } from "../state/languageStore";
import { useLayoutStore, type Tool } from "../state/layoutStore";
import { promptAction } from "../state/promptStore";
import { pushErrorToast } from "../state/toastStore";
import { useUiStore } from "../state/uiStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { switchWorkspace } from "./leaving";

/** What new workspaces are marked with, in turn, where several are listed. */
const WORKSPACE_COLORS = ["#2dd4bf", "#60a5fa", "#f472b6", "#fbbf24", "#a78bfa", "#34d399", "#fb7185", "#38bdf8"];

// ── What takes the body ─────────────────────────────────────────────────────────────────────────

/** What takes the body instead of the consoles and tables: neither belongs to a connection. */
export type Page = "files" | "messaging";

export function usePage(): Page | null {
  const messaging = useUiStore((s) => s.databasePart === "messaging");
  const files = useDbStore((s) => s.section === "files");
  return messaging ? "messaging" : files ? "files" : null;
}

const currentPage = (): Page | null =>
  useUiStore.getState().databasePart === "messaging" ? "messaging" : useDbStore.getState().section === "files" ? "files" : null;

export function openPage(page: Page): void {
  useUiStore.getState().setDatabasePart(page === "messaging" ? "messaging" : "data");
  if (page === "files") useDbStore.getState().setSection("files");
}

/** Back to the connections, with what was open among them. */
export function closePage(): void {
  useUiStore.getState().setDatabasePart("data");
  if (useDbStore.getState().section === "files") useDbStore.getState().setSection("explorer");
}

export const togglePage = (page: Page): void => (currentPage() === page ? closePage() : openPage(page));

// ── The panels at the sides ─────────────────────────────────────────────────────────────────────

/** Below this the tools take the side panel's place (`index.css`): both would leave a console no room.
 *  Whoever asks for the panel gets it back. */
export function uncoverSidebar(): boolean {
  const { tool, setTool } = useLayoutStore.getState();
  if (!tool || window.innerWidth > 1100) return false;
  setTool(null);
  return true;
}

/** Puts the workspace's own panel on screen, whatever hides it. */
export function showSidebar(): void {
  closePage();
  uncoverSidebar();
  useLayoutStore.getState().setPanelCollapsed("dbSidebarWidth", false);
}

export function toggleSidebar(): void {
  const { collapsedPanels, setPanelCollapsed } = useLayoutStore.getState();
  // Under a page the panel is out of sight: asking for it is asking to go back to it.
  if (currentPage()) return showSidebar();
  const folded = collapsedPanels.includes("dbSidebarWidth");
  if (uncoverSidebar() && !folded) return;
  setPanelCollapsed("dbSidebarWidth", !folded);
}

export function toggleTool(tool: Tool): void {
  const { tool: open, setTool } = useLayoutStore.getState();
  const shown = currentPage() === null && open === tool;
  if (shown) return setTool(null);
  if (tool === "assistant") return openAssistant();
  closePage();
  setTool(tool);
}

let focusAsked = false;
export const ASSISTANT_FOCUS = "cf-db-ai-focus";
/** Whether the assistant was just asked for, once: only then does its field take the caret. */
export function takeAssistantFocus(): boolean {
  const asked = focusAsked;
  focusAsked = false;
  return asked;
}

/** Opens the assistant beside the console. With a question it is left written there, unsent: the panel
 *  says first what goes with it. A question needs a console, so one is opened if none is on screen. */
export function openAssistant(question?: string): void {
  closePage();
  const store = useDbStore.getState();
  let tab = store.tabs.find((entry) => entry.id === store.activeTabId);
  if (question && tab?.kind !== "console") {
    const connectionId = tab?.connectionId ?? store.selectedConnectionId ?? store.connections[0]?.id;
    if (!connectionId) return;
    store.newConsole(connectionId);
    const now = useDbStore.getState();
    tab = now.tabs.find((entry) => entry.id === now.activeTabId);
  }
  if (tab?.kind === "console") {
    store.openConsoleAi(tab.id);
    if (question) store.setConsoleAiQuestion(tab.id, question);
  }
  focusAsked = true;
  useLayoutStore.getState().setTool("assistant");
  window.dispatchEvent(new Event(ASSISTANT_FOCUS));
}

// ── Workspaces ──────────────────────────────────────────────────────────────────────────────────

/** Its tile in the rail, or the one that makes them: names are asked for beside it. */
export function workspaceTile(id: string): Element | null {
  const tile = document.querySelector(`[data-workspace="${CSS.escape(id)}"]`);
  tile?.scrollIntoView({ block: "nearest" });
  return tile;
}

export async function newWorkspace(): Promise<void> {
  const anchor = workspaceTile("new");
  const name = anchor && (await promptAction(translate("app.workspaceName"), { anchor, confirmLabel: translate("app.create") }));
  if (!name) return;
  try {
    const { workspaces, create } = useWorkspaceStore.getState();
    const made = await create(name, WORKSPACE_COLORS[workspaces.length % WORKSPACE_COLORS.length]);
    if (await switchWorkspace(made.id)) showSidebar();
  } catch (e) {
    pushErrorToast(String(e));
  }
}
