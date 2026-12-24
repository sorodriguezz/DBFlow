import { create } from "zustand";
import { useUiStore } from "./uiStore";

/**
 * The database workspace's own actions, as requests a keybinding can post.
 *
 * The shortcut registry runs plain
 * functions with no view of React state, and what these drive — the staged-edit preview, the focus
 * of the filter box, a reload that first asks about unsaved edits — is local to the panel showing
 * the tab. The binding posts a request; whichever panel is mounted acts on it.
 *
 * They stay no-ops while the data is not on screen: refreshing a tab nobody is looking at is not what
 * the key meant.
 */

export type DbCommand = "refresh" | "filter" | "apply";

interface DbCommandState {
  /** The nonce is what lets the same command fire twice in a row. */
  request: { command: DbCommand; nonce: number } | null;
  send: (command: DbCommand) => void;
  consume: () => void;
}

let nonce = 0;

export const useDbCommandStore = create<DbCommandState>((set) => ({
  request: null,

  send: (command) => {
    if (useUiStore.getState().databasePart !== "data") return;
    nonce += 1;
    set({ request: { command, nonce } });
  },

  consume: () => set({ request: null }),
}));
