import { useEffect, useRef, useState } from "react";
import { Power, RefreshCw, Server } from "lucide-react";
import { CLI_COMMAND, engineFor, reachOf } from "../../lib/aiEngine";
import { brandOf } from "../../lib/brandLogos";
import { dbErrorText, isCredentialStoreError } from "../../lib/db/dbErrors";
import { aiSetKey, aiSettingsSet, aiTest, type AiConfig, type AiProvider } from "../../lib/tauri/ai";
import { aiErrorText } from "../../state/aiRunStore";
import { PROVIDER_LABEL, useAiSettingsStore } from "../../state/aiSettingsStore";
import { confirmAction } from "../../state/confirmStore";
import { newRunId } from "../../state/dbStore";
import { useInstalledModels, useOwnModelStore } from "../../state/ownModelStore";
import { useT } from "../../state/languageStore";
import { pushErrorToast, pushSuccessToast } from "../../state/toastStore";
import { EngineCard } from "../ai/EngineCard";
import { engineConfig } from "../ai/EngineMenu";
import { ModelSelect } from "../ai/ModelSelect";
import { OwnModelCard, OwnModelOffer } from "../ai/OwnModels";
import { BrandLogo } from "../common/BrandLogo";
import { Button } from "../common/Button";
import { Field, Row } from "../common/Modal";
import { Spinner } from "../common/Spinner";

const CLIS: AiProvider[] = ["claude_cli", "codex_cli", "agy_cli"];

