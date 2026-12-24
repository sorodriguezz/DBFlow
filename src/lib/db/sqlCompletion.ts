import type { Position, editor as MonacoEditor, languages as MonacoLanguages } from "monaco-editor";
import { monaco } from "../monacoSetup";
import { nodeKey, useDbStore, type DbConsoleTab } from "../../state/dbStore";
import { translate } from "../../state/languageStore";
import { nodeDetail } from "./nodeDetail";
import { dbForeignKeys } from "../tauri/dbCommands";
import { sqlKindOf } from "../../state/driverStore";
import { quoteIdent } from "./valueFilter";
import { dialectOf, functionsOf, needsQuotes, scopeAt, slotAt, tokenize, isReserved, type Referenced, type SqlSlot } from "./sqlSlot";
import type { DbForeignKey, DbKind, DbNode, DbNodeRef } from "../../types/database";

export { referencedRelations } from "./sqlSlot";

/**
 * Schema-aware completion for the SQL console.
 *
 * The console is where you type names you half-remember, and until now the only thing behind ⌃Space
 * was Monaco's word-based fallback — which offers words already in the buffer, i.e. exactly the
 * names you had to get right by hand the first time. This provider answers with the catalog
 * instead: the tables of the scope the console is pointed at, the columns of the tables the
 * statement actually names, and the schemas around them.
 *
 * **There is no cache here.** The metadata is the explorer tree's — `dbStore.children`, keyed by
 * `nodeKey`, filled by `warmNode`, which is `refreshNode` without the spinner and the error row
 * because nobody asked for these reads. That is the whole design: expanding the tree warms
 * completion, completing warms the tree, "Refresh" on a node re-reads for both, and disconnecting
 * drops one cache rather than leaving a second one quietly serving a schema that has been dropped
 * since.
 *
 * **The provider itself never awaits.** This is what makes it feel live, and it is worth spelling
 * out because the obvious implementation — `await refreshNode(...)` before answering — is the one
 * that feels broken. Monaco asks a provider once per suggest session and then filters that answer
 * locally as you keep typing; it only asks again on the next keystroke if the answer said
 * `incomplete`. So an awaited first answer arrives late *and* freezes: the catalog that landed 200ms
 * after the widget opened would not appear until the session was closed and reopened. Instead every
 * read here is a synchronous look at what the tree already holds, anything missing is asked for in
 * the background, the answer is flagged `incomplete` while a read is in flight, and the widget is
 * re-triggered when one lands (see `warm` and `nudge`). The first keystroke shows keywords
 * instantly, the catalog fills in underneath it a moment later, and nothing blocks.
 *
 * What it will not do is guess. A console with no schema picked gets the schemas and whatever
 * relations the tree has already read (qualified, so they are unambiguous), never a silent default
 * of `public` — being handed `users` from a schema you are not in is worse than being handed
 * nothing, because it looks like an answer.
 */

/** Every keyword, for the word that fits nothing at the cursor: this reads half-written statements and can
 *  be wrong, so a word typed on purpose is still completed. */
const KEYWORDS = [
  "SELECT", "FROM", "WHERE", "JOIN", "LEFT JOIN", "RIGHT JOIN", "INNER JOIN", "FULL JOIN",
  "CROSS JOIN", "ON", "USING", "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "OFFSET", "FETCH",
  "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM", "RETURNING", "WITH", "AS", "DISTINCT",
  "UNION", "UNION ALL", "INTERSECT", "EXCEPT", "CASE", "WHEN", "THEN", "ELSE", "END", "AND", "OR",
  "NOT", "IN", "EXISTS", "BETWEEN", "LIKE", "ILIKE", "IS NULL", "IS NOT NULL", "ASC", "DESC",
  "NULL", "TRUE", "FALSE", "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "CREATE INDEX", "CREATE VIEW",
  "TRUNCATE TABLE", "BEGIN", "COMMIT", "ROLLBACK", "EXPLAIN",
];

/** One identifier: quoted every way the SQL engines here quote them, or bare. */
const IDENT = String.raw`(?:"[^"]*"|\`[^\`]*\`|\[[^\]]*\]|[\w$]+)`;

/** What sits before the `.` the cursor is typing after — an alias, a table, or a schema. */
const QUALIFIER_RE = new RegExp(String.raw`(${IDENT})\s*\.\w*$`);

