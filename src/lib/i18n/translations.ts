import { en } from "./en";

export type Language = "en" | "es";
export type TranslationKey = keyof typeof en;

/** Every language's dictionary. English is compiled in — it is the per-key fallback, so a lookup has
 *  to reach it at once — and the others load before the language flips (see `languageStore`). */
export const translations: { en: Readonly<Record<TranslationKey, string>>; es: Partial<Record<TranslationKey, string>> } = {
  en,
  es: {},
};

let esLoad: Promise<void> | null = null;

/** Makes `translations[language]` real. A failed load leaves the app in English. */
export function loadLanguage(language: Language): Promise<void> {
  if (language !== "es") return Promise.resolve();
  esLoad ??= import("./es")
    .then(({ es }) => {
      translations.es = es;
    })
    .catch(() => {});
  return esLoad;
}
