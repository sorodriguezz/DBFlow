import { useRef, useState } from "react";
import { driverFileVersion, type DriverDef } from "../../lib/db/drivers";
import { dbErrorText } from "../../lib/db/dbErrors";
import { dbDriverPinVersion, dbDriverVersions } from "../../lib/tauri/dbCommands";
import { useT } from "../../state/languageStore";
import { promptAction } from "../../state/promptStore";
import { pushErrorToast } from "../../state/toastStore";
import type { DbDriverSettings } from "../../types/database";
import { Select } from "../common/Select";
import { Row } from "./dbChrome";

const OTHER = "\n other";
const ASKING = "\n asking";

/** What each driver's repository answered, for as long as the app is open. */
const listed = new Map<string, string[]>();

/** Which version of a driver is used. The catalogue's own needs no asking; the rest are looked up when
 *  the list is opened, and the one picked is pinned by the hash its repository publishes. */
export function DriverVersion({ usual, draft, onChange }: { usual: DriverDef; draft: DbDriverSettings; onChange: (change: Partial<DbDriverSettings>) => void }) {
  const t = useT();
  const trigger = useRef<HTMLElement | null>(null);
  const [versions, setVersions] = useState(listed.get(usual.id));
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const own = driverFileVersion(usual.files![0]);
  const chosen = picking ?? (draft.version || own);

  const look = async () => {
    if (versions || asking) return;
    setAsking(true);
    try {
      const answer = await dbDriverVersions(usual.id);
      listed.set(usual.id, answer);
      setVersions(answer);
    } catch (e) {
      pushErrorToast(dbErrorText(e));
    } finally {
      setAsking(false);
    }
  };
  const use = async (version: string) => {
    if (version === own) return onChange({ version: "", versionFiles: [] });
    setPicking(version);
    try {
      onChange({ version, versionFiles: await dbDriverPinVersion(usual.id, version) });
    } catch (e) {
      pushErrorToast(dbErrorText(e));
    } finally {
      setPicking(null);
    }
  };
  const pick = async (value: string) => {
    if (value !== OTHER) return use(value);
    if (!trigger.current) return;
    const typed = await promptAction(t("db.drivers.versionName"), { anchor: trigger.current, confirmLabel: t("db.drivers.versionUse") });
    if (typed) await use(typed);
  };

  const rest = (versions ?? []).filter((version) => version !== own);
  return (
    <Row label={t("db.drivers.version")} hint={t("db.drivers.versionHint")}>
      <Select
        ariaLabel={t("db.drivers.version")}
        value={chosen}
        onChange={(value) => void pick(value)}
        onOpen={() => void look()}
        disabled={picking !== null}
        options={[
          { value: own, label: t("db.drivers.versionUsual", { version: own }) },
          ...(chosen !== own && !rest.includes(chosen) ? [{ value: chosen, label: chosen }] : []),
          ...rest.map((version) => ({ value: version, label: version })),
          ...(asking ? [{ value: ASKING, label: t("db.drivers.versionAsking"), disabled: true }] : []),
          { value: OTHER, label: t("db.drivers.versionOther") },
        ]}
        triggerRef={(node) => (trigger.current = node)}
        size="field"
      />
    </Row>
  );
}