/** `"public"."my table"` / `[dbo].[Users]` / `` `db`.`t` `` all name something plainer. */
function unquote(identifier: string): string {
  return identifier.replace(/^[["'`]+|[\]"'`]+$/g, "");
}

/** Where the cursor sits in a console that may hold a whole script. */
interface Cursor {
  /** The statement around the cursor. A console is a script — completing `select id from |` against
   * the tables of the four other queries in the file is how you get a list you have to read. */
  statement: string;
  /** That statement up to the cursor, which is what the slot is read from. */
  prefix: string;
  /** Where the cursor is in it. */
  offset: number;
  /** Inside a string literal or a comment, where a table name is not what you are typing. */
  quiet: boolean;
}

/**
 * Split a script at the `;` that actually separate statements.
 *
 * The scanner skips string literals and comments rather than counting semicolons blindly, because
 * `where note = 'a; b'` is one statement and a commented-out `-- drop table x;` is none. It is not a
 * lexer — `$$ … $$` bodies and dialect quirks will fool it — but every way it can be wrong costs one
 * suggestion list, and the alternative (no splitting at all) is wrong on every multi-statement
 * console.
 */
function cursorContext(sql: string, offset: number): Cursor {
  let start = 0;
  let end = sql.length;
  let quiet = false;
  let index = 0;

  const mark = (from: number, to: number) => {
    if (offset > from && offset <= to) quiet = true;
  };

  while (index < sql.length && index < end) {
    const char = sql[index];

    if (char === "'" || char === '"' || char === "`") {
      const opened = index;
      index += 1;
      while (index < sql.length && sql[index] !== char) index += 1;
      // Both kinds of quote are skipped over, so a `;` inside one doesn't split a statement — but
      // only `'…'` silences completion. `"…"` and `` `…` `` delimit *identifiers*, which is
      // precisely a name worth completing. An unterminated quote runs to the end of the buffer,
      // which is the state of `where name = '` mid-typing and the reason this marks rather than
      // bails out.
      if (char === "'") mark(opened, index >= sql.length ? sql.length : index);
      index += 1;
      continue;
    }

    if (char === "-" && sql[index + 1] === "-") {
      const opened = index;
      while (index < sql.length && sql[index] !== "\n") index += 1;
      mark(opened, index);
      continue;
    }

    if (char === "/" && sql[index + 1] === "*") {
      const opened = index;
      index += 2;
      while (index < sql.length && !(sql[index] === "*" && sql[index + 1] === "/")) index += 1;
      index = Math.min(index + 2, sql.length);
      mark(opened, index);
      continue;
    }

    if (char === ";") {
      if (index < offset) start = index + 1;
      else {
        end = index;
        break;
      }
    }

    index += 1;
  }

  return { statement: sql.slice(start, end), prefix: sql.slice(start, offset), offset: offset - start, quiet };
}

/** The statement at the cursor, up to the word being written and without it. */
export function textBeforeCursor(model: MonacoEditor.ITextModel, position: Position): string {
  const { prefix } = cursorContext(model.getValue(), model.getOffsetAt(position));
  return prefix.slice(0, prefix.length - model.getWordUntilPosition(position).word.length);
}

// ---------------------------------------------------------------------------
// Catalog access — synchronous reads, background fills
// ---------------------------------------------------------------------------

/** Keys a read has come back empty for. Asking again on every keystroke would turn a typo — `from
 * usres` — into a query per character; the explorer's own Refresh is the way back. Successes are not
 * tracked: `children` already holds them, and it is consulted first, so an entry that goes stale
 * here is simply never reached again. */
const barren = new Set<string>();

/** Keys whose read failed, and when. Unlike `barren` this expires: a failure is usually "not
 * connected yet" or a dropped session, and both are fixed by the time you have typed the next word.
 * Marking those permanently is what silently kills completion for the rest of the session. */
const failedAt = new Map<string, number>();
const RETRY_AFTER_MS = 8_000;

/** Reads in flight, so ten keystrokes against a cold catalog are one round-trip and not ten. */
const inFlight = new Set<string>();

/** How long a read is allowed to hold the re-trigger back. A Tauri `invoke` that never settles would
 * otherwise leave its key in `inFlight` for the life of the process, and `nudge` — which waits for
 * the burst to finish — would be off for every console, silently, until a restart. */
const READ_TIMEOUT_MS = 15_000;

/** Asks the tree for a node, once, in the background. The answer lands in `dbStore.children`, where
 * the next call to `childrenNow` — the one the re-trigger below provokes — will find it. */
function warm(connectionId: string, ref: DbNodeRef, key: string): void {
  if (inFlight.has(key)) return;
  inFlight.add(key);
  const read = useDbStore.getState().warmNode(connectionId, ref, key);
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), READ_TIMEOUT_MS));
  void Promise.race([read, timeout])
    .then((ok) => {
      const loaded = useDbStore.getState().children[key];
      if (ok && loaded) {
        if (loaded.length === 0) barren.add(key);
        failedAt.delete(key);
        return;
      }
      // A read that failed or timed out. Not `barren` — that one is permanent, and "not connected
      // yet" is the usual reason a first read fails.
      failedAt.set(key, Date.now());
    })
    .finally(() => {
      inFlight.delete(key);
      nudge();
    });
}

/**
 * What the tree holds for a node right now, and whether an answer is still coming.
 *
 * Never awaits — see the header. `pending` is what becomes `incomplete` on the completion list,
 * which is the flag that makes Monaco ask again instead of filtering a list it took before the
 * catalog existed.
 */
