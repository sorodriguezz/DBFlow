import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { dbErrorText } from "../../lib/db/dbErrors";
import { useAiSettingsStore } from "../../state/aiSettingsStore";
import { useT } from "../../state/languageStore";
import { pushErrorToast } from "../../state/toastStore";
import { BrandLogo } from "../common/BrandLogo";
import { EngineMenu, useEngine } from "./EngineMenu";
import { isProgram, ModelSelect } from "./ModelSelect";

/** Who answers and with which of its models: each changed by pressing it. */
export function AiProviderChip() {
  const t = useT();
  const engine = useEngine();
  const choose = useAiSettingsStore((s) => s.choose);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  useEffect(() => void useAiSettingsStore.getState().load(), []);
  if (!engine) return null;
  const { config, name, brand, off, local } = engine;
  return (
    <span className="flex min-w-0 items-center">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={off ? undefined : name}
        onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
        title={off ? t("db.ai.configure") : `${name}\n${t(local ? "ai.engine.localHint" : "ai.engine.cloudHint")}`}
        className="flex h-[22px] shrink-0 items-center gap-1 rounded-md px-1.5 text-note text-[var(--cf-text-muted)] hover:bg-[var(--cf-hover)] hover:text-[var(--cf-text)]"
      >
        {off ? t("ai.engine.choose") : <BrandLogo brand={brand} terminal={isProgram(config)} size={14} />}
        <ChevronDown size={11} className="shrink-0" aria-hidden />
      </button>
      {!off && <ModelSelect bare config={config} onPick={(model) => void choose({ ...config, model }).catch((e) => pushErrorToast(dbErrorText(e)))} />}
      {anchor && <EngineMenu anchor={anchor} onClose={() => setAnchor(null)} />}
    </span>
  );
}
