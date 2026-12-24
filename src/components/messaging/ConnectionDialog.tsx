/**
 * A broker connection: its kind, where it is, and how to sign in. The
 * password goes to the keychain and is never read back — an existing one shows as «saved».
 */
import { useEffect, useState } from "react";
import { Loader2, RadioTower } from "lucide-react";
import { Modal } from "../common/Modal";
import { buttonClass } from "../common/Button";
import { Checkbox } from "../common/Checkbox";
import { Select } from "../common/Select";
import { chipClass, fieldClass } from "../common/recipes";
import { factLabel, factValue } from "../../lib/messaging/facts";
import { useT } from "../../state/languageStore";
import { confirmAction } from "../../state/confirmStore";
import { dbErrorText, isCredentialStoreError } from "../../lib/db/dbErrors";
import { FileRow } from "../db/FileRow";
import { KINDS, KIND_LABEL, blankSpec, natsSignIn } from "../../lib/messaging/model";
import {
  messagingGetOverview,
  messagingHasSecret,
  messagingSaveConnection,
  messagingSetSecret,
  type MessagingConnection,
  type MessagingKind,
  type MessagingOverview,
} from "../../lib/tauri/messagingCommands";

const LABEL = "flex flex-col gap-1 text-note text-[var(--cf-text-muted)]";

