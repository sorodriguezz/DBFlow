import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { dbErrorText } from "../../lib/db/dbErrors";
import { dbSetPassword } from "../../lib/tauri/dbCommands";
import { messagingSetSecret } from "../../lib/tauri/messagingCommands";
import { useCredentialStore } from "../../state/credentialStore";
import { useDbStore } from "../../state/dbStore";
import { useT } from "../../state/languageStore";
import { Field, GhostButton, Modal } from "../common/Modal";
import { buttonClass } from "../common/Button";

/** Asks for a password the credential store couldn't give, for this session only. */
export function SessionPasswordDialog() {
  const t = useT();
  const prompt = useCredentialStore((s) => s.prompt);
  const close = useCredentialStore((s) => s.close);
  const name = useDbStore((s) => s.connections.find((c) => c.id === prompt?.connectionId)?.name);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setPassword("");
    setError("");
  }, [prompt]);

  if (!prompt) return null;
  const submit = async () => {
    try {
      if (prompt.messaging) await messagingSetSecret(prompt.connectionId, password, true);
      else await dbSetPassword(prompt.connectionId, password, true);
    } catch (e) {
      setError(dbErrorText(e));
      return;
    }
    close();
    prompt.retry();
  };

  return (
    <Modal
      icon={KeyRound}
      title={t("db.sessionPasswordTitle")}
      subtitle={name}
      width="max-w-md"
      raised
      dismissOnBackdrop={false}
      onClose={close}
      footer={
        <div className="flex w-full justify-end gap-2">
          <GhostButton onClick={close}>{t("common.cancel")}</GhostButton>
          <button type="submit" form="session-password" className={buttonClass({ variant: "primary" })}>
            {t("db.sessionPasswordUse")}
          </button>
        </div>
      }
    >
      <form
        id="session-password"
        className="flex flex-col gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-body leading-snug text-[var(--cf-text-muted)]">{error || dbErrorText(prompt.reason)}</p>
        <Field type="password" value={password} onChange={setPassword} placeholder={t("db.password")} />
        <p className="text-note text-[var(--cf-text-muted)]">{t("db.sessionPasswordHint")}</p>
      </form>
    </Modal>
  );
}
