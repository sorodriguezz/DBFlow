import { chooseAction, confirmAction } from "../state/confirmStore";
import { consoleSession, consolesSharing, flushPersistTabs, newRunId, pendingCount, useDbStore, type DbTab } from "../state/dbStore";
import { translate } from "../state/languageStore";
import { pushErrorToast } from "../state/toastStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { engineInfo } from "../types/database";
import { dbErrorText } from "./db/dbErrors";
import { appQuit } from "./tauri/commands";
import { dbExecute, dbOpenTransactions, type DbOpenTransaction } from "./tauri/dbCommands";

/**
 * The questions before something that ends sessions or throws work away: closing a tab,
 * disconnecting, saving or deleting a connection, switching workspace, quitting.
 *
 * One rule for all of them: a transaction left open is never committed because the user walked away.
 * They say commit or roll back, or they stay.
 */

/** Ends every transaction in `open` the same way. `false` as soon as one can't be ended. */
async function endAll(open: DbOpenTransaction[], how: "COMMIT" | "ROLLBACK"): Promise<boolean> {
  for (const transaction of open) {
    try {
      const run = await dbExecute(
        transaction.connection_id,
        how,
        { database: transaction.database, schema: null, max_rows: 0 },
        newRunId(),
        "console",
        { sessionId: transaction.session_id, confirmed: true },
      );
      const failed = run.results.find((result) => result.error)?.error;
      if (failed) throw failed;
    } catch (e) {
      // The commit that failed is the reason to stay: leaving now would lose what it held.
      pushErrorToast(dbErrorText(e));
      if (how === "COMMIT") return false;
    }
  }
  for (const tab of useDbStore.getState().tabs) {
    if (tab.kind === "console") void useDbStore.getState().refreshTransaction(tab.id);
  }
  return true;
}

function describe(transaction: DbOpenTransaction): string {
  const { connections, tabs } = useDbStore.getState();
  const connection = connections.find((c) => c.id === transaction.connection_id);
  // A file is told by its name: its folder would push the console's name out of the line.
  const database = connection && engineInfo(connection.kind).file ? transaction.database?.split(/[\\/]/).pop() : transaction.database;
  const consoles = tabs
    .filter(
      (tab) =>
        tab.kind === "console" &&
        tab.connectionId === transaction.connection_id &&
        consoleSession(tab) === transaction.session_id &&
        (transaction.session_id !== null || !transaction.database || !tab.database || tab.database === transaction.database),
    )
    .map((tab) => tab.name);
  return [connection?.name, database, consoles.join(", ")].filter(Boolean).join(" · ");
}

async function settleTransactions(open: DbOpenTransaction[]): Promise<boolean> {
  if (open.length === 0) return true;
  // An aborted transaction has nothing left to commit: Postgres would answer COMMIT with a rollback.
  const canCommit = open.every((transaction) => transaction.state === "open");
  const answer = await chooseAction({
    message: translate(open.length === 1 ? "db.leaveTxOne" : "db.leaveTx", { n: String(open.length) }),
    items: open.map(describe),
    cancelLabel: translate("db.leaveStay"),
    choices: [
      { id: "ROLLBACK", label: translate("db.leaveRollback"), variant: "danger" },
      ...(canCommit ? [{ id: "COMMIT", label: translate("db.leaveCommit"), variant: "secondary" as const }] : []),
    ],
  });
  if (answer !== "ROLLBACK" && answer !== "COMMIT") return false;
  return endAll(open, answer);
}

async function settleEdits(tabs: DbTab[]): Promise<boolean> {
  const staged = tabs.filter((tab) => tab.kind === "data" && pendingCount(tab) > 0);
  if (staged.length === 0) return true;
  const answer = await chooseAction({
    message: translate("db.leaveEdits"),
    items: staged.map((tab) => tab.name),
    cancelLabel: translate("db.leaveStay"),
    choices: [{ id: "discard", label: translate("db.leaveDiscardAll"), variant: "danger" }],
  });
  return answer === "discard";
}

const openOf = async (connectionId: string | null) => dbOpenTransactions(connectionId).catch(() => []);

/** Closes a tab, asking first when doing so would lose something. */
export async function closeTabSafely(tab: DbTab): Promise<void> {
  const store = useDbStore.getState();
  if (tab.kind === "data") {
    const staged = pendingCount(tab);
    if (staged > 0 && !(await confirmAction(translate("db.discardEditsOnClose", { n: String(staged), name: tab.name }), true, translate("db.discard")))) return;
  }
  if (tab.kind === "console") {
    if (tab.dirty && tab.body.trim() && !(await confirmAction(translate("db.closeDirtyConsole", { name: tab.name }), true, translate("db.closeTab")))) return;
    // With the console gone nothing on screen could end its transaction. Asked of the sessions and not of
    // the tab: it may have left one open on a database it no longer points at.
    const session = consoleSession(tab);
    const alone = session !== null || consolesSharing(store.tabs, tab).length === 0;
    const open = alone ? (await openOf(tab.connectionId)).filter((one) => one.session_id === session && (session !== null || !one.database || !tab.database || one.database === tab.database)) : [];
    if (!(await settleTransactions(open))) return;
  }
  useDbStore.getState().closeTab(tab.id);
}

/** Before something that closes a connection's sessions. */
export async function leaveConnection(connectionId: string, edits = false): Promise<boolean> {
  const tabs = useDbStore.getState().tabs.filter((tab) => tab.connectionId === connectionId);
  if (edits && !(await settleEdits(tabs))) return false;
  return settleTransactions(await openOf(connectionId));
}

/** The workspace switcher's action: the transactions of this workspace are settled first. */
export async function switchWorkspace(id: string): Promise<boolean> {
  const { activeWorkspaceId, setActive } = useWorkspaceStore.getState();
  if (id === activeWorkspaceId) return true;
  const { tabs, connections } = useDbStore.getState();
  if (!(await settleEdits(tabs))) return false;
  const mine = new Set(connections.map((connection) => connection.id));
  if (!(await settleTransactions((await openOf(null)).filter((open) => mine.has(open.connection_id))))) return false;
  setActive(id);
  return true;
}

/** Before the app closes, whoever closes it. The text of the consoles is kept, so it isn't asked about. */
export async function leaveApp(): Promise<boolean> {
  if (!(await settleEdits(useDbStore.getState().tabs))) return false;
  if (!(await settleTransactions(await openOf(null)))) return false;
  await flushPersistTabs();
  return true;
}

let quitting = false;

/** The answer to the window's close button. */
export async function quitSafely(): Promise<void> {
  if (quitting) return;
  quitting = true;
  try {
    if (await leaveApp()) await appQuit();
  } finally {
    quitting = false;
  }
}
