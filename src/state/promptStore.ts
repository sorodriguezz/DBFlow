import { create } from "zustand";

/** A name asked for beside whatever asked for it (`window.prompt` does nothing in this app's webview). */
interface PromptRequest {
  /** What is asked for, one line: it is the field's placeholder. */
  message: string;
  /** What was pressed: the field opens at its side, where the pointer already is. */
  anchor: Element;
  initial: string;
  /** What Enter does: «Crear», «Guardar». */
  confirmLabel: string;
  resolve: (value: string | null) => void;
}

interface PromptState {
  request: PromptRequest | null;
  ask: (request: Omit<PromptRequest, "resolve">) => Promise<string | null>;
  respond: (value: string | null) => void;
}

export const usePromptStore = create<PromptState>((set, get) => ({
  request: null,

  ask: (request) =>
    new Promise<string | null>((resolve) => {
      // Whoever asked before gets its answer: it was cancelled.
      get().request?.resolve(null);
      set({ request: { ...request, resolve } });
    }),

  respond: (value) => {
    get().request?.resolve(value);
    set({ request: null });
  },
}));

/** Resolves to what was typed, trimmed, or `null` when it was cancelled. */
export const promptAction = (message: string, options: { anchor: Element; confirmLabel: string; initial?: string }) =>
  usePromptStore.getState().ask({ initial: "", ...options, message });
