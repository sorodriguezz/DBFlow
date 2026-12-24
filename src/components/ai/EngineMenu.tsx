import { useEffect } from "react";
import { Check, Cpu, Loader2, Power, Settings2 } from "lucide-react";
import { engineFor, reachOf } from "../../lib/aiEngine";
import { brandOf, brandOfModel, type Brand } from "../../lib/brandLogos";
import { dbErrorText } from "../../lib/db/dbErrors";
import type { AiConfig, AiEngine } from "../../lib/tauri/ai";
import { PROVIDER_LABEL, useAiSettingsStore } from "../../state/aiSettingsStore";
import { useInstalledModels, useOwnModelStore } from "../../state/ownModelStore";
import { useT } from "../../state/languageStore";
import { pushErrorToast } from "../../state/toastStore";
import { useUiStore } from "../../state/uiStore";
import { BrandLogo } from "../common/BrandLogo";
import { ContextMenu, type MenuItem } from "../common/ContextMenu";

/** What the assistant is running on. */
export function useEngine(): { config: AiConfig; name: string; brand: Brand | null; off: boolean; local: boolean } | null {
  const t = useT();
  const settings = useAiSettingsStore((s) => s.settings);
  const engines = useAiSettingsStore((s) => s.engines);
  const own = useInstalledModels();
  useEffect(() => void useOwnModelStore.getState().load().catch(() => {}), []);
  if (!settings) return null;
  const { config } = settings;
  const found = engines ? engineFor(config, engines) : undefined;
  return {
    config,
    name: found?.name ?? (config.provider === "own" ? own.find((model) => model.id === config.model)?.name : undefined) ?? t(PROVIDER_LABEL[config.provider]),
    brand: brandOf(config, found?.name),
    off: config.provider === "off",
    local: config.provider !== "off" && reachOf(config) === "local",
  };
}

/** What choosing an engine saves: the model it already had, or its first. */
export function engineConfig(engine: AiEngine, now?: AiConfig): AiConfig {
  const same = now !== undefined && engineFor(now, [engine]) !== undefined;
  const kept = same && (!engine.base_url || engine.models.includes(now.model)) ? now.model : "";
  return { provider: engine.provider, model: kept || (engine.models[0] ?? ""), base_url: engine.base_url };
}

/** The engines this computer has, one press each. Opening it is what looks for them. */
export function EngineMenu({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const t = useT();
  const { settings, engines, detecting, detect, choose } = useAiSettingsStore();
  useEffect(() => void detect(), [detect]);
  const config = settings?.config;
  const pick = (next: AiConfig) => void choose(next).catch((e) => pushErrorToast(dbErrorText(e)));

  const own = useInstalledModels();
  const mine: MenuItem[] = own.map((model) => ({
    label: model.name,
    leading: config?.provider === "own" && config.model === model.id ? undefined : <BrandLogo brand={brandOfModel(model.id)} size={14} />,
    icon: Check,
    onClick: () => pick({ provider: "own", model: model.id, base_url: "" }),
  }));
  const others: MenuItem[] = (engines ?? []).map((engine, at, all) => {
    const current = config !== undefined && engineFor(config, [engine]) !== undefined;
    const program = engine.base_url === "";
    const empty = !program && engine.models.length === 0;
    return {
      label: empty ? t("ai.engine.noModels", { name: engine.name }) : engine.name,
      leading: current ? undefined : <BrandLogo brand={brandOf({ provider: engine.provider, model: "", base_url: engine.base_url }, engine.name)} terminal={program} size={14} />,
      icon: Check,
      separated: at > 0 ? program && all[at - 1].base_url !== "" : mine.length > 0,
      disabled: empty,
      onClick: () => pick(engineConfig(engine, config)),
    };
  });
  const items = [...mine, ...others];
  if (items.length === 0) items.push({ label: t(detecting || engines === null ? "ai.engine.looking" : "ai.engine.none"), icon: detecting || engines === null ? Loader2 : Cpu, disabled: true, onClick: () => {} });
  if (config && config.provider !== "off") items.push({ label: t("ai.engine.turnOff"), icon: Power, separated: true, onClick: () => pick({ provider: "off", model: "", base_url: "" }) });
  items.push({ label: t("ai.engine.settings"), icon: Settings2, separated: config?.provider === "off", onClick: () => useUiStore.getState().openSettings("assistant") });

  return <ContextMenu x={anchor.left} y={anchor.bottom + 6} anchor={anchor} items={items} onClose={onClose} />;
}
