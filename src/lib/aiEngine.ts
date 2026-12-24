import type { AiConfig, AiEngine, AiProvider } from "./tauri/ai";

/** Where a question goes: nowhere but this computer, or to a service. */
export type AiReach = "local" | "cloud";

const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1\])$/i;

/**
 * Whether the engine answers without anything leaving this computer. One the app runs does, and a server
 * on the loopback address — and not for a model it merely forwards: Ollama lists hosted ones as `…-cloud`.
 */
export function reachOf(config: Pick<AiConfig, "provider" | "model" | "base_url">): AiReach {
  if (config.provider === "own") return "local";
  if (config.provider !== "openai_compatible" || /[-:]cloud$/i.test(config.model)) return "cloud";
  if (!config.base_url.trim()) return "local";
  try {
    return LOOPBACK.test(new URL(config.base_url).hostname) ? "local" : "cloud";
  } catch {
    return "cloud";
  }
}

export const CLI_COMMAND: Partial<Record<AiProvider, string>> = {
  claude_cli: "claude",
  codex_cli: "codex",
  agy_cli: "agy",
};

/** The engine found on this computer that a configuration points at. */
export function engineFor(config: AiConfig, engines: AiEngine[]): AiEngine | undefined {
  return engines.find(
    (engine) => engine.provider === config.provider && (!engine.base_url || engine.base_url === config.base_url.replace("localhost", "127.0.0.1").replace(/\/+$/, "")),
  );
}
