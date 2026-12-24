import { create } from "zustand";
import { aiDetect, aiModels, aiSettingsGet, aiSettingsSet, type AiConfig, type AiEngine, type AiModel, type AiProvider, type AiSettings } from "../lib/tauri/ai";
import type { TranslationKey } from "../lib/i18n/translations";

/** Which engine and model the assistant uses, and which ones this computer has. */
interface AiSettingsState {
  settings: AiSettings | null;
  /** `null` until something asks: nothing is looked for at startup. */
  engines: AiEngine[] | null;
  detecting: boolean;
  /** What each engine has said it has ([`engineKey`]), asked once per launch and only when its list is opened. */
  models: Record<string, AiModel[]>;
  /** The engine being asked. */
  asking: string | null;
  load: () => Promise<void>;
  detect: () => Promise<void>;
  /** Asks the saved engine which models it has, unless it already said. */
  askModels: () => Promise<void>;
  /** Saves a choice and reads it back. */
  choose: (config: AiConfig) => Promise<void>;
}

export const useAiSettingsStore = create<AiSettingsState>((set, get) => ({
  settings: null,
  engines: null,
  detecting: false,
  models: {},
  asking: null,
  load: async () => {
    const settings = await aiSettingsGet().catch(() => null);
    if (settings) set({ settings });
  },
  detect: async () => {
    if (get().detecting) return;
    set({ detecting: true });
    const engines = await aiDetect().catch(() => []);
    // Looking again is also asking again: a model may have been downloaded.
    set({ engines, detecting: false, models: {} });
  },
  askModels: async () => {
    const config = get().settings?.config;
    if (!config) return;
    const key = engineKey(config);
    if (get().models[key] || get().asking === key) return;
    set({ asking: key });
    try {
      const all = await aiModels();
      set((s) => ({ models: { ...s.models, [key]: all } }));
    } finally {
      set((s) => (s.asking === key ? { asking: null } : {}));
    }
  },
  choose: async (config) => {
    await aiSettingsSet(config);
    await get().load();
  },
}));

/** An engine, whatever its model. */
export const engineKey = (config: AiConfig) => `${config.provider} ${config.base_url.trim().replace(/\/+$/, "")}`;

export const PROVIDER_LABEL: Record<AiProvider, TranslationKey> = {
  off: "settings.ai.off",
  anthropic: "settings.ai.anthropic",
  claude_cli: "settings.ai.claudeCli",
  codex_cli: "settings.ai.codexCli",
  agy_cli: "settings.ai.agyCli",
  openai_compatible: "settings.ai.compatible",
  own: "settings.ai.own",
};
