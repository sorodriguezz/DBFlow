import { create } from "zustand";
import {
  getSetting,
  setSetting,
  workspaceCreate,
  workspaceDelete,
  workspacesList,
  workspaceUpdate,
} from "../lib/tauri/commands";
import type { Workspace } from "../types/domain";

const ACTIVE_KEY = "active_workspace";

interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  init: () => Promise<void>;
  /** Switches without asking — `switchWorkspace` in `lib/leaving` is the one that asks. */
  setActive: (id: string) => void;
  create: (name: string, color: string) => Promise<Workspace>;
  update: (id: string, name: string, color: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  reload: () => Promise<void>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: null,

  init: async () => {
    const [workspaces, saved] = await Promise.all([workspacesList(), getSetting(ACTIVE_KEY).catch(() => null)]);
    const active = workspaces.find((w) => w.id === saved) ?? workspaces[0];
    set({ workspaces, activeWorkspaceId: active?.id ?? null });
  },

  setActive: (id) => {
    if (id === get().activeWorkspaceId) return;
    set({ activeWorkspaceId: id });
    void setSetting(ACTIVE_KEY, id).catch(() => {});
  },

  create: async (name, color) => {
    const workspace = await workspaceCreate(name, color);
    set((s) => ({ workspaces: [...s.workspaces, workspace] }));
    return workspace;
  },

  update: async (id, name, color) => {
    await workspaceUpdate(id, name, color);
    set((s) => ({ workspaces: s.workspaces.map((w) => (w.id === id ? { ...w, name: name.trim(), color } : w)) }));
  },

  remove: async (id) => {
    await workspaceDelete(id);
    const workspaces = get().workspaces.filter((w) => w.id !== id);
    set({ workspaces });
    if (get().activeWorkspaceId === id && workspaces[0]) get().setActive(workspaces[0].id);
  },

  reload: async () => set({ workspaces: await workspacesList() }),
}));
