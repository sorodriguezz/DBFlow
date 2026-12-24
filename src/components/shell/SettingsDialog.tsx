import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeftRight, Info, Keyboard, Palette, Settings, MessageSquareCode, type LucideIcon } from "lucide-react";
import type { TranslationKey } from "../../lib/i18n/translations";
import { themesFor } from "../../lib/codeThemes";
import { appInfo, revealInFileManager, type AppInfo } from "../../lib/tauri/commands";
import { useLanguageStore, useT } from "../../state/languageStore";
import { useThemeStore } from "../../state/themeStore";
import { pushErrorToast } from "../../state/toastStore";
import { useUpdateStore } from "../../state/updateStore";
import { useUiStore, ZOOM_STEPS, type SettingsSection } from "../../state/uiStore";
import { AccentPicker } from "../common/AccentPicker";
import { ModePicker } from "../common/LookPicker";
import { Button } from "../common/Button";
import { Checkbox } from "../common/Checkbox";
import { Modal, Row } from "../common/Modal";
import { rowClass } from "../common/recipes";
import { Select } from "../common/Select";
import { Spinner } from "../common/Spinner";
import { UpdateButton } from "./UpdateButton";
import { AssistantSettings } from "./AssistantSettings";
import { ShortcutSettings } from "./ShortcutSettings";
import { TransferSettings } from "./TransferSettings";

const SECTIONS: { id: SettingsSection; icon: LucideIcon; label: TranslationKey }[] = [
  { id: "appearance", icon: Palette, label: "settings.appearance" },
  { id: "shortcuts", icon: Keyboard, label: "settings.shortcuts" },
  { id: "assistant", icon: MessageSquareCode, label: "settings.assistant" },
  { id: "transfer", icon: ArrowLeftRight, label: "settings.transfer" },
  { id: "about", icon: Info, label: "settings.about" },
];

const PANELS: Record<SettingsSection, () => ReactNode> = {
  appearance: Appearance,
  shortcuts: ShortcutSettings,
  assistant: AssistantSettings,
  transfer: TransferSettings,
  about: About,
};

export function SettingsDialog() {
  const t = useT();
  const section = useUiStore((s) => s.settings) ?? "appearance";
  const open = useUiStore((s) => s.openSettings);
  const close = useUiStore((s) => s.closeSettings);
  const Panel = PANELS[section];
  return (
    // A share of the window, so it grows and shrinks with it; on a small one it takes all but the margin.
    <Modal icon={Settings} title={t("app.settings")} width="max-w-[clamp(720px,72vw,1120px)]" height="h-[clamp(520px,80vh,860px)]" maxHeight="max-h-full" onClose={close}>
      <div className="@container flex min-h-0 flex-1">
        <nav aria-label={t("app.settings")} className="flex w-[clamp(180px,22%,230px)] shrink-0 flex-col gap-0.5 border-r border-[var(--cf-border)] p-2 @max-[600px]:w-auto">
          {SECTIONS.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" aria-current={id === section} aria-label={t(label)} onClick={() => open(id)} className={rowClass(id === section, "h-8")}>
              <Icon size={14} className="shrink-0 text-[var(--cf-text-muted)]" />
              <span className="truncate @max-[600px]:hidden">{t(label)}</span>
            </button>
          ))}
        </nav>
        <div className="@container min-w-0 flex-1 overflow-y-auto p-5">
          <Panel />
        </div>
      </div>
    </Modal>
  );
}

function Appearance() {
  const t = useT();
  const language = useLanguageStore((s) => s.language);
  const theme = useThemeStore();
  const zoom = useUiStore((s) => s.zoom);
  const setZoom = useUiStore((s) => s.setZoom);
  const themes = (mode: "light" | "dark") => themesFor(mode).map(({ id, name }) => ({ value: id, label: name }));
  return (
    <div className="flex flex-col gap-2">
      <Row label={t("settings.theme")} wide>
        <ModePicker layoutId="settings-theme" />
      </Row>
      <Row label={t("settings.accent")} hint={t("settings.accentHint")} wide>
        <AccentPicker />
      </Row>
      <Row label={t("settings.themeLight")}>
        <Select className="w-full" ariaLabel={t("settings.themeLight")} value={theme.lightThemeId} onChange={(id) => theme.setThemeId("light", id)} options={themes("light")} />
      </Row>
      <Row label={t("settings.themeDark")}>
        <Select className="w-full" ariaLabel={t("settings.themeDark")} value={theme.darkThemeId} onChange={(id) => theme.setThemeId("dark", id)} options={themes("dark")} />
      </Row>
      <Row label={t("settings.language")}>
        <Select
          className="w-full"
          ariaLabel={t("settings.language")}
          value={language}
          onChange={(next) => void useLanguageStore.getState().setLanguage(next as "en" | "es")}
          options={[
            { value: "es", label: "Español" },
            { value: "en", label: "English" },
          ]}
        />
      </Row>
      <Row label={t("settings.zoom")}>
        <Select
          className="w-full"
          ariaLabel={t("settings.zoom")}
          value={String(zoom)}
          onChange={(next) => setZoom(Number(next))}
          options={ZOOM_STEPS.map((step) => ({ value: String(step), label: `${Math.round(step * 100)} %` }))}
        />
      </Row>
    </div>
  );
}

/** Nothing in a build that can't replace itself. */
function Updates() {
  const t = useT();
  const { enabled, auto, version, checking, check, setAuto } = useUpdateStore();
  const [looked, setLooked] = useState(false);
  if (!enabled) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1" aria-live="polite">
          <p>{t("app.update.title")}</p>
          {(version || looked) && <p className="text-note text-[var(--cf-text-muted)]">{version ? t("app.update.found", { version }) : t("app.update.none")}</p>}
        </div>
        {version ? <UpdateButton /> : <Button disabled={checking} onClick={() => { setLooked(false); void check(false).then(setLooked); }}>{checking && <Spinner size={12} />}{t("app.update.check")}</Button>}
      </div>
      <label className="flex w-fit items-center gap-2">
        <Checkbox checked={auto} onChange={(on) => void setAuto(on).catch((e) => pushErrorToast(String(e)))} />
        {t("app.update.auto")}
      </label>
    </div>
  );
}

function About() {
  const t = useT();
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void appInfo().then(setInfo, () => {});
  }, []);
  if (!info) return null;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-title font-semibold">DBFlow</p>
        <p className="select-text text-note text-[var(--cf-text-muted)]">
          {t("settings.about.version", { version: info.version })} · {info.platform} {info.arch}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p>{t("settings.about.data")}</p>
          <p className="select-text break-words font-mono text-note text-[var(--cf-text-muted)]">
            {/* Broken after a folder, not in the middle of its name. */}
            {info.data_dir.split(/([^\\/]*[\\/])/).map((part, i) => part && <span key={i}>{part}<wbr /></span>)}
          </p>
        </div>
        <Button onClick={() => void revealInFileManager(info.data_dir).catch((e) => pushErrorToast(String(e)))}>{t("settings.about.show")}</Button>
      </div>
      <Updates />
    </div>
  );
}
