import { useEffect, useState } from "react";
import { History, MessageSquareCode, type LucideIcon } from "lucide-react";
import { toggleTool, usePage } from "../../lib/appActions";
import type { TranslationKey } from "../../lib/i18n/translations";
import { useShortcutHint } from "../../lib/useShortcutHint";
import { useT } from "../../state/languageStore";
import { useLayoutStore, type Tool } from "../../state/layoutStore";
import { AssistantPanel } from "../ai/AssistantPanel";
import { ResizeHandle } from "../common/ResizeHandle";
import { DbHistoryPanel } from "../db/DbHistoryPanel";
import { ErrorBoundary } from "./ErrorBoundary";
import { RailTool } from "./RailTool";

const TOOLS: { id: Tool; label: TranslationKey; icon: LucideIcon }[] = [
  { id: "assistant", label: "settings.assistant", icon: MessageSquareCode },
  { id: "history", label: "db.history", icon: History },
];

const MIN_WIDTH = 280;
const MAX_WIDTH = 720;
/** What the rails and the console keep, however wide the panel is asked to be. */
const KEPT = 440;
const roomFor = (windowWidth: number) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, windowWidth - KEPT));

/** What goes beside a console, one at a time in one panel: the assistant and the history. Dragged
 *  past its minimum it closes; the rail at the edge opens it again. */
export function ToolPanel() {
  const t = useT();
  const page = usePage();
  const tool = useLayoutStore((s) => s.tool);
  const width = useLayoutStore((s) => s.sizes.dbAiWidth);
  const { setSize, commitSize, setTool } = useLayoutStore.getState();
  const [room, setRoom] = useState(() => roomFor(window.innerWidth));

  useEffect(() => {
    const measure = () => setRoom(roomFor(window.innerWidth));
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  if (!tool || page) return null;
  const shown = Math.max(MIN_WIDTH, Math.min(width, room));
  return (
    <>
      <ResizeHandle
        axis="x"
        value={shown}
        min={MIN_WIDTH}
        max={room}
        onChange={(value) => setSize("dbAiWidth", value)}
        onCommit={(value) => commitSize("dbAiWidth", value)}
        collapseBeyond={80}
        onCollapse={() => setTool(null)}
        invert
        seamless
      />
      <aside aria-label={t(TOOLS.find((one) => one.id === tool)!.label)} style={{ width: shown }} className="flex shrink-0 flex-col overflow-hidden border-l border-[var(--cf-border)]">
        <ErrorBoundary>{tool === "assistant" ? <AssistantPanel /> : <DbHistoryPanel />}</ErrorBoundary>
      </aside>
    </>
  );
}

export function ToolRail() {
  const t = useT();
  const hint = useShortcutHint();
  const page = usePage();
  const tool = useLayoutStore((s) => s.tool);
  return (
    <nav aria-label={t("app.tools")} data-tauri-drag-region className="flex w-[52px] shrink-0 flex-col items-center gap-1 pt-1.5">
      {TOOLS.map(({ id, label, icon }) => (
        <RailTool key={id} side="left" icon={icon} label={t(label)} title={id === "assistant" ? hint("db.askAi", t(label)) : undefined} active={!page && tool === id} onClick={() => toggleTool(id)} />
      ))}
    </nav>
  );
}
