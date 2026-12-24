import { Monitor, Moon, Sun } from "lucide-react";
import { useT } from "../../state/languageStore";
import { useThemeStore } from "../../state/themeStore";
import type { ThemePreference } from "../../types/domain";
import { AccentPicker } from "./AccentPicker";
import { Segmented } from "./Segmented";

/** Light, dark or the system's. */
export function ModePicker({ layoutId }: { layoutId: string }) {
  const t = useT();
  const preference = useThemeStore((s) => s.preference);
  const setPreference = useThemeStore((s) => s.setPreference);
  return (
    <Segmented<ThemePreference>
      layoutId={layoutId}
      ariaLabel={t("settings.theme")}
      value={preference}
      onChange={setPreference}
      options={[
        { value: "light", icon: Sun, label: t("settings.theme.light") },
        { value: "dark", icon: Moon, label: t("settings.theme.dark") },
        { value: "system", icon: Monitor, label: t("settings.theme.system") },
      ]}
    />
  );
}

/** How the app looks, whole: its mode and its accent. */
export function LookPicker({ layoutId }: { layoutId: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3.5">
      <ModePicker layoutId={layoutId} />
      <AccentPicker />
    </div>
  );
}
