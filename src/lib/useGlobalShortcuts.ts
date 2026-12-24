import { useEffect } from "react";
import { buildBindingTable, cancelShortcutSequence, createShortcutDispatcher, type ActiveBinding } from "./shortcutDispatcher";
import { watchModifierKeys } from "./keys";
import { watchPointer } from "./shortcutScopes";
import { useShortcutsStore } from "../state/shortcutsStore";

/** Listens for every command's keys while the window lives. */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    let overrides = useShortcutsStore.getState().overrides;
    let table: ActiveBinding[] = buildBindingTable(overrides);
    const dispatcher = createShortcutDispatcher(() => {
      const now = useShortcutsStore.getState().overrides;
      if (now !== overrides) table = buildBindingTable((overrides = now));
      return table;
    });
    // While Settings is recording new keys they belong to the recorder.
    const unless = (handle: (event: KeyboardEvent) => void) => (event: KeyboardEvent) => {
      if (useShortcutsStore.getState().recordingId === null) handle(event);
    };
    const capture = unless(dispatcher.capture);
    const bubble = unless(dispatcher.bubble);
    window.addEventListener("keydown", capture, true);
    window.addEventListener("keydown", bubble);
    window.addEventListener("pointerdown", cancelShortcutSequence, true);
    window.addEventListener("blur", cancelShortcutSequence);
    const stops = [watchModifierKeys(window), watchPointer(window)];
    return () => {
      window.removeEventListener("keydown", capture, true);
      window.removeEventListener("keydown", bubble);
      window.removeEventListener("pointerdown", cancelShortcutSequence, true);
      window.removeEventListener("blur", cancelShortcutSequence);
      stops.forEach((stop) => stop());
    };
  }, []);
}
