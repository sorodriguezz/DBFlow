import { confirmAction } from "../../state/confirmStore";
import { parseSpec, useDbStore } from "../../state/dbStore";
import { translate } from "../../state/languageStore";

/**
 * Production's question before a write that isn't a console statement: which server, which
 * destination, what. `true` at once anywhere else. The backend refuses a production write that
 * arrives without this yes.
 */
export async function confirmProductionWrite(connectionId: string, action: string, target: string): Promise<boolean> {
  const row = useDbStore.getState().connections.find((c) => c.id === connectionId);
  if (!row || parseSpec(row)?.environment !== "prod") return true;
  return confirmAction(
    translate("db.confirmTarget", { action, name: row.name, environment: translate("app.env.prod"), target }),
    true,
    translate("db.runAnyway"),
  );
}

/** `database.schema.name`, with the parts there are. */
export function targetName(node: { database?: string | null; schema?: string | null; name?: string | null }): string {
  return [node.database, node.schema, node.name].filter(Boolean).join(".");
}
