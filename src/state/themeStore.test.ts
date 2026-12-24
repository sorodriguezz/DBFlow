import { expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: async (name: string) => (name === "settings_all" ? {} : null) }));

/** A first run: the system's mode, and an accent that is black on light and white on dark. */
it.each([
  [false, "light", "#0a0a0a"],
  [true, "dark", "#f5f5f5"],
])("follows the system (dark: %s) with a neutral accent", async (dark, mode, accent) => {
  vi.resetModules();
  const painted: Record<string, string> = {};
  const style = { setProperty: (name: string, value: string) => void (painted[name] = value), removeProperty: (name: string) => void delete painted[name] };
  vi.stubGlobal("document", { documentElement: { dataset: {}, style } });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: dark, addEventListener: () => {} }) });
  const { useThemeStore } = await import("./themeStore");
  await useThemeStore.getState().init();
  expect(useThemeStore.getState()).toMatchObject({ preference: "system", accent: "neutral", resolved: mode });
  expect(painted["--cf-accent"]).toBe(accent);
});
