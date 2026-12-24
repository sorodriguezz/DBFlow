import { beforeEach, describe, expect, it, vi } from "vitest";

const saved = vi.hoisted(() => ({ value: {} as Record<string, string>, fails: false }));
vi.mock("../lib/tauri/commands", () => ({
  getSettings: async () => {
    if (saved.fails) throw new Error("locked");
    return saved.value;
  },
  setSetting: async (key: string, value: string) => {
    saved.value[key] = value;
  },
}));

import { useAiConsentStore } from "./aiConsentStore";

describe("what the assistant may be sent", () => {
  beforeEach(() => {
    saved.value = {};
    saved.fails = false;
    useAiConsentStore.setState({ sendEditor: false, sendOutcome: false });
  });

  it("is nothing beyond the question until each one is turned on, and it is remembered", async () => {
    await useAiConsentStore.getState().load();
    expect(useAiConsentStore.getState()).toMatchObject({ sendEditor: false, sendOutcome: false });
    useAiConsentStore.getState().setSendEditor(true);
    expect(saved.value).toEqual({ ai_send_editor: "1" });
    useAiConsentStore.setState({ sendEditor: false });
    await useAiConsentStore.getState().load();
    expect(useAiConsentStore.getState()).toMatchObject({ sendEditor: true, sendOutcome: false });
  });

  it("falls back to sending nothing when the settings cannot be read", async () => {
    saved.fails = true;
    useAiConsentStore.setState({ sendEditor: true, sendOutcome: true });
    await useAiConsentStore.getState().load();
    expect(useAiConsentStore.getState()).toMatchObject({ sendEditor: false, sendOutcome: false });
  });
});