function childrenNow(
  connectionId: string,
  ref: DbNodeRef,
): { nodes: DbNode[]; pending: boolean } {
  const key = nodeKey(connectionId, ref);
  const cached = useDbStore.getState().children[key];
  if (cached) return { nodes: cached, pending: false };
  if (barren.has(key)) return { nodes: [], pending: false };
  const failed = failedAt.get(key);
  if (failed !== undefined && Date.now() - failed < RETRY_AFTER_MS) return { nodes: [], pending: false };
  warm(connectionId, ref, key);
  return { nodes: [], pending: true };
}

/** The foreign keys of the tables a statement names, by node: what a `JOIN … ON` is written from. The tree
 *  doesn't hold them, so they are kept here, and forgotten when the connection drops. */
const keysOf = new Map<string, DbForeignKey[]>();

function foreignKeysNow(connectionId: string, ref: DbNodeRef): { keys: DbForeignKey[]; pending: boolean } {
  const key = nodeKey(connectionId, ref);
  const cached = keysOf.get(key);
  if (cached) return { keys: cached, pending: false };
  const reading = `keys ${key}`;
  if (!inFlight.has(reading)) {
    inFlight.add(reading);
    const timeout = new Promise<DbForeignKey[]>((resolve) => setTimeout(() => resolve([]), READ_TIMEOUT_MS));
    // An engine without them, or a table it can't find, has none: asked once.
    void Promise.race([dbForeignKeys(connectionId, ref), timeout])
      .catch(() => [])
      .then((keys) => keysOf.set(key, keys))
      .finally(() => {
        inFlight.delete(reading);
        nudge();
      });
  }
  return { keys: [], pending: true };
}

/**
 * Monaco's suggest controller, as much of it as this file uses.
 *
 * Reached through `getContribution` rather than through `editor.trigger("editor.action.
 * triggerSuggest")`, which looks like the supported way to do this and is the one thing that cannot
 * work here: that action's precondition is `!suggestWidgetVisible`, and the only moment worth
 * re-triggering is while the widget *is* visible. The command is a no-op exactly when it is needed.
 *
 * `state` is the same reason. The widget's `visible` class is added on a 100ms timer after the
 * session opens, so a catalog read that comes back quickly — a local database, the common case —
 * would find the class not yet written and skip the refresh, which is a "sometimes the tables show
 * up" bug rather than an honest one. `model.state` is set synchronously when the session starts.
 */
interface SuggestController {
  readonly model?: {
    readonly state: number;
    trigger(options: {
      auto: boolean;
      retrigger?: boolean;
      completionOptions?: { providerFilter?: Set<unknown> };
    }): void;
  };
}

/** `State.Idle` — no suggest session open. `State.Auto` — one Monaco opened by itself. */
const SUGGEST_IDLE = 0;
const SUGGEST_AUTO = 2;

/**
 * Re-asks for the list once a background read lands, so it fills in while you are looking at it
 * rather than on the next keypress.
 *
 * Deliberately narrow: only when the focused editor is a console, only when a session is already
 * open, and only after the last read of a burst. Opening the widget when it was closed would pop it
 * up under the user's hands, which is worse than a list that is one keystroke behind.
 *
 * The three arguments are each load-bearing:
 *
 * - `retrigger: true` is what makes this an *update* rather than a close and a reopen. Without it
 *   the controller answers the cancellation by hiding the widget outright — list emptied, size
 *   re-read, focus dropped — and rebuilds it a microtask later. Today that fits inside one frame
 *   and is invisible, which is precisely the kind of invariant that stops being true quietly.
 * - `providerFilter` pins the re-ask to this provider. Monaco asks providers in priority groups and
 *   falls through to the next when a group answers with nothing — so a re-ask that comes back empty
 *   (an alias that resolves to no table, say) would be answered by the word-based provider instead,
 *   and the widget would fill with every word in the buffer.
 * - `auto` is carried, not assumed. A session the user opened with ⌃Space freezes its last good
 *   list when the answer goes empty; an automatic one is cancelled. Re-triggering a manual session
 *   as automatic would quietly swap one behaviour for the other.
 */
let nudging = false;
function nudge(): void {
  if (nudging || inFlight.size > 0) return;
  nudging = true;
  // `setTimeout` and not `requestAnimationFrame`: a minimised window never runs a frame, and a
  // nudge that never gets to clear this flag would take every later one down with it.
  setTimeout(() => {
    nudging = false;
    const editor = monaco.editor.getEditors().find((entry) => entry.hasTextFocus());
    const uri = editor?.getModel()?.uri.toString();
    if (!editor || !uri || !consoleOf(uri)) return;
    const controller = editor.getContribution("editor.contrib.suggestController") as unknown as
      | SuggestController
      | null;
    const state = controller?.model?.state;
    if (!controller?.model || state === undefined || state === SUGGEST_IDLE) return;
    controller.model.trigger({
      auto: state === SUGGEST_AUTO,
      retrigger: true,
      completionOptions: { providerFilter: new Set([sqlProvider]) },
    });
  }, 0);
}