export function AssistantSettings() {
  const t = useT();
  const settings = useAiSettingsStore((s) => s.settings);
  const { load, engines, detecting, detect } = useAiSettingsStore();
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [key, setKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void load();
    void detect();
    void useOwnModelStore.getState().load().catch(() => {});
  }, [load, detect]);
  // Chosen from elsewhere too (a download that ends): it is followed, unless an address is half written.
  const saved = useRef("");
  useEffect(() => {
    if (!settings) return;
    const before = saved.current;
    saved.current = JSON.stringify(settings.config);
    setConfig((now) => (now && JSON.stringify(now) !== before ? now : settings.config));
  }, [settings]);
  const own = useInstalledModels();
  const status = useOwnModelStore((s) => s.status);
  if (!config || !settings) return null;

  const { provider } = config;
  const takesKey = provider === "anthropic" || (provider === "openai_compatible" && reachOf(config) === "cloud");
  const changed = JSON.stringify(config) !== JSON.stringify(settings.config);
  const patch = (change: Partial<AiConfig>) => {
    setConfig({ ...config, ...change });
    setAnswer(null);
  };

  const save = async (next = config) => {
    try {
      await aiSettingsSet(next);
      await load();
      return true;
    } catch (e) {
      pushErrorToast(dbErrorText(e));
      return false;
    }
  };
  const storeKey = async (value: string) => {
    try {
      await aiSetKey(provider, value);
    } catch (e) {
      if (!value || !isCredentialStoreError(e)) return pushErrorToast(dbErrorText(e));
      if (!(await confirmAction(t("settings.ai.keySession", { reason: dbErrorText(e) }), false, t("db.storeSessionOnly")))) return;
      await aiSetKey(provider, value, true).catch((error) => pushErrorToast(dbErrorText(error)));
    }
    setKey("");
    await load();
  };
  const test = async () => {
    if (changed && !(await save())) return;
    setTesting(true);
    setAnswer(null);
    try {
      setAnswer({ ok: true, text: t("settings.ai.testOk", { answer: (await aiTest(newRunId())).slice(0, 200) }) });
    } catch (e) {
      setAnswer({ ok: false, text: aiErrorText(e) });
    } finally {
      setTesting(false);
    }
  };

  const found = engines ? engineFor(config, engines) : undefined;
  const reach = reachOf(config);
  const pick = (next: AiConfig) => {
    patch(next);
    void save(next);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-title font-semibold tracking-[-0.01em]">{t("ai.engine.title")}</h2>
          <p className="pt-0.5 text-note leading-relaxed text-[var(--cf-text-muted)]">{t("ai.engine.body")}</p>
        </div>
        <Button disabled={detecting} onClick={() => void detect()}>
          {detecting ? <Spinner size={13} /> : <RefreshCw size={13} />}
          {t("ai.engine.again")}
        </Button>
      </div>

      <div role="radiogroup" aria-label={t("ai.engine.title")} className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
        {own.map((model) => (
          <OwnModelCard key={model.id} model={model} current={provider === "own" && config.model === model.id} onPick={() => pick({ provider: "own", model: model.id, base_url: "" })} />
        ))}
        {(engines ?? [])
          .filter((engine) => engine.base_url)
          .map((engine) => (
            <EngineCard
              key={engine.name}
              mark={<BrandLogo brand={brandOf({ provider: engine.provider, model: "", base_url: engine.base_url }, engine.name)} size={18} />}
              name={engine.name}
              detail={engine.models.length === 0 ? t("ai.engine.empty") : t(engine.models.length === 1 ? "ai.engine.model" : "ai.engine.models", { n: engine.models.length })}
              badge={t("ai.engine.local")}
              current={found === engine}
              disabled={engine.models.length === 0}
              onPick={() => pick(engineConfig(engine, config))}
            />
          ))}
        {CLIS.map((id) => {
          const installed = engines?.some((engine) => engine.provider === id);
          return (
            <EngineCard
              key={id}
              mark={<BrandLogo brand={brandOf({ provider: id, model: "", base_url: "" })} terminal size={18} />}
              name={t(PROVIDER_LABEL[id])}
              detail={installed ? t("ai.engine.cliReady", { command: CLI_COMMAND[id] ?? "" }) : t(engines ? "ai.engine.cliMissing" : "ai.engine.looking", { command: CLI_COMMAND[id] ?? "" })}
              current={provider === id}
              disabled={!installed && provider !== id}
              onPick={() => provider !== id && pick({ provider: id, model: "", base_url: "" })}
            />
          );
        })}
        <EngineCard mark={<BrandLogo brand="claude" size={18} />} name={t(PROVIDER_LABEL.anthropic)} detail={t("ai.engine.withKey")} current={provider === "anthropic"} onPick={() => provider !== "anthropic" && pick({ provider: "anthropic", model: "", base_url: "" })} />
        <EngineCard
          mark={provider === "openai_compatible" && !found && brandOf(config) ? <BrandLogo brand={brandOf(config)} size={18} /> : <Server size={18} className="shrink-0" aria-hidden />}
          name={t(PROVIDER_LABEL.openai_compatible)}
          detail={t("ai.engine.otherServer")}
          current={provider === "openai_compatible" && !found}
          onPick={() => (provider !== "openai_compatible" || found) && patch({ provider: "openai_compatible", model: "", base_url: "" })}
        />
        <EngineCard mark={<Power size={18} className="shrink-0" aria-hidden />} name={t("settings.ai.off")} detail={t("ai.engine.offDetail")} current={provider === "off"} onPick={() => pick({ provider: "off", model: "", base_url: "" })} />
      </div>
      {status?.models.length === 0 && engines && !engines.some((engine) => engine.base_url) && <p className="text-note leading-relaxed text-[var(--cf-text-muted)]">{t("ai.engine.noServer")}</p>}

      {provider === "openai_compatible" && !found && (
        <Row label={t("settings.ai.url")} hint={t("settings.ai.compatibleHint")} wide>
          <Field mono value={config.base_url} onChange={(base_url) => patch({ base_url })} placeholder="http://localhost:11434/v1" />
        </Row>
      )}
      {provider !== "off" && provider !== "own" && (
        <Row label={t("settings.ai.model")} wide>
          <ModelSelect config={config} before={async () => !changed || (await save())} onPick={(model) => pick({ ...config, model })} />
        </Row>
      )}
      {takesKey && (
        <Row label={t("settings.ai.key")} hint={changed ? undefined : t(settings.has_key ? "settings.ai.keySaved" : "settings.ai.keyNone")} wide>
          <span className="flex w-full items-center gap-2">
            <Field type="password" value={key} onChange={setKey} />
            {settings.has_key && !key ? (
              <Button variant="danger-ghost" onClick={() => void storeKey("")}>
                {t("settings.ai.keyDelete")}
              </Button>
            ) : (
              <Button disabled={!key} onClick={() => void storeKey(key)}>
                {t("settings.ai.keySave")}
              </Button>
            )}
          </span>
        </Row>
      )}
      {provider !== "off" && (
        <div className="flex items-center justify-end gap-2">
          {testing && <Spinner />}
          <Button disabled={testing} onClick={() => void test()}>
            {t("settings.ai.test")}
          </Button>
          {/* Everything else is saved as it is chosen; an address is only whole when it is finished. */}
          {provider === "openai_compatible" && !found && (
            <Button variant="primary" disabled={!changed} onClick={() => void save().then((ok) => ok && pushSuccessToast(t("settings.ai.saved")))}>
              {t("settings.ai.save")}
            </Button>
          )}
        </div>
      )}
      {answer && (
        <p role="status" className={`select-text whitespace-pre-wrap break-words text-body ${answer.ok ? "" : "text-[var(--cf-danger)]"}`}>
          {answer.text}
        </p>
      )}
      {provider !== "off" && <p className="text-note leading-relaxed text-[var(--cf-text-muted)]">{t(reach === "local" ? "ai.engine.privacyLocal" : "settings.ai.privacy")}</p>}
      {provider === "anthropic" && <p className="text-note leading-relaxed text-[var(--cf-text-muted)]">{t("settings.ai.retention")}</p>}
      {status && own.length < status.models.length && (
        <section className="flex flex-col gap-2">
          <div>
            <h3 className="text-body font-semibold">{t("ai.own.title")}</h3>
            <p className="pt-0.5 text-note leading-relaxed text-[var(--cf-text-muted)]">{t("ai.own.hint")}</p>
          </div>
          {status.models
            .filter((model) => !model.installed)
            .map((model) => (
              <OwnModelOffer key={model.id} model={model} />
            ))}
        </section>
      )}
    </div>
  );
}
