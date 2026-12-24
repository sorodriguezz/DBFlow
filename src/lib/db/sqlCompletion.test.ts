import { beforeEach, describe, expect, it, vi } from "vitest";

const registered: { provider: any } = { provider: null };

vi.mock("../monacoSetup", () => ({
  monaco: {
    languages: {
      CompletionItemKind: { Function: 1, Field: 3, Variable: 4, Struct: 6, Interface: 7, Module: 8, Operator: 11, Keyword: 17, Reference: 21 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      CompletionTriggerKind: { Invoke: 0, TriggerCharacter: 1 },
      registerCompletionItemProvider: (_lang: string, provider: unknown) => {
        registered.provider = provider;
        return { dispose() {} };
      },
    },
    editor: { getModels: () => [], getEditors: () => [] },
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock("../inlineCompletion", () => ({ registerCompletionContext: () => {} }));
const foreignKeys: Record<string, unknown[]> = {};
vi.mock("../tauri/dbCommands", async (original) => ({ ...(await original<object>()), dbForeignKeys: async (_id: string, node: { name: string }) => foreignKeys[node.name] ?? [] }));

import { nodeKey, useDbStore } from "../../state/dbStore";
import type { DbNode, DbNodeRef } from "../../types/database";
import { installSqlCompletions } from "./sqlCompletion";

const CONNECTION = "c1";

function node(kind: DbNode["kind"], name: string, extra: Partial<DbNode> = {}): DbNode {
  return { id: `${kind}:${name}`, kind, name, detail: "", database: null, schema: null, table: null, has_children: true, column: null, ...extra } as DbNode;
}

function seed(children: Array<[DbNodeRef, DbNode[]]>, tab: { database: string; schema: string }) {
  const map: Record<string, DbNode[]> = {};
  for (const [ref, nodes] of children) map[nodeKey(CONNECTION, ref)] = nodes;
  useDbStore.setState({
    children: map,
    tabs: [{ id: "t1", kind: "console", connectionId: CONNECTION, consoleId: null, name: "c", body: "", database: tab.database, schema: tab.schema, maxRows: 100, dirty: false, running: false, runId: null } as never],
  });
}

interface Offered { label: string | { label: string; description?: string }; insertText: string; sortText?: string }
const labelOf = (item: Offered) => (typeof item.label === "string" ? item.label : item.label.label);

/** What is offered at the end of `text`, or at the `|` in it, in the order it is shown. */
function offered(text: string, trigger?: string): Offered[] {
  const [before, after = ""] = text.split("|");
  const word = /\w*$/.exec(before)![0];
  const column = before.length + 1;
  const model = {
    uri: { toString: () => "cf-db:/console/t1.sql" },
    getValue: () => before + after,
    getOffsetAt: () => before.length,
    getWordUntilPosition: () => ({ word, startColumn: column - word.length, endColumn: column }),
    getValueInRange: () => before,
  };
  const { suggestions } = registered.provider.provideCompletionItems(model, { lineNumber: 1, column }, trigger ? { triggerKind: 1, triggerCharacter: trigger } : { triggerKind: 0 });
  return [...suggestions].sort((a: Offered, b: Offered) => (a.sortText ?? "").localeCompare(b.sortText ?? ""));
}

/** Asks the provider for the list at the end of `text`, as if `.` had just been typed. */
function complete(text: string): string[] {
  const column = text.length + 1;
  const word = /\w*$/.exec(text)![0];
  const model = {
    uri: { toString: () => "cf-db:/console/t1.sql" },
    getValue: () => text,
    getOffsetAt: () => text.length,
    getWordUntilPosition: () => ({ word, startColumn: column - word.length, endColumn: column }),
    getValueInRange: () => text,
  };
  const trigger = text.endsWith(".") ? { triggerKind: 1, triggerCharacter: "." } : { triggerKind: 0 };
  const list = registered.provider.provideCompletionItems(model, { lineNumber: 1, column }, trigger);
  return list.suggestions.map((s: { label: string | { label: string } }) => (typeof s.label === "string" ? s.label : s.label.label));
}

const pgDatabase: DbNodeRef = { kind: "database", database: "app", schema: null, name: null };
const publicTables: DbNodeRef = { kind: "table_folder", database: "app", schema: "public", name: null };
const publicViews: DbNodeRef = { kind: "view_folder", database: "app", schema: "public", name: null };
const usersColumns: DbNodeRef = { kind: "column_folder", database: "app", schema: "public", name: "users" };

describe("sql completion after a dot", () => {
  beforeEach(() => {
    installSqlCompletions();
    seed(
      [
        [pgDatabase, [node("schema", "public"), node("schema", "audit")]],
        [publicTables, [node("table", "users"), node("table", "orders")]],
        [publicViews, [node("view", "active_users")]],
        [usersColumns, [node("column", "id"), node("column", "email")]],
        [{ kind: "root", database: null, schema: null, name: null }, [node("database", "app")]],
      ],
      { database: "app", schema: "public" },
    );
  });

  it("offers a schema's tables right after `from schema.`", () => {
    expect(complete("select * from public.")).toEqual(["users", "orders", "active_users"]);
  });

  it("still offers them once a letter is typed", () => {
    expect(complete("select * from public.us")).toEqual(["users", "orders", "active_users"]);
  });

  it("offers an alias's columns", () => {
    expect(complete("select * from users u where u.")).toEqual(["id", "email"]);
  });

  it("offers a table's columns when it is used as a qualifier without an alias", () => {
    expect(complete("select users.")).toEqual(["id", "email"]);
  });

  it("offers the closest tables when the qualifier names no schema or database", () => {
    expect(complete("select * from user.")).toEqual(["users", "active_users"]);
    const item = registered.provider.provideCompletionItems(
      { uri: { toString: () => "cf-db:/console/t1.sql" }, getValue: () => "select * from user.", getOffsetAt: () => 19,
        getWordUntilPosition: () => ({ word: "", startColumn: 20, endColumn: 20 }), getValueInRange: () => "select * from user." },
      { lineNumber: 1, column: 20 }, { triggerKind: 1, triggerCharacter: "." },
    ).suggestions[0];
    expect(item.range.startColumn).toBe(15);
    expect(item.filterText).toBe("user.");
    expect(complete("select * from zzz.")).toEqual([]);
  });

  it("offers the schemas after the console's own database name", () => {
    expect(complete("select * from app.")).toEqual(["public", "audit"]);
  });

  it("offers another database's tables where there is no schema level", () => {
    seed(
      [
        [{ kind: "database", database: "shop", schema: null, name: null }, [node("table_folder", "Tables")]],
        [{ kind: "root", database: null, schema: null, name: null }, [node("database", "shop"), node("database", "crm")]],
        [{ kind: "table_folder", database: "crm", schema: null, name: null }, [node("table", "leads")]],
        [{ kind: "view_folder", database: "crm", schema: null, name: null }, []],
      ],
      { database: "shop", schema: "" },
    );
    expect(complete("select * from crm.")).toEqual(["leads"]);
  });
});

describe("sql completion without a qualifier", () => {
  const folder = (kind: "table_folder" | "view_folder", schema: string | null): DbNodeRef => ({ kind, database: "app", schema, name: null });
  const columns = (schema: string | null, name: string): DbNodeRef => ({ kind: "column_folder", database: "app", schema, name });
  const key = { primary_key: true } as DbNode["column"];
  const labels = (text: string, trigger?: string) => offered(text, trigger).map(labelOf);

  beforeEach(() => {
    installSqlCompletions();
    foreignKeys.orders = [{ column: "client_id", ref_schema: "sales", ref_table: "clients", ref_column: "id" }];
    useDbStore.setState({ connections: [{ id: CONNECTION, kind: "postgres", spec: "{}" } as never] });
    seed(
      [
        [pgDatabase, [node("schema", "public"), node("schema", "sales")]],
        [folder("table_folder", null), [node("table", "users", { schema: "public" })]],
        [folder("view_folder", null), []],
        [folder("table_folder", "public"), [node("table", "users", { schema: "public" })]],
        [folder("view_folder", "public"), []],
        [folder("table_folder", "sales"), [node("table", "clients", { schema: "sales" }), node("table", "Big Orders", { schema: "sales" }), node("table", "orders", { schema: "sales" })]],
        [folder("view_folder", "sales"), [node("view", "summary", { schema: "sales" })]],
        [columns(null, "users"), [node("column", "email"), node("column", "id", { column: key })]],
        [columns("public", "users"), [node("column", "email"), node("column", "id", { column: key })]],
        [columns("sales", "clients"), [node("column", "id", { column: key }), node("column", "name")]],
        [columns("sales", "orders"), [node("column", "id", { column: key }), node("column", "client_id"), node("column", "total")]],
      ],
      { database: "app", schema: "" },
    );
  });

  it("offers only tables and schemas after FROM", () => {
    expect(labels("SELECT * FROM ", " ")).toEqual(["users", "clients", "Big Orders", "orders", "summary", "public", "sales"]);
  });

  it("writes a table so that the server finds it", () => {
    const written = Object.fromEntries(offered("SELECT * FROM ").map((item) => [labelOf(item), item.insertText]));
    expect(written).toMatchObject({ users: "users", orders: "sales.orders", "Big Orders": 'sales."Big Orders"' });
  });

  it("offers the columns first, the key ahead, and no table where a column goes", () => {
    const list = labels("SELECT | FROM users");
    expect(list.slice(0, 3)).toEqual(["*", "id", "email"]);
    expect(list).not.toContain("users");
    expect(list).not.toContain("WHERE");
  });

  it("tells apart a column that two tables have", () => {
    const list = labels("SELECT | FROM sales.orders o JOIN sales.clients c ON o.client_id = c.id");
    expect(list).toEqual(expect.arrayContaining(["o.id", "c.id", "client_id", "name"]));
    expect(list).not.toContain("id");
  });

  it("writes the condition of a join from the foreign key", async () => {
    labels("select * from sales.orders o join sales.clients c ");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(labels("select * from sales.orders o join sales.clients c ", " ")[0]).toBe("on c.id = o.client_id");
    expect(labels("select * from sales.orders o join sales.clients c on ", " ")[0]).toBe("c.id = o.client_id");
    // And puts the table it points at first.
    expect(labels("select * from sales.orders o join ", " ")[0]).toBe("clients");
  });

  it("keeps the case the statement is written in", () => {
    expect(offered("select * ", " ").map((item) => item.insertText)).toEqual(["from"]);
    expect(offered("SELECT * ", " ").map((item) => item.insertText)).toEqual(["FROM"]);
  });

  it("doesn't open by itself where nothing has to follow", () => {
    expect(labels("SELECT * FROM users ", " ")).toEqual([]);
    expect(labels("SELECT * FROM users LIMIT ", " ")).toEqual([]);
    expect(labels("SELECT * FROM users WHERE id = 1 ", " ")).toEqual([]);
    expect(labels("SELECT * FROM users ")).toContain("WHERE");
  });

  it("still completes a word that fits nothing here", () => {
    expect(labels("SELECT * FROM users u orde")).toContain("ORDER BY");
    expect(labels("SELECT * FROM hav")).toContain("HAVING");
  });

  it("offers an insert's columns once each", () => {
    expect(labels("INSERT INTO sales.orders (", "(")).toEqual(["id", "client_id", "total"]);
    expect(labels("INSERT INTO sales.orders (id, ", " ")).toEqual(["client_id", "total"]);
  });

  it("knows the columns of a WITH", () => {
    const text = "WITH big AS (SELECT o.id, total * 2 AS twice FROM sales.orders o) SELECT | FROM big b";
    expect(labels(text)).toEqual(expect.arrayContaining(["id", "twice"]));
    expect(labels("WITH big AS (SELECT 1 AS one) SELECT * FROM ")[0]).toBe("big");
    expect(labels("WITH big AS (SELECT 1 AS one) SELECT * FROM big b WHERE b.")).toEqual(["one"]);
  });
});
