import { create } from "zustand";
import { leaveApp } from "../lib/leaving";
import { appInfo, getSetting, setSetting, updateCheck, updateDownload, updateInstall } from "../lib/tauri/commands";
import { onUpdateProgress } from "../lib/tauri/events";
import { confirmAction } from "./confirmStore";
import { translate } from "./languageStore";
import { pushErrorToast } from "./toastStore";

const KEY = "updates_auto";
/** The window comes first. */
const SETTLE = 5_000;
const EVERY = 6 * 3_600_000;

/** What `updates.rs` says, in the user's language. */
const SAID = [
  ["There is no published version", "app.update.unpublished"],
  ["The releases could not be reached", "app.update.unreachable"],
  ["The download is not signed", "app.update.unsigned"],
] as const;
const errorText = (error: unknown) => {
  const known = SAID.find(([start]) => String(error).startsWith(start));
  return known ? translate(known[1]) : String(error);
};

interface UpdateState {
  /** This build can replace itself. */
  enabled: boolean;
  /** It looks by itself, on opening and every six hours. */
  auto: boolean;
  /** The newer version that was found. */
  version: string | null;
  checking: boolean;
  /** How much of it is here, from 0 to 1, while it is being installed. */
  done: number | null;
  setAuto: (auto: boolean) => Promise<void>;
  /** Quietly: nobody asked, so nobody is told that it could not. Says whether it could. */
  check: (quiet: boolean) => Promise<boolean>;
  install: () => Promise<void>;
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  enabled: false,
  auto: false,
  version: null,
  checking: false,
  done: null,

  setAuto: async (auto) => {
    await setSetting(KEY, auto ? "on" : "off");
    set({ auto });
  },

  check: async (quiet) => {
    if (!get().enabled || get().checking || get().done !== null) return false;
    set({ checking: true });
    try {
      set({ version: await updateCheck() });
      return true;
    } catch (e) {
      if (!quiet) pushErrorToast(errorText(e));
      return false;
    } finally {
      set({ checking: false });
    }
  },

  install: async () => {
    const { version, done } = get();
    if (!version || done !== null) return;
    if (!(await confirmAction(translate("app.update.confirm", { version }), false, translate("app.update.go")))) return;
    set({ done: 0 });
    const listening = await onUpdateProgress((progress) => set({ done: progress.total ? progress.done / progress.total : 0 }));
    try {
      await updateDownload();
      set({ done: 1 });
      // Asked now, not before: work went on while it was coming.
      if (await leaveApp()) await updateInstall();
    } catch (e) {
      pushErrorToast(errorText(e));
    } finally {
      listening();
      set({ done: null });
    }
  },
}));

/** Looks for a newer version now and then, if this build can install it and the user lets it. */
export function startUpdates(): () => void {
  const look = () => {
    if (useUpdateStore.getState().auto) void useUpdateStore.getState().check(true);
  };
  let first: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  // Counted from when it is known whether to look: before that the first look would be skipped, and the next
  // one is hours away.
  void Promise.all([appInfo(), getSetting(KEY)])
    .then(([info, auto]) => {
      useUpdateStore.setState({ enabled: info.updates, auto: auto !== "off" });
      if (!stopped) first = setTimeout(look, SETTLE);
    })
    .catch(() => {});
  const every = setInterval(look, EVERY);
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(every);
  };
}