/** Every relation the tree has read for this connection, wherever it was read from. Free — it only
 * looks at what is already in the store. */
function relationsAlreadyRead(connectionId: string): DbNode[] {
  const { children } = useDbStore.getState();
  const out: DbNode[] = [];
  for (const [key, nodes] of Object.entries(children)) {
    if (!key.startsWith(`${connectionId}|`)) continue;
    for (const node of nodes) {
      if (node.kind === "table" || node.kind === "view" || node.kind === "collection") out.push(node);
    }
  }
  return out;
}

/** The console a Monaco model belongs to. The path is this panel's own (`cf-db:/console/<id>.sql`),
 * so the tab is identified by the URI rather than by a registry that could go stale. */
function consoleOf(uri: string): DbConsoleTab | null {
  // Matched on the tail rather than anchored to the whole URI: `Uri.toString()` is free to spell
  // the scheme and authority its own way, and the tab id is the only part this needs.
  const id = /\/console\/([^/]+)\.(?:sql|js)$/.exec(uri)?.[1];
  if (!id) return null;
  const tab = useDbStore.getState().tabs.find((entry) => entry.id === id);
  return tab && tab.kind === "console" ? tab : null;
}

/**
 * Where a relation's columns live, given the console's scope for anything the statement left out. Its
 * name as the catalog spells it, when that was read: `from USERS` is `users` to PostgreSQL.
 */
function columnRef(tab: DbConsoleTab, relation: Referenced, kind: DbNodeRef["kind"] = "column_folder"): DbNodeRef {
  const schema = relation.schema ?? (tab.schema || null);
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const known = relationsAlreadyRead(tab.connectionId).filter((node) => same(node.name, relation.table) && (!schema || !node.schema || same(node.schema, schema)));
  const match = known.find((node) => node.name === relation.table) ?? known[0];
  return {
    kind,
    database: tab.database || null,
    schema: schema && match?.schema ? match.schema : schema,
    name: match?.name ?? relation.table,
  };
}

/** Writes names the way this statement needs them. */
interface Writer {
  name: (name: string) => string;
  /** Keywords and functions in the case the statement is being written in. */
  word: (word: string) => string;
}

function columnItems(
  columns: DbNode[],
  range: MonacoLanguages.CompletionItem["range"],
  qualifier: string,
  rank: string,
  write: Writer,
): MonacoLanguages.CompletionItem[] {
  return columns.map((column, at) => ({
    label: column.name,
    kind: monaco.languages.CompletionItemKind.Field,
    detail: [column.detail, qualifier].filter(Boolean).join(" · "),
    insertText: write.name(column.name),
    // In the table's own order, which is how its author thought of it, with the primary key first — it
    // is what a hand-written `WHERE` is reaching for.
    sortText: `${rank}${column.column?.primary_key ? "0" : "1"}${String(at).padStart(4, "0")}`,
    range,
  }));
}

/**
 * A list Monaco will come back to.
 *
 * `incomplete` on an *empty* list does nothing, which is the trap: an auto-triggered session whose
 * model ends up with no items is cancelled outright, and a provider that returned nothing is never
 * recorded as incomplete — so the one case that most needs a second ask, `u.` before that table's
 * columns have ever been read, is exactly the one Monaco drops. A single placeholder keeps the
 * session open until the read lands and the re-trigger replaces it.
 *
 * It carries the word already typed as both its filter and its insertion, so it matches whatever is
 * in front of the cursor and accepting it by reflex — Tab completes the top item here — types the
 * same thing the user already had.
 */
/** How close a table name is to a qualifier that named nothing: 0 the same once a plural is
 *  dropped (`capas` → `capa`), 1 starts with it, 2 contains it or shares its first three letters,
 *  3 unrelated. */
function closeness(typed: string, candidate: string): number {
  const stem = typed.replace(/(es|s)$/, "");
  if (candidate === typed || candidate === stem || `${candidate}s` === typed) return 0;
  if (candidate.startsWith(typed) || (stem.length >= 3 && candidate.startsWith(stem))) return 1;
  if (candidate.includes(stem) || (stem.length >= 3 && candidate.slice(0, 3) === stem.slice(0, 3))) return 2;
  return 3;
}

function pendingList(
  suggestions: MonacoLanguages.CompletionItem[],
  pending: boolean,
  typed: string,
  range: MonacoLanguages.CompletionItem["range"],
): MonacoLanguages.CompletionList {
  if (!pending || suggestions.length > 0) return { suggestions, incomplete: pending };
  return {
    incomplete: true,
    suggestions: [
      {
        // Spelled out rather than an ellipsis: this is also what a screen reader announces, and
        // "…, text" is indistinguishable from a column actually named that.
        label: translate("db.loadingNames"),
        // Not `Text`, which is the one kind `suggest.showWords` can filter out of a list entirely —
        // and this item disappearing is the session dying, silently, in the one case it exists for.
        kind: monaco.languages.CompletionItemKind.Field,
        filterText: typed,
        insertText: typed,
        sortText: "0",
        range,
      },
    ],
  };
}

