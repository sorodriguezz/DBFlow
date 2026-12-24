import { describe, expect, it } from "vitest";
import { engineFor, reachOf } from "./aiEngine";
import type { AiProvider } from "./tauri/ai";

const at = (base_url: string, model = "qwen", provider: AiProvider = "openai_compatible") => reachOf({ provider, model, base_url });

describe("where an engine's questions go", () => {
  it("calls local only what answers on this computer", () => {
    expect(at("http://127.0.0.1:11434/v1")).toBe("local");
    expect(at("http://localhost:1234/v1")).toBe("local");
    expect(at("http://[::1]:8080/v1")).toBe("local");
    expect(at("")).toBe("local");
    expect(at("https://api.example.com/v1")).toBe("cloud");
    expect(at("http://localhost.example.com/v1")).toBe("cloud");
    expect(at("http://192.168.1.20:11434/v1")).toBe("cloud");
    expect(at("nonsense")).toBe("cloud");
    expect(at("", "qwen3.5-4b", "own")).toBe("local");
  });

  it("does not call local a hosted model behind a local server, nor a command", () => {
    expect(at("http://127.0.0.1:11434/v1", "gpt-oss:120b-cloud")).toBe("cloud");
    expect(at("", "", "claude_cli")).toBe("cloud");
  });

  it("finds the engine a configuration points at", () => {
    const ollama = { provider: "openai_compatible" as const, name: "Ollama", base_url: "http://127.0.0.1:11434/v1", models: ["a"] };
    expect(engineFor({ provider: "openai_compatible", model: "a", base_url: "http://localhost:11434/v1/" }, [ollama])).toBe(ollama);
    expect(engineFor({ provider: "openai_compatible", model: "a", base_url: "http://127.0.0.1:1234/v1" }, [ollama])).toBeUndefined();
  });
});
