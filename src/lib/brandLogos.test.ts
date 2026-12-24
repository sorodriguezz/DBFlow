import { describe, expect, it } from "vitest";
import { BRAND_LOGOS, brandOf, brandOfModel } from "./brandLogos";
import type { AiProvider } from "./tauri/ai";

describe("whose mark goes with an answer", () => {
  it.each([
    ["qwen2.5-coder:3b", "qwen"],
    ["llama3.2", "meta"],
    ["deepseek-r1:8b-llama-distill-q4_K_M", "deepseek"],
    ["mistral-nemo", "mistral"],
    ["mixtral:8x7b", "mistral"],
    ["codestral", "mistral"],
    ["gemma3:4b", "gemini"],
    ["gpt-oss:20b", "openai"],
    ["phi4-mini", "microsoft"],
    ["lmstudio-community/Phi-3.5-mini", "microsoft"],
    ["dolphin-x", null],
  ])("%s", (model, brand) => expect(brandOfModel(model)).toBe(brand));

  it("falls back on the server", () => {
    expect(brandOfModel("mio", "Ollama")).toBe("ollama");
    expect(brandOfModel("mio", "Jan")).toBeNull();
  });

  it("knows the programs, and a service by its address", () => {
    const of = (provider: AiProvider, base_url = "", model = "") => brandOf({ provider, base_url, model });
    expect((["anthropic", "claude_cli", "codex_cli", "agy_cli", "off"] as const).map((one) => of(one))).toEqual(["claude", "claude", "openai", "antigravity", null]);
    expect(of("openai_compatible", "https://api.openai.com/v1", "x")).toBe("openai");
    expect(of("openai_compatible", "https://openai.com.evil.example/v1", "x")).toBeNull();
    expect(of("openai_compatible", "http://localhost:1234/v1", "qwen3:8b")).toBe("qwen");
  });

  it("draws with nothing but shapes", () => {
    for (const { body } of Object.values(BRAND_LOGOS)) expect(body).not.toMatch(/<(script|image|foreignObject)|href="(?!#)|\bon\w+=|https?:/i);
  });
});