// ---------------------------------------------------------------------------

/**
 * Held as a value rather than written inline into `registerCompletionItemProvider`, because `nudge`
 * needs to name it: a re-ask has to be pinned to this provider, or Monaco answers an empty one with
 * the word-based fallback.
 */
const sqlProvider: MonacoLanguages.CompletionItemProvider = {
  // `.` opens the list after an alias. A space or a comma opens it after `FROM`/`SELECT` — which is
  // the whole point of a console that knows the schema: the next name is offered as soon as the
  // previous word ends, not only once you have guessed enough letters for Monaco's word trigger.
  // `slot.opens` below is what keeps that from meaning "after every space".
  triggerCharacters: [".", " ", ",", "("],
  provideCompletionItems(model, position, context) {
    const tab = consoleOf(model.uri.toString());
    if (!tab) return { suggestions: [] };
    const connectionId = tab.connectionId;

    const word = model.getWordUntilPosition(position);
    const range = {
      startLineNumber: position.lineNumber,
      endLineNumber: position.lineNumber,
      startColumn: word.startColumn,
      endColumn: word.endColumn,
    };

    const cursor = cursorContext(model.getValue(), model.getOffsetAt(position));
    // Inside `'…'` or a comment nothing here is an answer, and with a space as a trigger character
    // the widget would otherwise open on every word of a string literal.
    if (cursor.quiet) return { suggestions: [] };
    // A space is a trigger character, which is what puts the tables in front of you the moment you
    // finish typing `FROM` — but taken literally it also means the list reopens at every word
    // boundary for the rest of the line, including the one right after you pressed Escape to get
    // rid of it. It is honoured only where a name is genuinely what comes next.
    const connection = useDbStore.getState().connections.find((c) => c.id === connectionId);
    const kind: DbKind = connection ? sqlKindOf(connection) : "jdbc";
    const slot = slotAt(cursor.prefix.slice(0, cursor.prefix.length - word.word.length), dialectOf(kind));
    if (
      context.triggerKind === monaco.languages.CompletionTriggerKind.TriggerCharacter &&
      context.triggerCharacter !== "." &&
      !slot.opens
    ) {
      return { suggestions: [] };
    }

    const scope = scopeAt(cursor.statement, cursor.offset);
    const relations = [...scope.near, ...scope.outer];
    /** Set by any read that had to go to the server. It becomes `incomplete` below, which is what
     * makes Monaco come back for the answer instead of filtering this one forever. */
    let pending = false;
    const read = (ref: DbNodeRef): DbNode[] => {
      const got = childrenNow(connectionId, ref);
      if (got.pending) pending = true;
      return got.nodes;
    };

    // `alias.` / `table.` — the one case with a single right answer, so nothing else is offered.
    const line = model.getValueInRange({
      startLineNumber: position.lineNumber,
      startColumn: 1,
      endLineNumber: position.lineNumber,
      endColumn: position.column,
    });
    const write = writerFor(kind, cursor.prefix.slice(0, cursor.prefix.length - word.word.length));
    const qualified = QUALIFIER_RE.exec(line);
    const qualifier = qualified?.[1];
    if (qualified && qualifier) {
      const name = unquote(qualifier).toLowerCase();
      // In a table slot (`from public.`) the word before the dot is the relation being typed, and
      // `RELATION_RE` has already read it as a table named `public` — matching it here would ask for
      // that "table"'s columns, get nothing, and close the list on the very keystroke that should
      // open the schema's tables. There, the qualifier is always a schema or a database.
      const hit =
        slot.relations
          ? undefined
          : relations.find(
              (relation) =>
                relation.alias?.toLowerCase() === name || relation.table.toLowerCase() === name,
            );
      if (hit) {
        const columns = read(columnRef(tab, hit));
        return pendingList(columnItems(columns, range, hit.table, "0", write), pending, word.word, range);
      }
      // A `WITH`'s name, or a subquery's: its columns are the ones it selects.
      const named = slot.relations ? undefined : scope.derived.get(name);
      if (named) {
        return { suggestions: named.map((column) => ({ label: column, kind: monaco.languages.CompletionItemKind.Field, insertText: write.name(column), range })) };
      }
      // Not an alias. It may be a schema — `public.` wants that schema's relations — but only if it
      // is actually one of this database's: `where price > 1.` and `from (select …) s where s.` both
      // land here too, and treating them as schemas means a round-trip to an error, once per typed
      // decimal point, and a `barren` entry for a schema named `1`.
      const known = tab.database
        ? read({ kind: "database", database: tab.database, schema: null, name: null })
        : [];
      const isSchema = known.some(
        (node) => node.kind === "schema" && node.name.toLowerCase() === name,
      );
      // `from appdb.` where the database has schemas (PostgreSQL, SQL Server): the three-part
      // `database.schema.table`, so the next name is one of its schemas.
      const schemas = known.filter((node) => node.kind === "schema");
      if (!isSchema && slot.relations && schemas.length > 0 && tab.database.toLowerCase() === name) {
        return pendingList(
          schemas.map((node) => ({ label: node.name, kind: monaco.languages.CompletionItemKind.Module, insertText: write.name(node.name), range })),
          pending,
          word.word,
          range,
        );
      }
      // Engines without a schema level (MySQL, MariaDB) qualify by database instead: `from otherdb.`
      // wants that database's relations, and the database's children there are folders, never
      // schemas, so the check above can't see it.
      const database = isSchema
        ? null
        : read({ kind: "root", database: null, schema: null, name: null }).find(
            (node) => node.kind === "database" && node.name.toLowerCase() === name,
          );
      if (!isSchema && !database) {
        // `select users.` / `where users.` with no alias: a table of the console's scope that the
        // statement hasn't named (yet) still has columns to offer.
        if (!slot.relations && (tab.database || tab.schema)) {
          const table = read({
            kind: "table_folder",
            database: tab.database || null,
            schema: tab.schema || null,
            name: null,
          }).find((node) => node.name.toLowerCase() === name);
          if (table) {
            const relation = { schema: null, table: table.name, alias: null };
            const columns = read(columnRef(tab, relation));
            return pendingList(columnItems(columns, range, table.name, "0", write), pending, word.word, range);
          }
        }
        // `from capas.` where no schema or database is called that: most likely a table typed
        // wrong, or a table taken for a schema. The console's tables closest to it are offered,
        // and picking one replaces the whole `capas.` with it — an empty list here left only the
        // snippets showing, which read as the completion not knowing the schema at all.
        if (slot.relations && (tab.database || tab.schema)) {
          const scopeRef = { database: tab.database || null, schema: tab.schema || null, name: null };
          const nodes = [...read({ kind: "table_folder", ...scopeRef }), ...read({ kind: "view_folder", ...scopeRef })];
          const fix = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: qualified.index + 1,
            endColumn: word.endColumn,
          };
          const typedAfter = word.word.toLowerCase();
          const close = nodes
            .map((node) => ({ node, score: closeness(name, node.name.toLowerCase()) }))
            .filter(({ node, score }) => score < 3 && (!typedAfter || node.name.toLowerCase().includes(typedAfter)))
            .sort((a, b) => a.score - b.score || a.node.name.localeCompare(b.node.name))
            .slice(0, 50);
          if (close.length > 0 || pending) {
            return pendingList(
              close.map(({ node, score }) => ({
                label: { label: node.name, description: translate("db.completion.insteadOf", { name: qualifier }) },
                kind: monaco.languages.CompletionItemKind.Struct,
                detail: nodeDetail(node.detail) || undefined,
                insertText: write.name(node.name),
                // Monaco filters by the text in the range, which now starts at the qualifier.
                filterText: line.slice(qualified.index),
                sortText: `${score}${node.name}`,
                range: fix,
              })),
              pending,
              word.word,
              range,
            );
          }
        }
        if (pending) return pendingList([], pending, word.word, range);
        return { suggestions: [] };
      }
      const within = isSchema
        ? { database: tab.database || null, schema: unquote(qualifier) }
        : { database: database!.name, schema: null };
      const tables = [
        ...read({ kind: "table_folder", ...within, name: null }),
        ...read({ kind: "view_folder", ...within, name: null }),
      ];
      return pendingList(
        tables.map((node) => ({
          label: node.name,
          kind: monaco.languages.CompletionItemKind.Struct,
          detail: nodeDetail(node.detail),
          insertText: write.name(node.name),
          range,
        })),
        pending,
        word.word,
        range,
      );
    }

    const suggestions = suggest({ tab, kind, slot, scope, typed: word.word, range, write, read, keys: (relation) => {
      const got = foreignKeysNow(connectionId, columnRef(tab, relation, "table"));
      if (got.pending) pending = true;
      return got.keys;
    }, isPending: () => pending, followedByParen: model.getValue()[model.getOffsetAt(position)] === "(" });
    return pendingList(suggestions, pending && slot.opens, word.word, range);
  },
};

