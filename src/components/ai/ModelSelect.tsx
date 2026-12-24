import { useRef } from "react";
import { CLI_COMMAND } from "../../lib/aiEngine";
import type { AiConfig } from "../../lib/tauri/ai";
import { aiErrorText } from "../../state/aiRunStore";
import { engineKey, useAiSettingsStore } from "../../state/aiSettingsStore";
import { useInstalledModels } from "../../state/ownModelStore";
import { useT } from "../../state/languageStore";
import { promptAction } from "../../state/promptStore";
import { pushErrorToast } from "../../state/toastStore";
import { Select } from "../common/Select";

const OTHER = "\n other";
const ASKING = "\n asking";

/** Which of its models an engine answers with. What it has is asked when the list is opened. */
export function ModelSelect({ config, bare = false, before, onPick }: { config: AiConfig; bare?: boolean; before?: () => Promise<boolean>; onPick: (model: string) => void }) {
  const t = useT();
  const { models, asking, engines, askModels, settings } = useAiSettingsStore();
  const trigger = useRef<HTMLElement | null>(null);
  const key = engineKey(config);
  const { provider, model, base_url } = config;
  const own = useInstalledModels();
  // A local server says its models when it is found, and the app knows its own.
  const found = provider === "own" ? own : provider === "openai_compatible" ? engines?.find((engine) => engine.base_url === base_url)?.models.map((id) => ({ id, name: id })) : undefined;
  const known = found ?? models[key];
  // Without its key the service would only answer that it needs one.
  const mute = provider === "anthropic" && !settings?.has_key;

  const look = async () => {
    if (known || mute) return;
    if (before && !(await before())) return;
    await askModels().catch((e) => pushErrorToast(aiErrorText(e)));
  };
  const pick = async (value: string) => {
    if (value !== OTHER) return onPick(value);
    if (!trigger.current) return;
    const typed = await promptAction(t("ai.model.name"), { anchor: trigger.current, confirmLabel: t("ai.model.use"), initial: model });
    if (typed) onPick(typed);
  };

  const options = [
    // A server has no model of its own to fall back on, nor has the app.
    ...(provider === "openai_compatible" || provider === "own" ? [] : [{ value: "", label: t("ai.model.own") }]),
    ...(known ?? []).map(({ id, name }) => ({ value: id, label: name })),
    // Written by hand, or picked before this launch.
    ...(model && !known?.some(({ id }) => id === model) ? [{ value: model, label: model }] : []),
    ...(asking === key ? [{ value: ASKING, label: t("ai.model.asking"), disabled: true }] : []),
    ...(provider === "own" ? [] : [{ value: OTHER, label: t("ai.model.other") }]),
  ];
  return (
    <Select
      ariaLabel={t("settings.ai.model")}
      value={model}
      onChange={(value) => void pick(value)}
      onOpen={() => void look()}
      options={options}
      placeholder={t("ai.model.choose")}
      triggerRef={(node) => (trigger.current = node)}
      bare={bare}
      className={bare ? "h-[22px] w-auto min-w-0 shrink rounded-md px-1.5 text-note text-[var(--cf-text-muted)] hover:bg-[var(--cf-hover)]" : ""}
    />
  );
}

/** Whether an engine is one of the programs the user installs and signs in to. */
export const isProgram = (config: Pick<AiConfig, "provider">) => CLI_COMMAND[config.provider] !== undefined;
