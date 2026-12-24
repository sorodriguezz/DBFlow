import { create } from "zustand";
import { getSetting, setSetting } from "../lib/tauri/commands";

/** What the window shows: the data sources or the brokers. */
export type DatabasePart = "data" | "messaging";

export type SettingsSection = "appearance" | "shortcuts" | "assistant" | "transfer" | "about";

const ZOOM_KEY = "zoom";
export const ZOOM_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

interface UiState {
  databasePart: DatabasePart;
  setDatabasePart: (part: DatabasePart) => void;
  /** The settings window's section, or `null` while it is closed. */
  settings: SettingsSection | null;
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  /** The command palette. */
  palette: boolean;
  openPalette: () => void;
  closePalette: () => void;
  zoom: number;
  init: () => Promise<void>;
  setZoom: (zoom: number) => void;
  /** One step in, out, or back to 100 %. */
  stepZoom: (step: 1 | -1 | 0) => void;
}

async function applyZoom(zoom: number): Promise<void> {
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().setZoom(zoom);
}

export const useUiStore = create<UiState>((set, get) => ({
  databasePart: "data",
  setDatabasePart: (databasePart) => set({ databasePart }),
  settings: null,
  openSettings: (section = "appearance") => set({ settings: section }),
  closeSettings: () => set({ settings: null }),
  palette: false,
  openPalette: () => set({ palette: true }),
  closePalette: () => set({ palette: false }),
  zoom: 1,

  init: async () => {
    const saved = Number(await getSetting(ZOOM_KEY).catch(() => null));
    if (!(saved >= ZOOM_STEPS[0] && saved <= ZOOM_STEPS[ZOOM_STEPS.length - 1]) || saved === 1) return;
    set({ zoom: saved });
    await applyZoom(saved).catch(() => {});
  },

  setZoom: (zoom) => {
    set({ zoom });
    void applyZoom(zoom).catch(() => {});
    void setSetting(ZOOM_KEY, String(zoom)).catch(() => {});
  },

  stepZoom: (step) => {
    const at = ZOOM_STEPS.findIndex((z) => z >= get().zoom - 0.001);
    const next = step === 0 ? 1 : ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, at + step))];
    if (next !== get().zoom) get().setZoom(next);
  },
}));

/** Whether a part of the window is the one on screen. */
export function useViewShown(part: DatabasePart): boolean {
  return useUiStore((s) => s.databasePart === part);
}