function writerFor(kind: DbKind, before: string): Writer {
  // The case of what is already written: whoever writes `select` in lower case wants `from` too.
  const words = tokenize(before).filter((token) => token.word && isReserved(token.word));
  const lower = words.length > 0 && words.every((token) => token.text === token.text.toLowerCase());
  // Between quotes already, the name goes as it is.
  const quoted = /["`[]$/.test(before);
  return {
    name: (name) => (!quoted && needsQuotes(name, kind) ? quoteIdent(name, kind) : name),
    word: (word) => (lower ? word.toLowerCase() : word),
  };
}

interface Request {
  tab: DbConsoleTab;
  kind: DbKind;
  slot: SqlSlot;
  scope: ReturnType<typeof scopeAt>;
  typed: string;
  range: MonacoLanguages.CompletionItem["range"];
  write: Writer;
  read: (ref: DbNodeRef) => DbNode[];
  keys: (relation: Referenced) => DbForeignKey[];
  isPending: () => boolean;
  followedByParen: boolean;
}

/** How many other schemas have their tables read for a `FROM` in a console that has none chosen. */
const SCHEMAS_READ = 12;

/** The list for a name without a qualifier: what the slot asks for, in the order it is likeliest. */
function suggest(request: Request): MonacoLanguages.CompletionItem[] {
  const { slot, typed } = request;
  const fits = offers(request, slot);
  const needle = typed.toLowerCase();
  if (!needle || fits.some((item) => matches(needle, textOf(item)))) return fits;
  // Nothing that fits starts like this word. The reading of the statement may be what is wrong, so it is
  // completed from everything.
  const all = offers(request, { ...slot, relations: true, columns: true, functions: "all", keywords: KEYWORDS });
  return [...fits, ...all.filter((item) => matches(needle, textOf(item)))];
}

const textOf = (item: MonacoLanguages.CompletionItem) => (typeof item.label === "string" ? item.label : item.label.label);
/** The letters in order, the first one at the start of a word: about what Monaco itself will keep. */
function matches(needle: string, text: string): boolean {
  const hay = text.toLowerCase();
  if (!hay.split(/[^\p{L}\p{N}]+/u).some((part) => part.startsWith(needle[0]))) return false;
  let at = 0;
  for (const char of hay) if (char === needle[at]) at += 1;
  return at >= needle.length;
}

function offers({ tab, kind, scope, range, write, read, keys, isPending, followedByParen }: Request, slot: SqlSlot): MonacoLanguages.CompletionItem[] {
  const kinds = monaco.languages.CompletionItemKind;
  const out: MonacoLanguages.CompletionItem[] = [];
  const add = (rank: string, item: Omit<MonacoLanguages.CompletionItem, "range" | "sortText">) => {
    out.push({ ...item, sortText: `${rank}${String(out.length).padStart(5, "0")}`, range });
  };
  const keywords = () => {
    for (const keyword of slot.keywords) add(slot.keywordsFirst ? "1" : "5", { label: keyword, kind: kinds.Keyword, insertText: write.word(keyword) });
  };

  if (slot.joins) for (const condition of joinConditions(scope.near, keys, write)) add("0", { label: slot.keywords[0] === "ON" ? `${write.word("ON")} ${condition}` : condition, kind: kinds.Reference, insertText: slot.keywords[0] === "ON" ? `${write.word("ON")} ${condition}` : condition });
  if (slot.star) add("2", { label: "*", kind: kinds.Operator, insertText: "*" });

  if (slot.columns) {
    if (slot.aliases) for (const alias of scope.aliases) add("2", { label: alias, kind: kinds.Variable, insertText: write.name(alias) });
    const listed = new Set(slot.listed.map((name) => name.toLowerCase()));
    const groups = [...scope.near.map((relation) => ({ relation, rank: "3" })), ...scope.outer.map((relation) => ({ relation, rank: "4" }))].map((group) => ({ ...group, columns: read(columnRef(tab, group.relation)) }));
    const seen = new Map<string, number>();
    for (const { columns } of groups) for (const column of columns) seen.set(column.name, (seen.get(column.name) ?? 0) + 1);
    for (const { relation, columns, rank } of groups) {
      const called = relation.alias ?? relation.table;
      for (const item of columnItems(columns, range, called, rank, write)) {
        const name = item.label as string;
        if (listed.has(name.toLowerCase())) continue;
        // In two of the tables: bare, the server would refuse it as ambiguous.
        out.push((seen.get(name) ?? 0) > 1 && slot.listed.length === 0 ? { ...item, label: `${called}.${name}`, insertText: `${write.name(called)}.${item.insertText}` } : item);
      }
    }
    const names = new Set(groups.flatMap((group) => group.columns.map((column) => column.name.toLowerCase())));
    for (const [name, columns] of scope.derived) for (const column of columns) {
      if (names.has(column.toLowerCase())) continue;
      names.add(column.toLowerCase());
      add("3", { label: column, kind: kinds.Field, detail: name, insertText: write.name(column) });
    }
  }

  if (slot.relations) {
    for (const name of scope.derived.keys()) add("2", { label: name, kind: kinds.Struct, detail: "WITH", insertText: write.name(name) });
    relationItems(tab, kind, scope, read, keys, isPending, write, add);
  }

  keywords();
  for (const name of functionsOf(kind, slot.functions)) {
    add("6", {
      label: name,
      kind: kinds.Function,
      insertText: followedByParen ? write.word(name) : `${write.word(name)}($0)`,
      insertTextRules: followedByParen ? undefined : monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
    });
  }
  return out;
}

function relationItems(
  tab: DbConsoleTab,
  kind: DbKind,
  scope: ReturnType<typeof scopeAt>,
  read: Request["read"],
  keys: Request["keys"],
  isPending: () => boolean,
  write: Writer,
  add: (rank: string, item: Omit<MonacoLanguages.CompletionItem, "range" | "sortText">) => void,
): void {
  const kinds = monaco.languages.CompletionItemKind;
  const folders = (schema: string | null) => [
    ...read({ kind: "table_folder", database: tab.database || null, schema, name: null }),
    ...read({ kind: "view_folder", database: tab.database || null, schema, name: null }),
  ];
  // The tables that go with the ones already named, for the next `JOIN`.
  const linked = new Set(scope.near.flatMap((relation) => keys(relation).map((key) => key.ref_table.toLowerCase())));
  const seen = new Set<string>();
  const offer = (node: DbNode, qualified: boolean) => {
    const id = `${node.schema ?? ""}.${node.name}`;
    if (seen.has(id)) return;
    seen.add(id);
    const schema = qualified ? node.schema : null;
    add(linked.has(node.name.toLowerCase()) ? "2" : qualified ? "4" : "3", {
      label: schema ? { label: node.name, description: schema } : node.name,
      kind: node.kind === "view" ? kinds.Interface : kinds.Struct,
      detail: nodeDetail(node.detail) || undefined,
      insertText: schema ? `${write.name(schema)}.${write.name(node.name)}` : write.name(node.name),
    });
  };

  // What can be written bare: the console's schema, or the one the server falls back to.
  if (tab.database || tab.schema) for (const node of folders(tab.schema || null)) offer(node, false);
  const schemas = tab.database ? read({ kind: "database", database: tab.database, schema: null, name: null }).filter((node) => node.kind === "schema") : [];
  // With no schema chosen the others count as much. Read once the first ones are in, so that those don't wait.
  if (!tab.schema && !isPending() && schemas.length <= SCHEMAS_READ) for (const schema of schemas) for (const node of folders(schema.name)) offer(node, true);
  // And whatever the tree happens to have read of this database.
  for (const node of relationsAlreadyRead(tab.connectionId)) if (node.schema && (!node.database || !tab.database || node.database === tab.database)) offer(node, node.schema !== tab.schema);
  for (const schema of schemas) add("7", { label: schema.name, kind: kinds.Module, insertText: write.name(schema.name) });
  // Where a database is what qualifies a table, the others can be named too.
  if (kind === "mysql" || kind === "mariadb") {
    for (const node of read({ kind: "root", database: null, schema: null, name: null })) if (node.kind === "database" && node.name !== tab.database) add("7", { label: node.name, kind: kinds.Module, insertText: write.name(node.name) });
  }
}

/** The conditions that join the last table named to the ones before it, by their foreign keys. */
function joinConditions(near: Referenced[], keys: Request["keys"], write: Writer): string[] {
  const last = near[near.length - 1];
  if (!last || near.length < 2) return [];
  const called = (relation: Referenced) => write.name(relation.alias ?? relation.table);
  const same = (key: DbForeignKey, relation: Referenced) =>
    key.ref_table.toLowerCase() === relation.table.toLowerCase() && (!relation.schema || !key.ref_schema || key.ref_schema.toLowerCase() === relation.schema.toLowerCase());
  const out: string[] = [];
  for (const other of near.slice(0, -1).reverse()) {
    for (const key of keys(last)) if (same(key, other)) out.push(`${called(last)}.${write.name(key.column)} = ${called(other)}.${write.name(key.ref_column)}`);
    for (const key of keys(other)) if (same(key, last)) out.push(`${called(last)}.${write.name(key.ref_column)} = ${called(other)}.${write.name(key.column)}`);
  }
  return [...new Set(out)];
}

let installed = false;

export function installSqlCompletions(): void {
  if (installed) return;
  installed = true;

  // A connection that drops takes its `children` with it (see `dropConnection`), so the two caches
  // kept here — which only ever hold *absences* — have to go with it too. Otherwise a table that
  // did not exist when you last looked stays uncompletable for the rest of the session, and
  // reconnecting, the one thing you would try, does not fix it.
  let known = useDbStore.getState().connected;
  useDbStore.subscribe((state) => {
    const gone = known.filter((id) => !state.connected.includes(id));
    known = state.connected;
    if (gone.length === 0) return;
    for (const key of [...keysOf.keys()]) if (gone.some((id) => key.startsWith(`${id}|`))) keysOf.delete(key);
    for (const key of [...barren]) if (gone.some((id) => key.startsWith(`${id}|`))) barren.delete(key);
    for (const key of [...failedAt.keys()]) {
      if (gone.some((id) => key.startsWith(`${id}|`))) failedAt.delete(key);
    }
  });

  monaco.languages.registerCompletionItemProvider("sql", sqlProvider);
}
