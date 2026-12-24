import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DbDataTab } from "../state/dbStore";

type Handler = (args: Record<string, unknown>) => unknown;
let handlers: Record<string, Handler> = {};
let calls: { name: string; args: Record<string, unknown> }[] = [];

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (name: string, args: Record<string, unknown> = {}) => {
    calls.push({ name, args });
    return handlers[name]?.(args) ?? null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { closeTabSafely, quitSafely } = await import("./leaving");
const { consoleSession, useDbStore } = await import("../state/dbStore");
const { useConfirmStore } = await import("../state/confirmStore");

const open = (state: "open" | "aborted" = "open") => [{ connection_id: "c1", database: "app", session_id: null, state }];
const result = (error: string | null = null) => ({ results: [{ statement: "", columns: [], rows: [], documents: [], rows_affected: null, duration_ms: 0, truncated: false, messages: [], error }] });
const names = () => calls.map((call) => call.name);
const executed = () => calls.filter((call) => call.name === "db_execute").map((call) => JSON.stringify(call.args));
const question = () => useConfirmStore.getState().request;

/** Runs the quit, answering each question in turn; `null` is Cancel. */
async function quit(answers: (string | null)[]) {
  const done = quitSafely();
  const asked: string[][] = [];
  for (const answer of answers) {
    await vi.waitFor(() => expect(question()).not.toBeNull());
    asked.push(question()!.choices!.map((choice) => choice.id));
    if (answer === null) useConfirmStore.getState().respond(false);
    else useConfirmStore.getState().pick(answer);
  }
  await done;
  return asked;
}

const staged = { id: "t1", kind: "data", connectionId: "c1", node: { kind: "table", database: "app", schema: null, name: "notas" }, name: "notas", pending: { "0:titulo": "x" }, deleted: [], inserted: [], replaced: {}, insertedDocs: [], columns: [], result: null } as unknown as DbDataTab;

beforeEach(() => {
  calls = [];
  handlers = { db_open_transactions: () => [], db_execute: () => result() };
  useDbStore.setState({ tabs: [], connections: [] });
  useConfirmStore.setState({ request: null });
});

describe("quitting", () => {
  it("asks nothing when there is nothing to lose", async () => {
    await quit([]);
    expect(names()).toContain("app_quit");
  });

  it("stays when the edits are not to be thrown away, before asking about anything else", async () => {
    useDbStore.setState({ tabs: [staged] });
    handlers.db_open_transactions = () => open();
    await quit([null]);
    expect(names()).not.toContain("app_quit");
    expect(executed()).toEqual([]);
  });

  it("never commits on its own: staying leaves the transaction as it was", async () => {
    handlers.db_open_transactions = () => open();
    expect(await quit([null])).toEqual([["ROLLBACK", "COMMIT"]]);
    expect(executed()).toEqual([]);
    expect(names()).not.toContain("app_quit");
  });

  it("does what was picked, then leaves", async () => {
    handlers.db_open_transactions = () => open();
    await quit(["COMMIT"]);
    expect(executed()).toHaveLength(1);
    expect(executed()[0]).toContain("COMMIT");
    expect(names()).toContain("app_quit");
  });

  it("stays when the commit fails", async () => {
    handlers.db_open_transactions = () => open();
    handlers.db_execute = () => result("deadlock");
    await quit(["COMMIT"]);
    expect(names()).not.toContain("app_quit");
  });

  it("offers no commit for a transaction the server already gave up on", async () => {
    handlers.db_open_transactions = () => open("aborted");
    expect(await quit(["ROLLBACK"])).toEqual([["ROLLBACK"]]);
    expect(names()).toContain("app_quit");
  });
});

describe("each console's own session", () => {
  const console_ = (id: string, database = "app") => ({ id, kind: "console", connectionId: "c1", consoleId: null, name: id, body: "", database, schema: "", maxRows: 100, dirty: false, running: false, runId: null, result: null }) as unknown as Parameters<typeof closeTabSafely>[0] & { kind: "console" };
  const connection = (kind: string, spec: object = {}) => ({ id: "c1", name: "c", kind, spec: JSON.stringify(spec) }) as never;

  it("is a different one for each, except where every session opens the browser", () => {
    useDbStore.setState({ connections: [connection("postgres")] });
    expect([consoleSession(console_("a")), consoleSession(console_("b"))]).toEqual(["a", "b"]);
    useDbStore.setState({ connections: [connection("jdbc", { login: "browser" })] });
    expect(consoleSession(console_("a"))).toBeNull();
    useDbStore.setState({ connections: [connection("jdbc", { login: "password" })] });
    expect(consoleSession(console_("a"))).toBe("a");
  });

  it("is asked about when its console closes, and only its own", async () => {
    const [a, b] = [console_("a"), console_("b")];
    useDbStore.setState({ connections: [connection("postgres")], tabs: [a, b] });
    // Left open on a database the console no longer points at.
    handlers.db_open_transactions = () => [{ connection_id: "c1", database: "other", session_id: "a", state: "open" }];
    await closeTabSafely(b);
    expect(useDbStore.getState().tabs.map((tab) => tab.id)).toEqual(["a"]);
    const closing = closeTabSafely(a);
    await vi.waitFor(() => expect(question()).not.toBeNull());
    useConfirmStore.getState().respond(false);
    await closing;
    expect(useDbStore.getState().tabs.map((tab) => tab.id)).toEqual(["a"]);
    const again = closeTabSafely(a);
    await vi.waitFor(() => expect(question()).not.toBeNull());
    useConfirmStore.getState().pick("ROLLBACK");
    await again;
    expect(executed()[0]).toContain('"sessionId":"a"');
    expect(calls.filter((call) => call.name === "db_close_console_session").map((call) => call.args.sessionId)).toEqual(["b", "a"]);
    expect(useDbStore.getState().tabs).toEqual([]);
  });
});
