import { create } from "zustand";
import { getSettings, setSetting } from "../lib/tauri/commands";
import {
  applyGround,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  findTheme,
  GROUND,
  monacoThemeName,
} from "../lib/codeThemes";
import { applyAccent, parseAccent, type Accent } from "../lib/accent";
import type { ThemePreference } from "../types/domain";

const PREFERENCE_KEY = "theme_preference";
const DARK_KEY = "code_theme_dark";
const LIGHT_KEY = "code_theme_light";
const ACCENT_KEY = "accent";

interface ThemeState {
  preference: ThemePreference;
  resolved: "light" | "dark";
  accent: Accent;
  /** One code scheme per mode: a palette made for a dark background is unreadable on a light one. */
  darkThemeId: string;
  lightThemeId: string;
  /** The scheme in force as Monaco knows it — what every editor passes as `theme`. */
  monacoTheme: string;
  init: () => Promise<void>;
  setPreference: (preference: ThemePreference) => void;
  setThemeId: (mode: "light" | "dark", id: string) => void;
  setAccent: (accent: Accent) => void;
}

const systemDark = () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
const resolve = (preference: ThemePreference): "light" | "dark" =>
  preference === "system" ? (systemDark() ? "dark" : "light") : preference;

const persist = (key: string, value: string) => void setSetting(key, value).catch(() => {});

export const useThemeStore = create<ThemeState>((set, get) => {
  /** Paints the scheme the state asks for, and records what it was. */
  const paint = (change: Partial<ThemeState>) => {
    const next = { ...get(), ...change };
    const resolved = resolve(next.preference);
    const theme = findTheme(resolved === "dark" ? next.darkThemeId : next.lightThemeId, resolved);
    document.documentElement.dataset.theme = resolved;
    applyGround(resolved);
    applyAccent(next.accent, GROUND[resolved]);
    set({ ...change, resolved, monacoTheme: monacoThemeName(theme.id) });
  };

  return {
    preference: "system",
    accent: "neutral",
    resolved: resolve("system"),
    darkThemeId: DEFAULT_DARK_THEME,
    lightThemeId: DEFAULT_LIGHT_THEME,
    monacoTheme: monacoThemeName(resolve("system") === "dark" ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME),

    init: async () => {
      const stored = await getSettings([PREFERENCE_KEY, ACCENT_KEY, DARK_KEY, LIGHT_KEY]).catch(() => ({}) as Record<string, string>);
      const raw = stored[PREFERENCE_KEY];
      paint({
        preference: raw === "light" || raw === "dark" ? raw : "system",
        accent: parseAccent(stored[ACCENT_KEY]),
        darkThemeId: findTheme(stored[DARK_KEY] ?? DEFAULT_DARK_THEME, "dark").id,
        lightThemeId: findTheme(stored[LIGHT_KEY] ?? DEFAULT_LIGHT_THEME, "light").id,
      });
      window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => paint({}));
    },

    setPreference: (preference) => {
      paint({ preference });
      persist(PREFERENCE_KEY, preference);
    },

    setThemeId: (mode, id) => {
      paint(mode === "dark" ? { darkThemeId: id } : { lightThemeId: id });
      persist(mode === "dark" ? DARK_KEY : LIGHT_KEY, id);
    },

    setAccent: (accent) => {
      paint({ accent });
      persist(ACCENT_KEY, accent);
    },
  };
});
