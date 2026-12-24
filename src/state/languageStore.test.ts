import { beforeEach, describe, expect, it, vi } from "vitest";

/** With nothing chosen the app speaks English, on any system, and a choice, once made, wins. */

let settings: Record<string, string> = {};
let locale = "en-US";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (name: string, args: Record<string, string>) => {
    if (name === "settings_all") return { ...settings };
    if (name === "settings_set") settings[args.key] = args.value;
    return null;
  },
}));

/** The store as a new window sees it: the settings are read once per window. */
async function start() {
  vi.resetModules();
  vi.stubGlobal("navigator", { language: locale });
  const { useLanguageStore } = await import("./languageStore");
  await useLanguageStore.getState().init();
  return useLanguageStore;
}

beforeEach(() => {
  settings = {};
});

describe("the first run", () => {
  it("is in English even on a system in Spanish, without recording it", async () => {
    locale = "es-CL";
    expect((await start()).getState().language).toBe("en");
    expect(settings.app_language).toBeUndefined();
  });

  it("keeps a choice", async () => {
    settings.app_language = "es";
    expect((await start()).getState().language).toBe("es");
  });

  it("remembers a change", async () => {
    locale = "es-CL";
    await (await start()).getState().setLanguage("es");
    expect((await start()).getState().language).toBe("es");
  });
});

describe("counts", () => {
  it("read right for one and for many, in both languages", async () => {
    const store = await start();
    const { translate } = await import("./languageStore");
    for (const language of ["es", "en"] as const) {
      await store.getState().setLanguage(language);
      const es = language === "es";
      expect(translate("db.rowsN", { n: "1" })).toBe(es ? "1 fila" : "1 row");
      expect(translate("db.rowsN", { n: "50.000" })).toBe(es ? "50.000 filas" : "50.000 rows");
      expect(translate("db.rowsOfTotal", { n: "0", total: "1" })).toBe(es ? "0 de 1 fila" : "0 of 1 row");
      expect(translate("db.deleteSelectedRows", { n: 3 })).toBe(es ? "Eliminar estas 3 filas" : "Delete these 3 rows");
      expect(translate("db.deleteSelectedRows", { n: 1 })).toBe(es ? "Eliminar esta fila" : "Delete this row");
    }
  });
  it("never say «(s)» for want of knowing", async () => {
    const [{ en }, { es }] = await Promise.all([import("../lib/i18n/en"), import("../lib/i18n/es")]);
    const lazy = [...Object.values(en), ...Object.values(es)].filter((text) => /\p{L}\((?:s|es|y\/ies)\)/u.test(text));
    expect(lazy).toEqual([]);
  });
});