export function ConnectionDialog({ workspaceId, existing, onClose, onSaved }: { workspaceId: string; existing: MessagingConnection | null; onClose: () => void; onSaved: (connection: MessagingConnection) => void }) {
  const t = useT();
  /** A new one has it from the first time it is saved: trying it again, or saving it after, is the same connection. */
  const [id, setId] = useState(existing?.id ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [kind, setKind] = useState<MessagingKind>(existing?.kind ?? "kafka");
  const [spec, setSpec] = useState({ ...blankSpec("kafka"), ...existing?.spec });
  const [secret, setSecret] = useState("");
  const [hasSecret, setHasSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState<MessagingOverview | null>(null);

  useEffect(() => {
    if (!existing) return;
    void messagingHasSecret(existing.id)
      .then(setHasSecret)
      .catch(() => setHasSecret(false));
  }, [existing]);

  const set = <K extends keyof typeof spec>(key: K, value: (typeof spec)[K]) => setSpec((current) => ({ ...current, [key]: value }));
  const pickKind = (next: MessagingKind) => {
    setKind(next);
    // A new connection starts where a local broker of that kind listens; an edited one keeps what it had.
    if (!existing) setSpec(blankSpec(next));
    setTried(null);
  };

  const save = async (thenTry: boolean) => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    setTried(null);
    try {
      const saved = await messagingSaveConnection({ id, workspaceId, name: name.trim(), kind, spec });
      setId(saved.id);
      // An empty box on a saved connection means «leave the password as it is».
      if (secret) {
        try {
          await messagingSetSecret(saved.id, secret);
        } catch (e) {
          if (!isCredentialStoreError(e)) throw e;
          const question = t("db.storeUnavailableSave", { name: saved.name, reason: dbErrorText(e) });
          if (await confirmAction(question, false, t("db.storeSessionOnly"))) await messagingSetSecret(saved.id, secret, true);
        }
      }
      setHasSecret(hasSecret || secret !== "");
      // Before trying it: it is saved whether it answers or not.
      onSaved(saved);
      if (thenTry) setTried(await messagingGetOverview(saved.id));
      else onClose();
    } catch (e) {
      setError(dbErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const kafkaLike = kind === "kafka" || kind === "eventhubs";
  const signIn = kind === "nats" ? natsSignIn(spec, hasSecret) : spec.sasl;
  const asksUser = kind === "kafka" ? spec.sasl !== "" : kind === "nats" ? signIn === "user" : kind === "rabbitmq";
  const asksSecret = kind === "kafka" ? spec.sasl !== "" : kind !== "nats" || ["user", "token", "nkey"].includes(signIn);
  const secretLabel = t(kind === "eventhubs" ? "messaging.conn.connectionString" : kind === "nats" && signIn === "token" ? "messaging.conn.token" : kind === "nats" && signIn === "nkey" ? "messaging.conn.nkeySeed" : "messaging.conn.password");
  const encrypted = ((kind === "kafka" || kind === "nats") && spec.tls) || (kind === "nats" && /^tls:/i.test(spec.url.trim())) || (kind === "rabbitmq" && /^https:/i.test(spec.url.trim()));

  return (
    <Modal
      icon={RadioTower}
      title={existing ? t("messaging.conn.edit") : t("messaging.conn.new")}
      subtitle={t("messaging.conn.subtitle")}
      width="max-w-xl"
      busy={busy}
      dismissOnBackdrop={false}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={() => void save(true)} disabled={busy || !name.trim()} className={`mr-auto ${buttonClass({ variant: "ghost", size: "sm" })}`}>
            {busy && <Loader2 size={13} className="animate-spin" />}
            {t("messaging.conn.test")}
          </button>
          <button type="button" onClick={onClose} className={buttonClass({ variant: "ghost", size: "sm" })}>
            {t("common.cancel")}
          </button>
          <button type="button" onClick={() => void save(false)} disabled={busy || !name.trim()} className={buttonClass({ variant: "primary", size: "sm" })}>
            {t("common.save")}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <div className="grid grid-cols-[1fr_180px] gap-3">
          <label className={LABEL}>
            {t("messaging.conn.name")}
            <input className={fieldClass({ className: "w-full" })} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("messaging.conn.namePlaceholder")} autoFocus />
          </label>
          <label className={LABEL}>
            {t("messaging.conn.kind")}
            <Select value={kind} onChange={(value) => pickKind(value as MessagingKind)} options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} ariaLabel={t("messaging.conn.kind")} />
          </label>
        </div>

        {kafkaLike ? (
          <label className={LABEL}>
            {kind === "eventhubs" ? t("messaging.conn.namespace") : t("messaging.conn.brokers")}
            <input
              className={fieldClass({ className: "w-full font-mono" })}
              value={spec.brokers}
              onChange={(e) => set("brokers", e.target.value)}
              placeholder={kind === "eventhubs" ? "name.servicebus.windows.net:9093" : "localhost:9092, broker-2:9092"}
              spellCheck={false}
            />
            {kind === "eventhubs" && <span className="text-meta text-[var(--cf-text-faint)]">{t("messaging.conn.namespaceHint")}</span>}
          </label>
        ) : (
          <label className={LABEL}>
            {kind === "rabbitmq" ? t("messaging.conn.managementUrl") : t("messaging.conn.natsUrl")}
            <input className={fieldClass({ className: "w-full font-mono" })} value={spec.url} onChange={(e) => set("url", e.target.value)} placeholder={kind === "rabbitmq" ? "http://localhost:15672" : "nats://localhost:4222"} spellCheck={false} />
            {kind === "rabbitmq" && <span className="text-meta text-[var(--cf-text-faint)]">{t("messaging.conn.managementHint")}</span>}
          </label>
        )}

        {(kind === "kafka" || kind === "nats") && (
          <div className="grid grid-cols-[1fr_auto] items-end gap-3">
            <label className={LABEL}>
              {t(kind === "kafka" ? "messaging.conn.sasl" : "db.authMethod")}
              <Select
                value={signIn}
                onChange={(value) => set("sasl", value)}
                options={
                  kind === "kafka"
                    ? [
                        { value: "", label: t("messaging.conn.saslNone") },
                        { value: "plain", label: "PLAIN" },
                        { value: "scramSha256", label: "SCRAM-SHA-256" },
                        { value: "scramSha512", label: "SCRAM-SHA-512" },
                      ]
                    : [
                        { value: "none", label: t("messaging.conn.saslNone") },
                        { value: "user", label: t("db.authPassword") },
                        { value: "token", label: t("messaging.conn.token") },
                        { value: "creds", label: t("messaging.conn.creds") },
                        { value: "nkey", label: "NKey" },
                      ]
                }
                ariaLabel={t(kind === "kafka" ? "messaging.conn.sasl" : "db.authMethod")}
              />
            </label>
            <label className="flex h-[30px] items-center gap-2 text-note text-[var(--cf-text)]">
              <Checkbox checked={spec.tls} onChange={(checked) => set("tls", checked)} />
              TLS
            </label>
          </div>
        )}
        {kind === "nats" && signIn === "creds" && (
          <FileRow label={t("messaging.conn.creds")} value={spec.credsFile} onChange={(path) => set("credsFile", path)} />
        )}

        {(asksUser || asksSecret) && (
        <div className={`grid gap-3 ${asksUser && asksSecret ? "grid-cols-2" : "grid-cols-1"}`}>
          {asksUser && (
            <label className={LABEL}>
              {t("messaging.conn.user")}
              <input className={fieldClass({ className: "w-full" })} value={spec.user} onChange={(e) => set("user", e.target.value)} spellCheck={false} autoComplete="off" />
            </label>
          )}
          {asksSecret && (
            <label className={LABEL}>
              {secretLabel}
              <input
                type="password"
                className={fieldClass({ className: "w-full" })}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={hasSecret ? t("messaging.conn.secretSaved") : ""}
                autoComplete="new-password"
              />
            </label>
          )}
        </div>
        )}
        {encrypted && (
          <>
            <FileRow label={t("db.sslCa")} hint={t("messaging.conn.caHint")} value={spec.caFile} onChange={(path) => set("caFile", path)} />
            {kind !== "rabbitmq" && (
              <div className="grid grid-cols-2 gap-3">
                <FileRow label={t("db.sslCert")} value={spec.certFile} onChange={(path) => set("certFile", path)} />
                <FileRow label={t("db.sslKey")} value={spec.keyFile} onChange={(path) => set("keyFile", path)} />
              </div>
            )}
          </>
        )}
        {kind === "rabbitmq" && (
          <label className={LABEL}>
            {t("messaging.conn.vhost")}
            <input className={fieldClass({ className: "w-[180px] font-mono" })} value={spec.vhost} onChange={(e) => set("vhost", e.target.value)} placeholder="/" spellCheck={false} />
          </label>
        )}

        {error && (
          <p role="alert" className="whitespace-pre-wrap rounded-md border border-[color-mix(in_oklab,var(--cf-danger)_40%,transparent)] px-2.5 py-2 text-note text-[var(--cf-danger)]">
            {error}
          </p>
        )}
        {tried && (
          <div className="rounded-md border border-[var(--cf-border)] px-2.5 py-2 text-note text-[var(--cf-text-muted)]" data-testid="messaging-tried">
            <span className={chipClass("ok")}>{t("messaging.conn.works")}</span> <span className="font-medium text-[var(--cf-text)]">{tried.product}</span>
            <span className="ml-2">{tried.facts.filter(([, value]) => value).map(([fact, value]) => `${factLabel(t, fact)} ${factValue(fact, value)}`).join(" · ")}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
