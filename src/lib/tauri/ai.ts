import { invoke } from "./invoke";

export type AiProvider = "off" | "anthropic" | "claude_cli" | "codex_cli" | "agy_cli" | "openai_compatible" | "own";

export interface AiConfig {
  provider: AiProvider;
  model: string;
  base_url: string;
}

export interface AiSettings {
  config: AiConfig;
  /** Whether a key is saved for the provider. The key itself never comes back. */
  has_key: boolean;
}

/** An engine found on this computer: a local model server that answers, or an assistant installed. */
export interface AiEngine {
  provider: AiProvider;
  name: string;
  /** Empty for a command. */
  base_url: string;
  models: string[];
}

/** A model that can be chosen: what it is asked for by, and what it is called. */
export interface AiModel {
  id: string;
  name: string;
}

/** A model the app can download and run by itself. */
export interface OwnModel {
  id: string;
  name: string;
  /** What it is chosen for. */
  note: "recommended" | "light" | "code" | "alternative";
  /** What downloading it takes now, with the program that runs it while that is not here either. */
  bytes: number;
  /** In use, in MB. */
  memory: number;
  installed: boolean;
}

export interface OwnModelDownload {
  id: string;
  done: number;
  total: number;
  /** All here, being checked. */
  checking: boolean;
}

export interface OwnModels {
  /** Empty where it can't run. */
  models: OwnModel[];
  download: OwnModelDownload | null;
}

export const aiOwnModels = () => invoke<OwnModels>("ai_own_models");
export const aiOwnBring = (id: string) => invoke<void>("ai_own_bring", { id });
export const aiOwnStop = () => invoke<void>("ai_own_stop");
export const aiOwnRemove = (id: string) => invoke<void>("ai_own_remove", { id });

export const aiSettingsGet = () => invoke<AiSettings>("ai_settings_get");
export const aiSettingsSet = (config: AiConfig) => invoke<void>("ai_settings_set", { config });
/** Saves the key in the system's credential store; empty deletes it. */
export const aiSetKey = (provider: AiProvider, key: string, sessionOnly = false) =>
  invoke<void>("ai_set_key", { provider, key, sessionOnly });
/** Looks for engines on this computer. Asks its own loopback address and nothing else. */
export const aiDetect = () => invoke<AiEngine[]>("ai_detect");
/** What the saved engine says it has: its program, its server or its API is asked. */
export const aiModels = () => invoke<AiModel[]>("ai_models");
export const aiTest = (runId: string) => invoke<string>("ai_test", { runId });
export const aiCancel = (runId: string) => invoke<void>("ai_cancel", { runId });
