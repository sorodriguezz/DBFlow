import { create } from "zustand";
import { getSettings, setSetting } from "../lib/tauri/commands";

const EDITOR_KEY = "ai_send_editor";
const OUTCOME_KEY = "ai_send_outcome";

/**
 * What the assistant may be sent beyond the question and the schema's structure. Both off until the
 * user turns them on in the assistant's panel: the SQL in the editor can carry data in its literals,
 * and an error from the server can quote a value. Rows are never sent, with either.
 */
interface AiConsentState {
  sendEditor: boolean;
  sendOutcome: boolean;
  load: () => Promise<void>;
  setSendEditor: (on: boolean) => void;
  setSendOutcome: (on: boolean) => void;
}

export const useAiConsentStore = create<AiConsentState>((set) => ({
  sendEditor: false,
  sendOutcome: false,
  load: async () => {
    const saved = await getSettings([EDITOR_KEY, OUTCOME_KEY]).catch(() => ({}) as Record<string, string>);
    set({ sendEditor: saved[EDITOR_KEY] === "1", sendOutcome: saved[OUTCOME_KEY] === "1" });
  },
  setSendEditor: (sendEditor) => {
    set({ sendEditor });
    void setSetting(EDITOR_KEY, sendEditor ? "1" : "0").catch(() => {});
  },
  setSendOutcome: (sendOutcome) => {
    set({ sendOutcome });
    void setSetting(OUTCOME_KEY, sendOutcome ? "1" : "0").catch(() => {});
  },
}));
