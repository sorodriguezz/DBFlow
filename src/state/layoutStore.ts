import { create } from "zustand";
import { getSettings, setSetting } from "../lib/tauri/commands";

export type LayoutKey = "dbSidebarWidth" | "dbResultHeight" | "dbResultWidth" | "dbAiWidth";

const STORAGE_KEYS: Record<LayoutKey, string> = {
  dbSidebarWidth: "layout_db_sidebar_width",
  dbResultHeight: "layout_db_result_height",
  dbResultWidth: "layout_db_result_width",
  dbAiWidth: "layout_db_ai_width",
};

export const LAYOUT_DEFAULTS: Record<LayoutKey, number> = {
  dbSidebarWidth: 300,
  dbResultHeight: 340,
  dbResultWidth: 700,
  // Holds a conversation and the SQL it proposes: narrower, a statement wraps until it is unreadable.
  dbAiWidth: 380,
};

const COLLAPSED_KEY = "layout_collapsed_panels";
const PINNED_KEY = "layout_pinned_panels";
const TOOL_KEY = "layout_tool";

/** What the panel at the right shows. */
export type Tool = "assistant" | "history";
/** `log`: what the history was called while it only held the session's statements. */
const TOOLS: Record<string, Tool> = { assistant: "assistant", history: "history", log: "history" };

function parsePanels(raw: string | undefined): LayoutKey[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((key): key is LayoutKey => key in STORAGE_KEYS) : [];
  } catch {
    return [];
  }
}

const persist = (key: string, value: string) => void setSetting(key, value).catch(() => {});

interface LayoutState {
  sizes: Record<LayoutKey, number>;
  /** Panels folded to a bar. */
  collapsedPanels: LayoutKey[];
  /** Panels that fold last when the window runs out of room. */
  pinnedPanels: LayoutKey[];
  /** The one open at the right, if any. */
  tool: Tool | null;
  init: () => Promise<void>;
  /** Live update while dragging — no disk write. */
  setSize: (key: LayoutKey, value: number) => void;
  /** Once, when the drag ends. */
  commitSize: (key: LayoutKey, value: number) => void;
  setPanelCollapsed: (key: LayoutKey, collapsed: boolean) => void;
  setPanelPinned: (key: LayoutKey, pinned: boolean) => void;
  setTool: (tool: Tool | null) => void;
}

export const useLayoutStore = create<LayoutState>((set) => ({
  sizes: { ...LAYOUT_DEFAULTS },
  collapsedPanels: [],
  pinnedPanels: [],
  tool: null,

  init: async () => {
    const stored = await getSettings([...Object.values(STORAGE_KEYS), COLLAPSED_KEY, PINNED_KEY, TOOL_KEY]).catch(
      () => ({}) as Record<string, string>,
    );
    const sizes = { ...LAYOUT_DEFAULTS };
    for (const key of Object.keys(STORAGE_KEYS) as LayoutKey[]) {
      const value = Number(stored[STORAGE_KEYS[key]]);
      if (value > 0) sizes[key] = value;
    }
    set({
      sizes,
      collapsedPanels: parsePanels(stored[COLLAPSED_KEY]),
      pinnedPanels: parsePanels(stored[PINNED_KEY]),
      tool: TOOLS[stored[TOOL_KEY]] ?? null,
    });
  },

  setSize: (key, value) => set((s) => ({ sizes: { ...s.sizes, [key]: value } })),
  commitSize: (key, value) => persist(STORAGE_KEYS[key], String(Math.round(value))),

  setPanelCollapsed: (key, collapsed) =>
    set((s) => {
      if (s.collapsedPanels.includes(key) === collapsed) return {};
      const collapsedPanels = collapsed ? [...s.collapsedPanels, key] : s.collapsedPanels.filter((k) => k !== key);
      persist(COLLAPSED_KEY, JSON.stringify(collapsedPanels));
      // Shut by hand, it is no longer one to keep.
      const pinnedPanels = collapsed ? s.pinnedPanels.filter((k) => k !== key) : s.pinnedPanels;
      if (pinnedPanels.length !== s.pinnedPanels.length) persist(PINNED_KEY, JSON.stringify(pinnedPanels));
      return { collapsedPanels, pinnedPanels };
    }),

  // The last one pinned is the one kept: two that cannot both fit would leave the second pin idle.
  setPanelPinned: (key, pinned) =>
    set((s) => {
      const rest = s.pinnedPanels.filter((k) => k !== key);
      const pinnedPanels = pinned ? [key, ...rest] : rest;
      persist(PINNED_KEY, JSON.stringify(pinnedPanels));
      return { pinnedPanels };
    }),

  setTool: (tool) => {
    set({ tool });
    persist(TOOL_KEY, tool ?? "");
  },
}));
