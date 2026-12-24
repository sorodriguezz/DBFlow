import { useEffect } from "react";
import { Settings2 } from "lucide-react";
import { CLI_COMMAND } from "../../lib/aiEngine";
import { brandOf } from "../../lib/brandLogos";
import { dbErrorText } from "../../lib/db/dbErrors";
import type { AiConfig } from "../../lib/tauri/ai";
import { useAiSettingsStore } from "../../state/aiSettingsStore";
import { useInstalledModels, useOwnModelStore } from "../../state/ownModelStore";
import { useT } from "../../state/languageStore";
import { pushErrorToast } from "../../state/toastStore";
import { useUiStore } from "../../state/uiStore";
import { BrandLogo } from "../common/BrandLogo";
import { buttonClass } from "../common/Button";
import { Spinner } from "../common/Spinner";
import { EngineCard } from "./EngineCard";
import { engineConfig } from "./EngineMenu";
import { OwnModelCard, OwnModelOffer } from "./OwnModels";

/** What an assistant that is still off shows: the engines this computer already has, one press each. */
export function EnginePicker() {
  const t = useT();
  const { engines, detecting, detect, choose } = useAiSettingsStore();
  const own = useInstalledModels();
  const status = useOwnModelStore((s) => s.status);
  // The one that is coming, or the one to start with. The rest are in the settings.
  const offer = status?.models.find((model) => model.id === status.download?.id) ?? (own.length === 0 ? status?.models.find((model) => model.note === "recommended") : undefined);
  useEffect(() => {
    void detect();
    void useOwnModelStore.getState().load().catch(() => {});
  }, [detect]);
  const pick = (next: AiConfig) => void choose(next).catch((e) => pushErrorToast(dbErrorText(e)));

  return (
    <div className="flex shrink-0 flex-col gap-3 px-4">
      <div>
        <h3 className="text-title font-semibold leading-tight tracking-[-0.015em]">{t("ai.engine.title")}</h3>
        <p className="pt-1 text-note leading-relaxed text-[var(--cf-text-muted)]">{t("ai.engine.body")}</p>
      </div>
      <div role="radiogroup" aria-label={t("ai.engine.title")} className="flex flex-col gap-1.5">
        {own.map((model) => (
          <OwnModelCard key={model.id} model={model} current={false} onPick={() => pick({ provider: "own", model: model.id, base_url: "" })} />
        ))}
        {(engines ?? [])
          .filter((engine) => !engine.base_url || engine.models.length > 0)
          .map((engine) => (
            <EngineCard
              key={engine.name}
              mark={<BrandLogo brand={brandOf({ provider: engine.provider, model: "", base_url: engine.base_url }, engine.name)} terminal={!engine.base_url} size={18} />}
              name={engine.name}
              detail={engine.base_url ? t(engine.models.length === 1 ? "ai.engine.model" : "ai.engine.models", { n: engine.models.length }) : t("ai.engine.cliReady", { command: CLI_COMMAND[engine.provider] ?? "" })}
              badge={engine.base_url ? t("ai.engine.local") : undefined}
              current={false}
              onPick={() => pick(engineConfig(engine))}
            />
          ))}
      </div>
      {detecting && !engines && (
        <p className="flex items-center gap-2 text-body text-[var(--cf-text-muted)]">
          <Spinner size={13} />
          {t("ai.engine.looking")}
        </p>
      )}
      {offer && (
        <div className="flex flex-col gap-1.5">
          <p className="text-note leading-relaxed text-[var(--cf-text-muted)]">{t("ai.own.hint")}</p>
          <OwnModelOffer model={offer} main={(engines ?? []).length === 0} />
        </div>
      )}
      {status?.models.length === 0 && engines && !engines.some((engine) => engine.base_url) && <p className="text-note leading-relaxed text-[var(--cf-text-muted)]">{t("ai.engine.noServer")}</p>}
      <button type="button" onClick={() => useUiStore.getState().openSettings("assistant")} className={buttonClass({ variant: "ghost", className: "self-start" })}>
        <Settings2 size={13} />
        {t("ai.engine.settings")}
      </button>
    </div>
  );
}
