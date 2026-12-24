import { useCallback, useEffect, useRef, useState } from "react";
import { LogOut } from "lucide-react";
import type { DbConnectionConfig } from "../../types/database";
import { dbErrorText } from "../../lib/db/dbErrors";
import { dbEntraAccounts, dbEntraCancel, dbEntraSignIn, dbEntraSignOut } from "../../lib/tauri/dbCommands";
import { confirmAction } from "../../state/confirmStore";
import { useT } from "../../state/languageStore";
import { pushErrorToast, pushSuccessToast } from "../../state/toastStore";
import { BrandLogo } from "../common/BrandLogo";
import { buttonClass, iconButtonClass } from "../common/Button";
import { Select } from "../common/Select";
import { Spinner } from "../common/Spinner";
import { INPUT, Row } from "./dbChrome";

const ANOTHER = "\n another";

/**
 * Whose Microsoft account a connection signs in with. The signing in is Microsoft's own page, in the
 * browser; an account signed in once serves every connection.
 */
export function MicrosoftAccount({ config, patch }: { config: DbConnectionConfig; patch: (change: Partial<DbConnectionConfig>) => void }) {
  const t = useT();
  const { kind, tenant_id: tenant, entra_client_id: client, entra_account: account } = config;
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [waiting, setWaiting] = useState(false);

  const latest = useRef({ account, patch });
  latest.current = { account, patch };
  const load = useCallback(async () => {
    try {
      const all = (await dbEntraAccounts(client)).map((one) => one.username);
      setAccounts(all);
      // With a single one there is nothing to choose.
      if (all.length === 1 && !latest.current.account) latest.current.patch({ entra_account: all[0] });
    } catch (e) {
      setAccounts([]);
      pushErrorToast(dbErrorText(e));
    }
  }, [client]);
  useEffect(() => void load(), [load]);
  // Nobody is left to hear the answer once the form is gone.
  useEffect(() => () => void dbEntraCancel().catch(() => {}), []);

  const signIn = async () => {
    setWaiting(true);
    try {
      const { account: signed, saved } = await dbEntraSignIn(kind, tenant, client);
      patch({ entra_account: signed.username });
      if (!saved) pushSuccessToast(t("db.entra.sessionOnly"));
      await load();
    } catch (e) {
      if (!String(e).includes("was cancelled")) pushErrorToast(dbErrorText(e));
    } finally {
      setWaiting(false);
    }
  };
  const signOut = async () => {
    if (!(await confirmAction(t("db.entra.signOutConfirm", { account }), true, t("db.entra.signOut")))) return;
    try {
      await dbEntraSignOut(client, account);
      patch({ entra_account: "" });
      await load();
    } catch (e) {
      pushErrorToast(dbErrorText(e));
    }
  };

  const here = account === "" || (accounts?.some((one) => one.toLowerCase() === account.toLowerCase()) ?? true);
  const options = [
    ...(accounts ?? []).map((one) => ({ value: one, label: one })),
    ...(account && !accounts?.includes(account) ? [{ value: account, label: here ? account : t("db.entra.signedOut", { account }) }] : []),
  ];
  return (
    <>
      <Row label={t("db.entra.account")} hint={t("db.entra.accountHint")}>
        <div className="flex items-center gap-1.5">
          {waiting ? (
            <>
              <span role="status" className="flex min-w-0 flex-1 items-center gap-2 text-body text-[var(--cf-text-muted)]">
                <Spinner size={13} />
                {t("db.entra.waiting")}
              </span>
              <button type="button" onClick={() => void dbEntraCancel()} className={buttonClass({ variant: "ghost" })}>
                {t("db.cancel")}
              </button>
            </>
          ) : options.length === 0 || !here ? (
            <button type="button" data-cf-field="microsoft" disabled={accounts === null} onClick={() => void signIn()} className={buttonClass({ variant: "secondary" })}>
              <BrandLogo brand="microsoft" size={14} />
              {here ? t("db.entra.signIn") : t("db.entra.signInAs", { account })}
            </button>
          ) : (
            <>
              <div data-cf-field="microsoft" tabIndex={-1} className="min-w-0 flex-1 outline-none">
                <Select
                  value={account}
                  onChange={(next) => (next === ANOTHER ? void signIn() : patch({ entra_account: next }))}
                  options={[...options, { value: ANOTHER, label: t("db.entra.another") }]}
                  placeholder={t("db.entra.choose")}
                  ariaLabel={t("db.entra.account")}
                  size="field"
                />
              </div>
              {account && (
                <button type="button" title={t("db.entra.signOut")} aria-label={t("db.entra.signOut")} onClick={() => void signOut()} className={iconButtonClass()}>
                  <LogOut size={14} />
                </button>
              )}
            </>
          )}
        </div>
      </Row>
      <MicrosoftDirectory config={config} patch={patch} />
    </>
  );
}

/** Against which directory and as which application, for the few who have to say so. */
export function MicrosoftDirectory({ config, patch }: { config: DbConnectionConfig; patch: (change: Partial<DbConnectionConfig>) => void }) {
  const t = useT();
  const { tenant_id: tenant, entra_client_id: client } = config;
  const [more, setMore] = useState(tenant !== "" || client !== "");
  if (!more) {
    return (
      <button type="button" onClick={() => setMore(true)} className={buttonClass({ variant: "ghost", className: "self-start" })}>
        {t("db.entra.more")}
      </button>
    );
  }
  return (
    <>
      <Row label={t("db.tenantId")} hint={t("db.entra.tenantHint")}>
        <input value={tenant} onChange={(e) => patch({ tenant_id: e.target.value })} placeholder={t("db.entra.tenantAny")} spellCheck={false} autoComplete="off" className={INPUT} />
      </Row>
      <Row label={t("db.clientId")} hint={t("db.entra.clientHint")}>
        <input value={client} onChange={(e) => patch({ entra_client_id: e.target.value })} placeholder={t("db.entra.clientUsual")} spellCheck={false} autoComplete="off" className={INPUT} />
      </Row>
    </>
  );
}
