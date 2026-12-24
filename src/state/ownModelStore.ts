import { create } from "zustand";
import { aiOwnBring, aiOwnModels, aiOwnRemove, aiOwnStop, type OwnModel, type OwnModels } from "../lib/tauri/ai";
import { onOwnModelProgress } from "../lib/tauri/events";
import { isCancellation } from "./aiRunStore";
import { useAiSettingsStore } from "./aiSettingsStore";
import { confirmAction } from "./confirmStore";
import { translate, useLanguageStore } from "./languageStore";
import { pushErrorToast, pushSuccessToast } from "./toastStore";

/** The small models the app downloads and runs by itself. A download goes on wherever the user goes. */
interface OwnModelState {
  status: OwnModels | null;
  load: () => Promise<void>;
  bring: (model: OwnModel) => Promise<void>;
  stop: () => void;
  remove: (model: OwnModel) => Promise<void>;
}

const UNITS = ["KB", "MB", "GB"];

/** «2,7 GB», or only its number when what follows says the unit. */
export function weight(bytes: number, like = bytes, unit = true): string {
  const step = Math.min(UNITS.length, Math.max(1, Math.floor(Math.log10(Math.max(like, 1)) / 3)));
  const number = new Intl.NumberFormat(useLanguageStore.getState().language, { maximumFractionDigits: step === 3 ? 1 : 0 }).format(bytes / 1000 ** step);
  return unit ? `${number} ${UNITS[step - 1]}` : number;
}

let listening: Promise<unknown> | null = null;

export const useOwnModelStore = create<OwnModelState>((set, get) => ({
  status: null,

  load: async () => {
    listening ??= onOwnModelProgress((download) => set((s) => (s.status?.download ? { status: { ...s.status, download } } : s)));
    await listening;
    set({ status: await aiOwnModels() });
  },

  bring: async (model) => {
    const { status } = get();
    if (!status || status.download) return;
    set({ status: { ...status, download: { id: model.id, done: 0, total: model.bytes, checking: false } } });
    try {
      await aiOwnBring(model.id);
      // Whoever had somebody answering keeps them.
      const { settings, choose } = useAiSettingsStore.getState();
      if (!settings || settings.config.provider === "off") await choose({ provider: "own", model: model.id, base_url: "" });
      pushSuccessToast(translate("ai.own.ready", { name: model.name }));
    } catch (e) {
      if (!isCancellation(e)) pushErrorToast(String(e));
    } finally {
      await get().load().catch(() => {});
    }
  },

  stop: () => void aiOwnStop().catch(() => {}),

  remove: async (model) => {
    if (!(await confirmAction(translate("ai.own.removeConfirm", { name: model.name, size: weight(model.bytes) }), true, translate("db.delete")))) return;
    try {
      const { settings, choose } = useAiSettingsStore.getState();
      if (settings?.config.provider === "own" && settings.config.model === model.id) await choose({ provider: "off", model: "", base_url: "" });
      await aiOwnRemove(model.id);
    } catch (e) {
      pushErrorToast(String(e));
    } finally {
      await get().load().catch(() => {});
    }
  },
}));

const NONE: OwnModel[] = [];
/** The ones that are here: each can be picked to answer. */
export const useInstalledModels = (): OwnModel[] => {
  const models = useOwnModelStore((s) => s.status?.models ?? NONE);
  return models.filter((model) => model.installed);
};
