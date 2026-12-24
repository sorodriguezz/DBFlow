import { Download, Trash2, X } from "lucide-react";
import type { TranslationKey } from "../../lib/i18n/translations";
import { brandOfModel } from "../../lib/brandLogos";
import type { OwnModel } from "../../lib/tauri/ai";
import { useT } from "../../state/languageStore";
import { useOwnModelStore, weight } from "../../state/ownModelStore";
import { BrandLogo } from "../common/BrandLogo";
import { buttonClass, iconButtonClass } from "../common/Button";
import { EngineCard } from "./EngineCard";

const NOTE: Record<OwnModel["note"], TranslationKey> = {
  recommended: "ai.own.recommended",
  light: "ai.own.light",
  code: "ai.own.code",
  alternative: "ai.own.alternative",
};

/** A model the app offers and is not here yet: what it takes, and how it is coming. */
export function OwnModelOffer({ model, main = false }: { model: OwnModel; main?: boolean }) {
  const t = useT();
  const download = useOwnModelStore((s) => s.status?.download ?? null);
  const { bring, stop } = useOwnModelStore.getState();
  const coming = download?.id === model.id ? download : null;
  const done = coming ? Math.min(100, (coming.done / coming.total) * 100) : 0;
  return (
    <div className="rounded-xl px-3 py-2.5 shadow-[inset_0_0_0_1.5px_var(--cf-border)]">
      <div className="flex min-w-0 items-center gap-3">
        <BrandLogo brand={brandOfModel(model.id)} size={18} />
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-2 text-body">
            <span className="shrink-0 font-semibold">{model.name}</span>
            {!coming && <span className="min-w-0 truncate text-note text-[var(--cf-text-muted)]">{t(NOTE[model.note])}</span>}
          </p>
          <p role={coming ? "status" : undefined} className="truncate text-note tabular-nums text-[var(--cf-text-muted)]">
            {!coming
              ? t("ai.own.takes", { size: weight(model.bytes), memory: weight(model.memory * 1e6) })
              : coming.checking
                ? t("ai.own.checking")
                : t("ai.own.coming", { done: weight(coming.done, coming.total, false), total: weight(coming.total) })}
          </p>
        </div>
        {coming ? (
          <button type="button" title={t("ai.own.stop")} aria-label={t("ai.own.stop")} onClick={stop} className={iconButtonClass()}>
            <X size={14} />
          </button>
        ) : (
          <button type="button" disabled={download !== null} onClick={() => void bring(model)} className={buttonClass({ variant: main ? "primary" : "secondary" })}>
            <Download size={13} />
            {t("ai.own.bring")}
          </button>
        )}
      </div>
      {coming && (
        <div role="progressbar" aria-label={model.name} aria-valuenow={Math.round(done)} aria-valuemin={0} aria-valuemax={100} className="mb-0.5 mt-2 h-1 overflow-hidden rounded-full bg-[var(--cf-border-strong)]">
          <div className={`h-full bg-[var(--cf-accent-fill)] transition-[width] duration-200 ${coming.checking ? "animate-pulse" : ""}`} style={{ width: `${done}%` }} />
        </div>
      )}
    </div>
  );
}

/** One that is here, to be picked like any other engine, and the way to be rid of it. */
export function OwnModelCard({ model, current, onPick }: { model: OwnModel; current: boolean; onPick: () => void }) {
  const t = useT();
  const label = t("ai.own.remove", { name: model.name });
  return (
    <div className="relative grid min-w-0">
      <EngineCard mark={<BrandLogo brand={brandOfModel(model.id)} size={18} />} name={model.name} detail={`${t("ai.engine.local")} · ${weight(model.bytes)}`} className="pr-12" current={current} onPick={onPick} />
      <button
        type="button"
        title={label}
        aria-label={label}
        onClick={() => void useOwnModelStore.getState().remove(model)}
        className={`absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md opacity-70 hover:opacity-100 ${current ? "text-[var(--cf-tab-text)]" : "text-[var(--cf-text)] hover:bg-[var(--cf-hover)]"}`}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
}
