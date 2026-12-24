import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditorNS } from "monaco-editor";
import {
  AlertTriangle,
  AlignLeft,
  Braces,
  Check,
  Columns2,
  Database,
  Download,
  Copy,
  FolderCode,
  Layers,
  List,
  Loader2,
  MoreHorizontal,
  Pin,
  PinOff,
  Play,
  Rows2,
  Rows3,
  Save,
  Square,
  Table2,
  Undo2,
  Waypoints,
  BarChart3,
} from "lucide-react";
import { Tooltip } from "../common/Tooltip";
import { OVERFLOW_SAFE_OPTIONS } from "../../lib/monacoSetup";
import { installSqlCompletions } from "../../lib/db/sqlCompletion";
import { registerConsoleInsert } from "../../lib/db/consoleEditor";
import { formatLanguage, formatSql } from "../../lib/db/sqlFormat";
import { databaseWord, rowDriverId } from "../../lib/db/drivers";
import { firstStatement, statementAt, type ConsoleLanguage } from "../../lib/db/statements";
import { errorLocation, locateStatement } from "../../lib/db/errorLocation";
import { readQueryError } from "../../lib/db/queryErrors";
import { quoteIdent } from "../../lib/db/valueFilter";
import { fileBase, isPlainRead, statementSource } from "../../lib/db/resultNames";
import { clampSideWidth, MIN_SIDE, resultsBeside } from "../../lib/db/resultsLayout";
import { fillParams, findParams } from "../../lib/db/queryParams";
import { installSnippetCompletions } from "../../lib/db/snippetCompletion";
import { escapeSnippetBody } from "../../lib/db/snippets";
import { ensureDbPrefsLoaded, useDbPrefsStore, type DbResultsLayout } from "../../state/dbPrefsStore";
import { PlanView } from "./PlanView";
import type { PlanEngine } from "../../lib/db/planTree";
import { ResultChart } from "./ResultChart";
import { copyFormats, xlsxItem } from "./resultCopy";
import { ResizeHandle } from "../common/ResizeHandle";
import { Select } from "../common/Select";
import { ContextMenu, type MenuItem } from "../common/ContextMenu";
import { recordModel } from "../../lib/db/engineModel";
import { DocumentList } from "./DocumentList";
import { DocumentsView } from "./DocumentsView";
import { ResultGrid } from "./ResultGrid";
import { QueryError, type ErrorPlace } from "./QueryError";
import { cellMenuItems } from "./cellMenu";
import { ScopePicker } from "./ScopePicker";
import { ToolbarButton, formatCount, formatDuration } from "./dbChrome";
import {
  nodeKey,
  transactionKey,
  useDbStore,
  type DbConsoleTab,
} from "../../state/dbStore";
import { useDbModalStore } from "../../state/dbModalStore";
import { useDbObjectDragStore } from "../../state/dbObjectDragStore";
import { useLayoutStore } from "../../state/layoutStore";
import { useThemeStore } from "../../state/themeStore";
import { pushErrorToast, useToastStore } from "../../state/toastStore";
import { useConnectionDriver } from "../../state/driverStore";
import { useT } from "../../state/languageStore";
import { saveTextFile } from "../../lib/tauri/files";
import { EXPORT_EXTENSIONS, EXPORT_NAMES, formatResult, insertTarget, type ExportFormat } from "../../lib/db/resultExport";
import { engineInfo, type DbKind, type DbNodeRef, type DbStatementResult } from "../../types/database";
import { buttonClass } from "../common/Button";
import { useShortcutHandlers } from "../../lib/shortcutHandlers";
import { useShortcutChord } from "../../lib/useShortcutHint";
import { hasTextSelection, inPlainField, rowsAsTsv } from "./shortcutTargets";

export const EDITOR_OPTIONS: MonacoEditorNS.IStandaloneEditorConstructionOptions = {
  ...OVERFLOW_SAFE_OPTIONS,
  minimap: { enabled: false },
  fontSize: 13,
  automaticLayout: true,
  scrollBeyondLastLine: false,
  tabSize: 2,
  renderLineHighlight: "line",
  overviewRulerLanes: 0,
  padding: { top: 8, bottom: 8 },
  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
  // On by default for SQL: a console is where you type table and column names you half-remember.
  // Not inside strings or comments, where the catalog is never what you are typing — and with the
  // space trigger below, the widget would otherwise open on every word of a `WHERE note = '…'`.
  quickSuggestions: { other: true, comments: false, strings: false },
  // The provider answers synchronously (see `sqlCompletion.ts`), so there is nothing to wait for.
  quickSuggestionsDelay: 0,
  suggestOnTriggerCharacters: true,
  // Enter takes the highlighted row — the key everyone's hands already reach for, and the one the
  // list itself looks like it is waiting for. `"smart"` rather than `"on"` is what keeps that from
  // costing line breaks: it accepts only when the row would actually change the text, so Enter
  // after a name that is already typed in full is still a newline, and the completion provider's
  // space trigger can keep putting tables in front of you without eating the next line.
  acceptSuggestionOnEnter: "smart",
  // Tab goes back to indenting. With Enter accepting, `"on"` — which completes the best match
  // without the list ever being read — is a second, invisible way to commit a name, and the two
  // disagree about which match is best often enough to be worth losing. Tab still takes the
  // highlighted row while the widget is open; that is Monaco's own binding, not this option.
  tabCompletion: "off",
  // No `wordBasedSuggestions` here, and not by omission. It read as "the catalog first, words in
  // the buffer as a fallback", which is not what it does: Monaco asks completion providers in
  // priority groups and stops at the first that answers, so while the SQL provider returns anything
  // at all — it always returns keywords — the word-based one never runs. And in standalone Monaco
  // that option is not per-editor: it goes through the one global configuration service, so
  // mounting a console silently changed the setting for every other editor in the app.
};

// The provider is global to Monaco rather than per-editor, so it is installed once on import
// — the same shape as the GraphQL and script panels.
installSqlCompletions();
installSnippetCompletions();

/**
 * Where each console's last run started in its buffer, by tab — what the error underline is placed
 * from. Module state: one panel instance serves every console tab, and a ref would be the wrong
 * console's after a switch.
 */
const runOrigins = new Map<string, number>();
/** The marker owner for those underlines, so clearing them never touches another source's. */
const ERROR_OWNER = "cf-db-run";
/** Under this the bar keeps running, saving and the menu, which takes in the rest. As in its classes. */
const NARROWEST = 380;

const ROW_LIMITS = [100, 500, 1000, 5000, 0];

/**
 * A statement, and what came back.
 *
 * The keyboard is the interface here: ⌘↵ runs (`db.run`), ⇧⌘↵ runs everything (`db.runAll`), ⌘S
 * saves the console and ⌥⇧F formats it — registered commands, so they can be rebound. The first two
 * are different commands on purpose — "run what I highlighted" is how you work through a
 * script one statement at a time, and making it the same key as "run everything" would eventually
 * run everything by accident.
 */
export function SqlConsolePanel({ tab }: { tab: DbConsoleTab }) {
  const t = useT();
  const chord = useShortcutChord();
  const monacoTheme = useThemeStore((s) => s.monacoTheme);
  const height = useLayoutStore((s) => s.sizes.dbResultHeight);
  const resultWidth = useLayoutStore((s) => s.sizes.dbResultWidth);
  const setSize = useLayoutStore((s) => s.setSize);
  const commitSize = useLayoutStore((s) => s.commitSize);
  const connection = useDbStore((s) => s.connections.find((c) => c.id === tab.connectionId));
  const children = useDbStore((s) => s.children);
  const loadingNodes = useDbStore((s) => s.loadingNodes);
  const nodeErrors = useDbStore((s) => s.nodeErrors);
  const transaction = useDbStore((s) => s.transactions[transactionKey(tab)] ?? "none");
  const store = useDbStore.getState();
  const editorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);

  // A console shown again after its last run asks where its session stands: a disconnect or an
  // auto-reconnect can have changed it meanwhile.
  useEffect(() => {
    void useDbStore.getState().refreshTransaction(tab.id);
  }, [tab.id, tab.connectionId, tab.database]);

  const { engine } = useConnectionDriver(connection);
  /** `folded`: the bar had no room for the lesser actions, and they are in here. */
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number; folded: boolean } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const isSql = engine?.sql ?? true;
  /**
   * Which Monaco language the console gets.
   *
   * Monaco ships no `redis` language, and writing a Monarch grammar for one is a separate piece of
   * work. `shell` is the honest stand-in: it tokenises `SET key "value"` the way a person reads it
   * — command, argument, quoted string — which is most of what highlighting is for here.
   */
  const monacoLanguage =
    engine?.consoleLanguage === "redis"
      ? "shell"
      : engine?.consoleLanguage === "javascript"
        ? "javascript"
        : "sql";
  const monacoExtension =
    engine?.consoleLanguage === "redis" ? "redis" : isSql ? "sql" : "js";
  /** The grammar the buffer is cut into statements by — see `lib/db/statements.ts`. `"sql"` for a
   *  console whose connection has been deleted, which is what every other read here falls back to. */
  const consoleLanguage: ConsoleLanguage = engine?.consoleLanguage ?? "sql";
  /** The connection's folder, shown ahead of its name in the toolbar. Trimmed and empty for the
   *  ungrouped bucket, which is the same `""` the tree keys that bucket by — see `UNGROUPED`. */

  // What the pickers offer: the databases and schemas read for this connection. The nodes are the
  // explorer's own, so expanding the tree and opening a picker feed each other — and a picker
  // opened before the tree was ever expanded asks for them itself (`onOpen` below).
  const rootRef: DbNodeRef = { kind: "root", database: null, schema: null, name: null };
  const rootKey = nodeKey(tab.connectionId, rootRef);
  const dbRef: DbNodeRef = { kind: "database", database: tab.database, schema: null, name: null };
  const dbKey = nodeKey(tab.connectionId, dbRef);

  const databases = useMemo(
    () => (children[rootKey] ?? []).filter((node) => node.kind === "database").map((node) => node.name),
    [children, rootKey],
  );
  const schemas = useMemo(
    () =>
      tab.database
        ? (children[dbKey] ?? []).filter((node) => node.kind === "schema").map((node) => node.name)
        : [],
    [children, dbKey, tab.database],
  );

  /**
   * What the two run buttons do, and the one rule they share.
   *
   * **A selection always wins.** Highlighting a fragment is the most explicit thing a console
   * offers, and it means the same on both buttons — so the difference between them is only what
   * happens when nothing is highlighted:
   *
   * - `"one"` (Run, ⌘↵) runs the statement at the caret, or the first one, per `runMode`.
   * - `"all"` (⇧⌘↵) runs the buffer end to end, in order. That is the deliberate act, so it is the
   *   one on the button you have to go and find.
   *
   * Nothing is sent for an empty console, or for one holding only comments: `firstStatement`
   * answers `null` there rather than pretending the first blank line is a statement.
   */
  const runMode = useDbPrefsStore((s) => s.runMode);
  const runHint = t(runMode === "first" ? "db.runHintFirst" : "db.runHint");
  useEffect(() => ensureDbPrefsLoaded(), []);

  /**
   * Whether the results sit beside the editor. Measured on the column the two share — never the
   * window: the app can be small on a big screen, and the assistant or the explorer can be what
   * took the room. Pinned beside, it still stacks where the two would leave neither readable.
   */
  const resultsLayout = useDbPrefsStore((s) => s.resultsLayout);
  const columnRef = useRef<HTMLDivElement>(null);
  const [columnWidth, setColumnWidth] = useState(0);
  useLayoutEffect(() => {
    const element = columnRef.current;
    if (!element) return;
    const measure = () => setColumnWidth(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const beside = resultsBeside(resultsLayout, columnWidth);
  const sideWidth = clampSideWidth(resultWidth, columnWidth);
  const openModal = useDbModalStore((s) => s.openDbModal);

  /**
   * The text Run would act on right now, and where it starts in the buffer: the selection, or the
   * statement under the caret (or the first one, per the preference), or — for `"all"` — the buffer.
   * `null` when there is nothing to run.
   */
  const target = (mode: "one" | "all"): { text: string; offset: number } | null => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    // Read at call time rather than through the render's captured `store`: a click or a shortcut can
    // land between a keystroke and the render that carries it.
    const live = useDbStore.getState();
    const selection = editor?.getSelection();
    if (model && selection && !selection.isEmpty()) {
      const text = model.getValueInRange(selection);
      if (text.trim()) return { text, offset: model.getOffsetAt(selection.getStartPosition()) };
    }
    // Read off the store, not off the render's `tab`, for the same reason: Monaco's `onChange` writes
    // straight into the tab, so this is the live text even before the next render.
    const current = live.tabs.find((entry) => entry.id === tab.id);
    const body = current?.kind === "console" ? current.body : tab.body;
    if (mode === "all") return body.trim() ? { text: body, offset: 0 } : null;
    if (useDbPrefsStore.getState().runMode === "cursor" && model && editor?.getPosition()) {
      const at = statementAt(body, model.getOffsetAt(editor.getPosition()!), consoleLanguage);
      if (!at) return null;
      flash(at.start, at.end);
      return { text: at.text, offset: at.start };
    }
    const first = firstStatement(body, consoleLanguage);
    return first ? { text: first, offset: Math.max(0, body.indexOf(first)) } : null;
  };

  /** Briefly marks the statement about to run, so "which one did ⌘↵ pick" is never a guess. */
  const flash = (start: number, end: number) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    const from = model.getPositionAt(start);
    const to = model.getPositionAt(end);
    const decorations = editor.createDecorationsCollection([
      {
        range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column },
        options: { className: "cf-db-run-flash", isWholeLine: false },
      },
    ]);
    window.setTimeout(() => decorations.clear(), 650);
  };

  /** Sends `text`, asking for its placeholders' values first when it has any. */
  const send = (text: string, offset: number, how: "run" | "explain" | "analyze") => {
    // Suggestions left open would cover the statement whose answer is about to arrive.
    editorRef.current?.trigger("run", "hideSuggestWidget", null);
    const go = (sql: string) => {
      runOrigins.set(tab.id, offset);
      const live = useDbStore.getState();
      if (how === "run") void live.runConsole(tab.id, sql);
      else void live.explainConsole(tab.id, sql, how === "analyze");
    };
    const params = findParams(text, consoleLanguage);
    if (params.length === 0) {
      go(text);
      return;
    }
    openModal({
      kind: "params",
      params,
      language: consoleLanguage,
      onRun: (values) => go(fillParams(text, values, consoleLanguage)),
    });
  };

  /**
   * What the two run buttons do, and the one rule they share.
   *
   * **A selection always wins.** Highlighting a fragment is the most explicit thing a console
   * offers, and it means the same on both buttons — so the difference between them is only what
   * happens when nothing is highlighted:
   *
   * - `"one"` (Run, ⌘↵) runs the statement under the caret — or, with the preference set to it, the
   *   **first** statement in the buffer, for those who build a script up and re-run its top.
   * - `"all"` (⇧⌘↵) runs the buffer end to end, in order. That is the deliberate act, so it is the
   *   one on the button you have to go and find.
   *
   * Nothing is sent for an empty console, or for one holding only comments.
   */
  const run = (mode: "one" | "all") => {
    const picked = target(mode);
    if (picked) send(picked.text, picked.offset, "run");
  };

  const explain = (analyze: boolean) => {
    const picked = target("one");
    if (picked) send(picked.text, picked.offset, analyze ? "analyze" : "explain");
  };

  /** The selection — or the statement under the caret — offered as a new snippet. */
  const saveAsSnippet = () => {
    const picked = target("one");
    openModal({
      kind: "snippets",
      draft: { body: escapeSnippetBody(picked?.text ?? ""), language: consoleLanguage },
    });
  };

  /**
   * A table dragged out of the explorer, and whether it is over this editor.
   *
   * Refused unless it came from *this* connection: `text` was quoted for the engine it was dragged
   * from (`[x]` on SQL Server, `"x"` elsewhere), so the same name pasted into another engine's
   * console is a syntax error waiting to be run. Refusing shows as the drop hint simply never
   * appearing, which is the same answer the rest of the app gives for a drop that can't land.
   */
  const objectDrag = useDbObjectDragStore((s) => s.drag);
  const endObjectDrag = useDbObjectDragStore((s) => s.end);
  const [dropOver, setDropOver] = useState(false);
  const acceptsDrop = objectDrag !== null && objectDrag.connectionId === tab.connectionId;
  /** The editor's pane, so a release anywhere on screen can be tested against its box. */
  const editorBoxRef = useRef<HTMLDivElement>(null);

  // The drag can end anywhere — over the results, outside the window — and the highlight has to go
  // with it. `dbObjectDragStore` clears the drag from a `window` listener, so this is the one signal
  // that arrives for every ending, including the ones this panel never sees.
  useEffect(() => {
    if (!objectDrag) setDropOver(false);
  }, [objectDrag]);

  /**
   * Inserts the dragged name where it was dropped, not where the caret happens to be.
   *
   * `getTargetAtClientPoint` is what makes that possible: you aim at a spot in a half-written
   * `SELECT ... FROM` and the name lands there. Falling back to the caret covers the drop that
   * lands past the last line, where there is no position under the pointer to resolve.
   */
  const insertObject = (text: string, clientX: number, clientY: number) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    const position = editor.getTargetAtClientPoint(clientX, clientY)?.position ?? editor.getPosition();
    if (!position) return;

    // A name dropped straight after a word would weld itself to it — `FROM"public"."x"` parses, and
    // is unreadable. One space when the character before is one a name cannot legally touch.
    const before = model.getValueInRange({
      startLineNumber: position.lineNumber,
      startColumn: 1,
      endLineNumber: position.lineNumber,
      endColumn: position.column,
    });
    const padded = /[\w"'`\])]$/.test(before) ? ` ${text}` : text;

    const at = {
      startLineNumber: position.lineNumber,
      startColumn: position.column,
      endLineNumber: position.lineNumber,
      endColumn: position.column,
    };
    editor.executeEdits("cf-drop-object", [{ range: at, text: padded, forceMoveMarkers: true }]);
    // The caret lands after what was inserted, so you can keep typing the clause it belongs to.
    editor.setPosition({ lineNumber: position.lineNumber, column: position.column + padded.length });
    editor.focus();
  };

  /**
   * The drop itself, from `window` rather than from a handler on the editor's wrapper.
   *
   * Monaco owns the DOM under this pane and there is no contract that says a `pointerup` inside it
   * reaches a React handler above — a listener on the wrapper works right up until it doesn't. A
   * hit test against the pane's own box asks the question directly instead.
   *
   * **Capture phase, and that is load-bearing.** `dbObjectDragStore` arms its own `pointerup` on
   * `window` the moment the press begins, to guarantee a drag can never get stuck; registered in
   * the bubble phase this would run *after* it, and the drag would already be `null`. Capture-phase
   * listeners on `window` run before every bubble-phase one, so this reads the drag while it lives.
   */
  useEffect(() => {
    if (!acceptsDrop || !objectDrag) return;
    const drop = (e: PointerEvent) => {
      const box = editorBoxRef.current?.getBoundingClientRect();
      if (!box) return;
      const inside =
        e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
      if (!inside) return;
      insertObject(objectDrag.text, e.clientX, e.clientY);
      endObjectDrag();
    };
    window.addEventListener("pointerup", drop, true);
    return () => window.removeEventListener("pointerup", drop, true);
    // `insertObject` is rebuilt every render but closes over nothing that changes — only `editorRef`
    // — so the drag itself is the whole dependency, and the listener exists only while one is live.
  }, [acceptsDrop, objectDrag, endObjectDrag]);

  /**
   * Puts a proposed statement where the caret is, as one undoable edit.
   *
   * An insert and not an overwrite: the console is usually a script, and the answer to "give me a
   * query for X" belongs next to what is already there rather than on top of it. ⌘Z takes it back,
   * which is the whole reason this goes through Monaco instead of `updateConsole`.
   */
  const insertAtCursor = (text: string) => {
    const editor = editorRef.current;
    const position = editor?.getPosition();
    if (!editor || !position) return;
    // A statement dropped mid-line would weld itself to whatever is there; on its own line it is
    // readable and, on the engines that split on `;`, separately runnable.
    const padded = position.column > 1 ? `\n${text}\n` : `${text}\n`;
    editor.executeEdits("cf-db-ai-insert", [
      {
        range: {
          startLineNumber: position.lineNumber,
          startColumn: position.column,
          endLineNumber: position.lineNumber,
          endColumn: position.column,
        },
        text: padded,
        forceMoveMarkers: true,
      },
    ]);
    editor.focus();
  };

  /**
   * Lays out the selection — or the whole console — in the connection's dialect, as one undoable
   * edit. Text the formatter can't read (a MySQL `DELIMITER` script, say) is left exactly as it was
   * and the reason is shown, rather than half-formatted.
   */
  const format = async () => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const row = useDbStore.getState().connections.find((c) => c.id === tab.connectionId);
    const kind = row?.kind;
    const driverId = row ? rowDriverId(row) : "";
    if (!editor || !model || !kind || !formatLanguage(kind, driverId)) return;
    const selection = editor.getSelection();
    const range = selection && !selection.isEmpty() ? selection : model.getFullModelRange();
    const text = model.getValueInRange(range);
    if (!text.trim()) return;
    try {
      const formatted = await formatSql(text, kind, driverId);
      if (formatted === text) return;
      editor.pushUndoStop();
      editor.executeEdits("cf-db-format", [{ range, text: formatted, forceMoveMarkers: true }]);
      editor.pushUndoStop();
    } catch (e) {
      pushErrorToast(t("db.formatFailed", { reason: String(e) }));
    }
  };

  /**
   * The console's keys, as registered commands rather than Monaco chords.
   *
   * They used to be `editor.addCommand` calls in `handleMount`, which had two problems. Nothing saw
   * them — not the keybindings screen, not the cheat sheet — so they could not be rebound. And they
   * were registered once, against an editor instance `@monaco-editor/react` keeps for every console
   * (it swaps the model by `path`), so they needed a ref rewritten on every render to avoid running
   * the first console's SQL from the second. A handler registered here is the latest one by
   * construction, and `db.console` on the toolbar and the editor puts these ahead of the `code`
   * scope Monaco's own keys live in — ⌘Enter is Run here, not "insert line below".
   *
   */
  const panelRef = useRef<HTMLDivElement>(null);
  /** ⌘E: the database picker, then the schema one on a second press. */
  const openScopePicker = () => {
    const pickers = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>("[data-db-scope-picker]:not(:disabled)") ?? [],
    );
    if (pickers.length === 0) return false;
    // Pressed again, it moves on to the next picker: the open one (its search box has the focus,
    // not its trigger) or the focused trigger is where the walk stands.
    const open = pickers.findIndex((picker) => picker.getAttribute("aria-expanded") === "true");
    const at = open >= 0 ? open : pickers.findIndex((picker) => picker === document.activeElement);
    if (open >= 0) pickers[open].click();
    const picker = pickers[at < 0 ? 0 : (at + 1) % pickers.length];
    if (open >= 0 && picker === pickers[open]) return;
    picker.focus();
    picker.click();
  };
  useShortcutHandlers(
    {
      "db.run": () => run("one"),
      "db.runAll": () => run("all"),
      "db.cancel": () => {
        if (!tab.running) return false;
        void store.cancelRun(tab.id);
      },
      "editor.save": () => void useDbStore.getState().saveConsole(tab.id),
      // From the toolbar too, without the caret in the editor — but never in an ordinary field,
      // where ⌥⇧F is a character.
      "db.format": (e) => {
        if (!isSql || inPlainField(e)) return false;
        void format();
      },
      "db.explain": () => {
        if (tab.running) return false;
        explain(false);
      },
      "db.changeScope": openScopePicker,
      // ⌥⌘Enter is "apply the grid's changes" on a data tab; in a console the thing to confirm is
      // the open transaction. Declined without one, so the chord still reaches the core command.
      "db.apply": () => {
        if (transaction !== "open" || tab.running) return false;
        void store.endTransaction(tab.id, "commit");
      },
      "db.revert": () => {
        if (transaction === "none" || tab.running) return false;
        void store.endTransaction(tab.id, "rollback");
      },
    },
    { root: panelRef },
  );

  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    // An underline belongs to the text it was placed on: the first edit after a failed run clears it
    // rather than leaving it to drift over whatever is typed there.
    editor.onDidChangeModelContent(() => {
      const model = editor.getModel();
      if (model) monaco.editor.setModelMarkers(model, ERROR_OWNER, []);
    });
    // ⌘↵, ⇧⌘↵, ⌘S and ⇧⌥F are registered commands now — see `useShortcutHandlers` above. (⇧⌥F
    // is also Monaco's own "Format Document", which has no SQL formatter behind it; `db.console`
    // ranks above the editor's keys, so ours is the one that runs.)
  };

  /**
   * Underlines where a failed statement broke, from what the server said about it — see
   * `lib/db/errorLocation`. Each result is found in the buffer from where the run began, in order,
   * so the second of two identical statements is underlined as the second. A failure that names no
   * place underlines its statement's first line, which still says *which* statement broke.
   */
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model) return;
    if (!model.uri.path.includes(tab.id)) return;
    const markers: Parameters<typeof monaco.editor.setModelMarkers>[2] = [];
    const buffer = model.getValue();
    let cursor = runOrigins.get(tab.id) ?? 0;
    for (const entry of tab.result?.results ?? []) {
      const at = locateStatement(buffer, entry.statement, cursor);
      if (at < 0) continue;
      cursor = at + entry.statement.length;
      if (!entry.error) continue;
      const start = model.getPositionAt(at);
      const spot = errorLocation(entry.statement, entry.error);
      const firstLine = entry.statement.split("\n")[0] ?? "";
      const line = start.lineNumber + (spot ? spot.line - 1 : 0);
      const column = spot ? (spot.line === 1 ? start.column + spot.column - 1 : spot.column) : start.column;
      const endColumn = spot
        ? spot.endLine === 1
          ? start.column + spot.endColumn - 1
          : spot.endColumn
        : start.column + firstLine.length;
      markers.push({
        severity: monaco.MarkerSeverity.Error,
        message: entry.error,
        startLineNumber: line,
        startColumn: column,
        endLineNumber: line,
        endColumn: Math.max(column + 1, endColumn),
      });
    }
    monaco.editor.setModelMarkers(model, ERROR_OWNER, markers);
  }, [tab.result, tab.id]);

  /**
   * Where a failed statement is in the editor, and what can be done there. `null` when the text has
   * changed so much that it is no longer in it.
   */
  const placeOf = (entry: DbStatementResult): ErrorPlace | null => {
    const model = editorRef.current?.getModel();
    if (!model || !model.uri.path.includes(tab.id) || !entry.error) return null;
    const at = locateStatement(model.getValue(), entry.statement, runOrigins.get(tab.id) ?? 0);
    if (at < 0) return null;
    const reading = readQueryError(entry.statement, entry.error);
    const offset = reading?.offset ?? null;
    const position =
      offset !== null
        ? model.getPositionAt(at + offset)
        : { lineNumber: model.getPositionAt(at).lineNumber + (reading?.line ?? 1) - 1, column: 1 };
    const goTo = () => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.setPosition(position);
      editor.revealLineInCenterIfOutsideViewport(position.lineNumber);
      editor.focus();
    };
    const word = reading?.word ?? null;
    const replaceAndRun =
      word === null || offset === null
        ? null
        : (name: string) => {
            const editor = editorRef.current;
            const live = editor?.getModel();
            const kind = connection?.kind;
            if (!editor || !live || !kind) return;
            // The word may be written in quotes already; then only what is inside them changes.
            const quoted = /["'`[]/.test(entry.statement[offset - 1] ?? "");
            const text = quoted || /^[a-z_][a-z0-9_]*$/.test(name) || (engineInfo(kind).databaseIsSchema && /^\w+$/.test(name)) ? name : quoteIdent(name, kind);
            const from = live.getPositionAt(at + offset);
            const to = live.getPositionAt(at + offset + word.length);
            editor.pushUndoStop();
            editor.executeEdits("cf-db-fix-name", [
              {
                range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column },
                text,
                forceMoveMarkers: true,
              },
            ]);
            editor.pushUndoStop();
            void useDbStore.getState().runConsole(tab.id, entry.statement.slice(0, offset) + text + entry.statement.slice(offset + word.length));
          };
    return { line: position.lineNumber, goTo, replaceAndRun };
  };

  // The assistant is beside this panel, not in it, and writes at this editor's caret.
  useEffect(() => registerConsoleInsert(insertAtCursor));

  return (
    <div ref={panelRef} className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Toolbar: where it runs, and running it. One line while it fits, first without the captions and then
          with the session as an icon (sooner while a transaction takes its room); under 680px two whole lines, each filled, rather than whatever wrapped. */}
      <div data-shortcut-scope="db.console" className="@container shrink-0 border-b border-[var(--cf-border)]">
      <div ref={barRef} data-busy={transaction !== "none" || undefined} className="group/bar flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2 py-1.5 @[680px]:flex-nowrap">
        <div className="flex w-full min-w-0 items-center gap-1.5 @[680px]:w-auto @[680px]:flex-1 @[960px]:gap-2.5">
        <ScopePicker
          label={engine ? databaseWord(engine, t) : t("db.database")}
          file={engine?.file}
          icon={Database}
          value={tab.database}
          options={databases}
          loading={loadingNodes.includes(rootKey)}
          error={nodeErrors[rootKey] ?? null}
          onChange={(value) =>
            // The schema belongs to the database it was picked under, so switching database drops
            // it rather than carrying a name that doesn't exist over there.
            store.updateConsole(tab.id, { database: value, schema: "", dirty: true })
          }
          onOpen={() => {
            if (!children[rootKey]) void store.refreshNode(tab.connectionId, rootRef, rootKey);
          }}
        />

        {isSql && (
          <ScopePicker
            label={t("db.schema")}
            icon={Layers}
            value={tab.schema}
            options={schemas}
            width={140}
            loading={loadingNodes.includes(dbKey)}
            error={tab.database ? nodeErrors[dbKey] ?? null : null}
            disabled={!tab.database}
            disabledHint={t("db.pickDatabaseFirst")}
            onChange={(value) => store.updateConsole(tab.id, { schema: value, dirty: true })}
            onOpen={() => {
              if (tab.database && !children[dbKey]) void store.refreshNode(tab.connectionId, dbRef, dbKey);
            }}
          />
        )}

          <Select
            size="sm"
            className="h-7 w-[104px] shrink-0"
            ariaLabel={t("db.limit")}
            value={String(tab.maxRows)}
            onChange={(value) => store.updateConsole(tab.id, { maxRows: Number(value) })}
            options={ROW_LIMITS.map((limit) => ({
              value: String(limit),
              label: limit === 0 ? t("db.noLimit") : t("db.limitRows", { n: formatCount(limit) }),
            }))}
          />
        </div>

        <div className="flex w-full min-w-0 items-center justify-end gap-1 @[680px]:w-auto @[680px]:shrink-0">
          {transaction !== "none" && (
            <TransactionChip
              state={transaction}
              busy={tab.running}
              onCommit={() => void store.endTransaction(tab.id, "commit")}
              onRollback={() => void store.endTransaction(tab.id, "rollback")}
            />
          )}
          {tab.running ? (
            <button
              onClick={() => void store.cancelRun(tab.id)}
              className="flex h-7 items-center gap-1 rounded-md border border-[var(--cf-danger)] px-2.5 text-note font-medium text-[var(--cf-danger)] hover:bg-[var(--cf-danger)]/10"
            >
              <Square size={11} />
              {t("db.cancel")}
            </button>
          ) : (
            <button
              onClick={() => run("one")}
              title={withChord(runHint, chord("db.run"))}
              className={buttonClass({ variant: "primary" })}
            >
              <Play size={11} />
              {t("db.run")}
            </button>
          )}
          <span className="hidden items-center gap-1 @[380px]:flex">
          <ToolbarButton
            onClick={() => run("all")}
            disabled={tab.running}
            title={withChord(t("db.runAllHint"), chord("db.runAll"))}
          >
            <Waypoints size={13} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => explain(false)}
            disabled={tab.running}
            title={t("db.explain")}
            shortcut={chord("db.explain")}
          >
            <span className="text-meta font-bold">EX</span>
          </ToolbarButton>
          {isSql && (
            <ToolbarButton onClick={() => void format()} title={t("db.format")} shortcut={chord("db.format")}>
              <AlignLeft size={13} />
            </ToolbarButton>
          )}
          </span>
          <ToolbarButton
            onClick={() => void store.saveConsole(tab.id)}
            title={tab.dirty ? t("db.saveConsole") : t("db.saved")}
            active={tab.dirty}
          >
            {tab.dirty ? <Save size={13} /> : <Check size={13} />}
          </ToolbarButton>
          <ToolbarButton
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setMoreMenu({ x: rect.right - 240, y: rect.bottom + 2, folded: (barRef.current?.clientWidth ?? NARROWEST) < NARROWEST });
            }}
            title={t("db.moreActions")}
          >
            <MoreHorizontal size={13} />
          </ToolbarButton>
        </div>
        {moreMenu && (
          <ContextMenu
            x={moreMenu.x}
            y={moreMenu.y}
            onClose={() => setMoreMenu(null)}
            items={[
              ...(moreMenu.folded
                ? [
                    { label: t("db.runAllHint"), icon: Waypoints, disabled: tab.running, onClick: () => run("all") },
                    { label: t("db.explain"), disabled: tab.running, onClick: () => explain(false) },
                    ...(isSql ? [{ label: t("db.format"), icon: AlignLeft, onClick: () => void format() }] : []),
                  ]
                : []),
              {
                label: t("db.runModeCursor"),
                separated: moreMenu.folded,
                icon: runMode === "cursor" ? Check : undefined,
                onClick: () => useDbPrefsStore.getState().setRunMode("cursor"),
              },
              {
                label: t("db.runModeFirst"),
                icon: runMode === "first" ? Check : undefined,
                onClick: () => useDbPrefsStore.getState().setRunMode("first"),
              },
              ...(isSql
                ? [
                    {
                      label: t("db.explainAnalyze"),
                      icon: Play,
                      separated: true,
                      disabled: tab.running,
                      onClick: () => explain(true),
                    },
                  ]
                : []),
              {
                label: t("db.resultsLayout"),
                icon: beside ? Columns2 : Rows2,
                separated: true,
                onClick: () => {},
                children: resultsLayoutItems(t, resultsLayout),
              },
              { label: t("db.snippets"), icon: FolderCode, separated: true, onClick: () => openModal({ kind: "snippets" }) },
              { label: t("db.saveAsSnippet"), icon: Save, onClick: saveAsSnippet },
              {
                label: t("db.sessions"),
                icon: Rows3,
                separated: true,
                onClick: () => openModal({ kind: "sessions", connectionId: tab.connectionId, database: tab.database || null }),
              },
            ]}
          />
        )}
      </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={columnRef}
          data-shortcut-scope="db.console"
          className={`flex min-w-0 flex-1 overflow-hidden ${beside ? "flex-row" : "flex-col"}`}
        >
          {/* Editor */}
          <div
            ref={editorBoxRef}
            className="relative min-h-0 min-w-0 flex-1"
            // Highlight only — the drop is handled from `window` above, because these handlers sit on
            // top of Monaco's own DOM and are not guaranteed to see a release inside it. `pointerenter`
            // covers the drag arriving from the tree; `pointermove` is the belt to its braces, for one
            // that begins with the pointer already inside. Guarded, so it is a comparison per move
            // rather than a render.
            onPointerEnter={() => {
              if (acceptsDrop) setDropOver(true);
            }}
            onPointerMove={() => {
              if (acceptsDrop && !dropOver) setDropOver(true);
            }}
            onPointerLeave={() => setDropOver(false)}
          >
            <Editor
              height="100%"
              // One model per tab, so two consoles keep their own undo history and cursor. The scheme
              // is this panel's own — `cf-editor` URIs are file models and would be offered to
              // "go to definition".
              path={`cf-db:/console/${tab.id}.${monacoExtension}`}
              language={monacoLanguage}
              value={tab.body}
              theme={monacoTheme}
              onChange={(value) => store.updateConsole(tab.id, { body: value ?? "", dirty: true })}
              onMount={handleMount}
              options={EDITOR_OPTIONS}
            />
            {/* `pointer-events-none` so the drop still reaches the wrapper's handler and Monaco can
                still resolve the position under the pointer — an overlay that swallowed the release
                would be a drop target you cannot drop on. */}
            {dropOver && objectDrag && (
              <div className="pointer-events-none absolute inset-0 z-10 flex justify-center rounded-sm border-2 border-dashed border-[var(--cf-accent)] bg-[color-mix(in_oklab,var(--cf-accent)_7%,transparent)]">
                <span className="mt-3 h-fit rounded-md border border-[var(--cf-border)] bg-[var(--cf-surface-raised)] px-2 py-1 text-meta text-[var(--cf-text)] shadow-[var(--cf-shadow)]">
                  {t("db.dropObjectHint", { name: objectDrag.label })}
                </span>
              </div>
            )}
          </div>

          <ResizeHandle
            key={beside ? "x" : "y"}
            axis={beside ? "x" : "y"}
            value={beside ? sideWidth : height}
            min={beside ? MIN_SIDE : 140}
            max={beside ? Math.max(MIN_SIDE, columnWidth - MIN_SIDE) : 900}
            invert
            onChange={(value) => setSize(beside ? "dbResultWidth" : "dbResultHeight", value)}
            onCommit={(value) => commitSize(beside ? "dbResultWidth" : "dbResultHeight", value)}
          />

          {/* No `border-t`: the handle above is the seam, and a border here doubled it. */}
          <div
            // In a short window the editor keeps a few lines, whatever height the results were given.
            style={beside ? { width: sideWidth } : { height, maxHeight: "calc(100% - 116px)" }}
            className="flex min-w-0 shrink-0 flex-col overflow-hidden"
          >
            <ConsoleResults tab={tab} runHint={runHint} beside={beside} placeOf={placeOf} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** Where the results go, as a menu: the choice in force carries the tick. */
function resultsLayoutItems(t: ReturnType<typeof useT>, current: DbResultsLayout): MenuItem[] {
  return (["auto", "below", "side"] as const).map((layout) => ({
    label: t(`db.resultsLayout.${layout}`),
    icon: layout === current ? Check : undefined,
    onClick: () => useDbPrefsStore.getState().setResultsLayout(layout),
  }));
}

/** How long the statement in flight has been running, ticking on its own. */
function Elapsed({ since }: { since: number | null | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  if (!since) return null;
  const seconds = Math.max(0, now - since) / 1000;
  const minutes = Math.floor(seconds / 60);
  return <span className="tabular-nums">{minutes > 0 ? `${minutes} min ${Math.floor(seconds % 60)} s` : `${seconds.toFixed(1)} s`}</span>;
}

/** Rows written inside a transaction that waits for a yes. */
function HeldBanner({ tab, rows }: { tab: DbConsoleTab; rows: number }) {
  const t = useT();
  const store = useDbStore.getState();
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--cf-border)] bg-[color-mix(in_oklab,var(--cf-warning)_9%,transparent)] px-3 py-1.5 text-body text-[var(--cf-text)]">
      <span className="min-w-0 flex-1">{t(rows === 1 ? "db.heldOne" : "db.held", { n: formatCount(rows) })}</span>
      <button type="button" disabled={tab.running} onClick={() => void store.endTransaction(tab.id, "rollback")} className={buttonClass({ variant: "secondary", size: "sm" })}>
        {t("db.heldUndo")}
      </button>
      <button type="button" disabled={tab.running} onClick={() => void store.endTransaction(tab.id, "commit")} className={buttonClass({ variant: "primary", size: "sm" })}>
        {t("db.heldConfirm")}
      </button>
    </div>
  );
}

function ConsoleResults({
  tab,
  runHint,
  beside,
  placeOf,
}: {
  tab: DbConsoleTab;
  runHint: string;
  beside: boolean;
  placeOf: (entry: DbStatementResult) => ErrorPlace | null;
}) {
  const t = useT();
  const chord = useShortcutChord();
  const store = useDbStore.getState();
  const openModal = useDbModalStore((s) => s.openDbModal);
  /** Whose rules these fields are read by. Only the kind is needed here — the panel above already
   *  owns everything else about the connection — and the fallback is the one `recordModel` makes
   *  for an unknown engine, for a console whose connection was deleted while its rows were up. */
  const kind: DbKind =
    useDbStore((s) => s.connections.find((c) => c.id === tab.connectionId)?.kind) ?? "postgres";
  /** What this engine calls the things it just returned — "50 filas" under a page of documents was
   *  the console describing a Mongo result in SQL's noun. */
  const counts = recordModel(kind).counts;
  const transaction = useDbStore((s) => s.transactions[transactionKey(tab)] ?? "none");
  /**
   * The one floating menu this panel has room for, wherever it was opened from.
   *
   * `items` is what distinguishes them: absent means the export menu, which is the toolbar button
   * this state was originally added for. A right-click on a result cell fills it in instead. One
   * piece of state rather than two because only one menu can be open at a time — two would let a
   * cell menu and the export menu sit on screen together, each waiting for a click.
   */
  const [menu, setMenu] = useState<{ x: number; y: number; items?: MenuItem[] } | null>(null);
  /** Which of the three document views is up. Mirrors the data tab's switcher exactly, on purpose:
   *  a document looked at from a `find()` and the same document looked at by opening the collection
   *  should not be two different screens.
   *
   *  On the tab record, because one `SqlConsolePanel` instance serves every console tab. It is put
   *  back to `documents` by `runConsole` when a new result arrives — see the note there for why the
   *  reset cannot live in an effect here. */
  const { docView } = tab.ui;
  const setUi = useDbStore((s) => s.setConsoleUi);
  /** The same gutter selection the data grid has, for the same two reasons: export a few rows, and
   * read a wide one down the page. Read-only here — a console result has no row to delete. */
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const anchor = useRef<number | null>(null);
  /** The result drawn as a chart instead of a grid. Per result: a new one starts as a grid. */
  const [chart, setChart] = useState(false);

  // New rows, new indexes — a selection made against the previous result means nothing here.
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
    setChart(false);
  }, [tab.result, tab.activeResult, tab.activePin]);

  /** The selection before a ⌘-drag began, which the drag adds its range to. */
  const kept = useRef<Set<number>>(new Set());
  /** Press-and-drag over the row numbers, as in the table view (user, 2026-11-19): the grid's
   * sweep reports the range from the row pressed to the one under the pointer. */
  const selectRange = (from: number, to: number, additive: boolean) => {
    const [start, end] = from <= to ? [from, to] : [to, from];
    setSelected((current) => {
      if (!additive) kept.current = new Set();
      else if (kept.current.size === 0) kept.current = new Set(current);
      const next = new Set(kept.current);
      for (let index = start; index <= end; index += 1) next.add(index);
      return next;
    });
  };

  const selectRow = (row: number, mods: { range: boolean; toggle: boolean }) => {
    kept.current = new Set();
    setSelected((current) => {
      if (mods.range && anchor.current !== null) {
        const [from, to] = [anchor.current, row].sort((a, b) => a - b);
        const next = new Set(mods.toggle ? current : []);
        for (let index = from; index <= to; index += 1) next.add(index);
        return next;
      }
      anchor.current = row;
      if (mods.toggle) {
        const next = new Set(current);
        if (!next.delete(row)) next.add(row);
        return next;
      }
      if (current.size === 1 && current.has(row)) return new Set();
      return new Set([row]);
    });
  };

  /**
   * ⌘C on the grid copies the rows picked in the gutter — only then, and only with no text selected,
   * so copying a word out of a cell editor or the find box stays the browser's. ⌘⇧S opens the export
   * menu the toolbar's button opens. Both read the tab rather than the render's `active`, which the
   * early returns below leave undefined while a run is in flight.
   */
  const rootRef = useRef<HTMLDivElement>(null);
  const shown = () => {
    const live = tab.result;
    const pin = (tab.pinned ?? []).find((entry) => entry.id === tab.activePin);
    return pin?.entry ?? (live ? (live.results[tab.activeResult] ?? live.results[0] ?? null) : null);
  };
  useShortcutHandlers(
    {
      "db.copyRows": (e) => {
        const current = shown();
        if (!current || selected.size === 0 || hasTextSelection() || inPlainField(e)) return false;
        const rows = [...selected].sort((a, b) => a - b).map((index) => current.rows[index] ?? []);
        void navigator.clipboard.writeText(rowsAsTsv(rows));
      },
      "db.export": () => {
        const current = shown();
        if (tab.running || tab.plan !== null || !current || current.error || current.rows.length === 0) return false;
        const box = rootRef.current?.getBoundingClientRect();
        if (!box) return false;
        setMenu({ x: box.right - 190, y: box.top + 32 });
      },
    },
    { root: rootRef },
  );

  const pins = tab.pinned ?? [];
  const pin = pins.find((entry) => entry.id === tab.activePin) ?? null;
  const result = tab.result;
  if (tab.running && !result && !pin) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-note text-[var(--cf-text-muted)]">
        <Loader2 size={13} className="animate-spin" />
        {t("db.running")}
        <Elapsed since={tab.startedAt} />
      </div>
    );
  }

  if (tab.plan !== null) {
    return <PlanView text={tab.plan} engine={planEngine(kind)} analyzed={tab.planAnalyzed ?? false} />;
  }

  if (!result && !pin) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
        <Table2 size={18} className="text-[var(--cf-text-muted)]" />
        <p className="text-note text-[var(--cf-text-muted)]">{t("db.noResultYet")}</p>
        <p className="text-note text-[var(--cf-text-muted)]">{withChord(runHint, chord("db.run"))}</p>
      </div>
    );
  }

  const results = result?.results ?? [];
  const failedCount = results.filter((entry) => entry.error !== null).length;

  const active = pin?.entry ?? results[tab.activeResult] ?? results[0];
  if (!active) {
    return (
      <p className="flex h-full items-center justify-center text-note text-[var(--cf-text-muted)]">
        {t("db.noResultYet")}
      </p>
    );
  }

  /** What this result is called: its table, for the tabs, the exports and the record view. */
  const nameOf = (entry: DbStatementResult) => statementSource(entry.statement) ?? t("db.queryName");
  const sizeOf = (entry: DbStatementResult) =>
    entry.error
      ? t("db.failed")
      : entry.rows_affected !== null
        ? t(counts.affected, { n: formatCount(entry.rows_affected) })
        : t(counts.n, { n: formatCount(entry.rows.length) });
  const fileName = fileBase(statementSource(active.statement), t("db.queryName"));
  const isPinned = pin !== null || pins.some((entry) => entry.entry === active);
  const change = pin ? null : (tab.change ?? null);
  const canFetchMore = !pin && active.truncated && isPlainRead(active.statement, engineInfo(kind).consoleLanguage);

  const chosen = [...selected].sort((a, b) => a - b);
  /** The result the export and the record view act on: the selection when there is one. */
  const scoped =
    chosen.length === 0
      ? active
      : {
          ...active,
          rows: chosen.map((index) => active.rows[index] ?? []),
          documents: chosen
            .map((index) => active.documents[index])
            .filter((doc): doc is string => doc !== undefined),
        };

  const exportItems: MenuItem[] = (
    ["csv", "tsv", "json", "sql", "markdown"] as ExportFormat[]
  ).map((format) => ({
    label: t("db.exportAs", { format: EXPORT_NAMES[format] }),
    icon: Download,
    onClick: async () => {
      const contents = formatResult(scoped, format, kind, insertTarget(statementSource(active.statement), kind));
      const saved = await saveTextFile(`${fileName}.${EXPORT_EXTENSIONS[format]}`, contents).catch(
        () => null,
      );
      if (saved) {
        useToastStore.getState().pushToast(t("db.exported", { path: saved }), "success");
      }
    },
  }));
  exportItems.push(xlsxItem(scoped, fileName));
  exportItems.unshift(
    {
      label: t("db.copyAsCsv"),
      icon: Copy,
      onClick: () => void navigator.clipboard.writeText(formatResult(scoped, "csv", kind)),
      separated: false,
    },
    ...copyFormats(scoped, kind, insertTarget(statementSource(active.statement), kind)),
  );
  if (exportItems[5]) exportItems[5] = { ...exportItems[5], separated: true };
  // The whole result, not the rows the limit let through: the statement runs again on this
  // console's session and every row goes straight to the file. Only for a result that has columns —
  // and the backend refuses a statement that would write, since exporting runs it a second time.
  if (active.columns.length > 0 && !active.error) {
    (["csv", "json"] as const).forEach((format, index) =>
      exportItems.push({
        label: t("db.exportAllAs", { format: EXPORT_NAMES[format] }),
        icon: Download,
        separated: index === 0,
        onClick: () => void useDbStore.getState().exportAll(tab.id, format),
      }),
    );
  }

  const openRecords = () => {
    const indexes = chosen.length > 0 ? chosen : active.rows.map((_, index) => index);
    if (indexes.length === 0) return;
    openModal({
      kind: "records",
      title: statementSource(active.statement) ?? t("db.queryResult"),
      engine: kind,
      // No keys: a console result is whatever the statement projected, and an arbitrary query has
      // no one table to resolve a primary key or a reference against. What is still markable is
      // what the engine names by convention — `_id`, IRIS's `ID` — and the model handles that.
      columns: active.columns,
      records: indexes.map((index) => ({ index, values: active.rows[index] ?? [] })),
    });
  };

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col">
      {tab.running && (
        <div role="status" className="flex shrink-0 items-center gap-2 border-b border-[var(--cf-border)] bg-[var(--cf-accent-soft)] px-2 py-1 text-note text-[var(--cf-text)]">
          <Loader2 size={12} className="shrink-0 animate-spin text-[var(--cf-accent)]" />
          <span className="min-w-0 flex-1 truncate">
            {t("db.running")} · <Elapsed since={tab.startedAt} /> · {t("db.runningKept")}
          </span>
          <button type="button" onClick={() => void store.cancelRun(tab.id)} className={buttonClass({ variant: "ghost", size: "sm" })}>
            {t("db.cancel")}
          </button>
        </div>
      )}
      {tab.heldRows != null && transaction !== "none" && <HeldBanner tab={tab} rows={tab.heldRows} />}

      <div
        aria-busy={tab.running}
        className={`flex min-h-0 flex-1 flex-col transition-opacity duration-150 ${tab.running ? "opacity-50" : ""}`}
      >
      {/* Result tabs — the pinned ones first, then one per statement of the last run. Named after
          the table each reads: «3» said nothing about what was behind it. */}
      {(results.length > 1 || pins.length > 0) && (
        <div className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-[var(--cf-border)] px-1.5 py-1">
          {pins.map((entry) => (
            <ResultTab
              key={entry.id}
              active={entry === pin}
              pinned
              title={entry.entry.statement}
              label={`${nameOf(entry.entry)} · ${sizeOf(entry.entry)}`}
              onClick={() => store.updateConsole(tab.id, { activePin: entry.id })}
            />
          ))}
          {results.map((entry, index) =>
            pins.some((held) => held.entry === entry) ? null : (
              <ResultTab
                key={index}
                active={!pin && index === tab.activeResult}
                failed={entry.error !== null}
                title={entry.statement}
                label={`${nameOf(entry)} · ${sizeOf(entry)}`}
                onClick={() => store.updateConsole(tab.id, { activeResult: index, activePin: null })}
              />
            ),
          )}
        </div>
      )}

      {/* Status line */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap border-b border-[var(--cf-border)] px-2 py-1 text-meta text-[var(--cf-text-muted)]">
        {results.length <= 1 && pins.length === 0 && !active.error && statementSource(active.statement) && (
          <span className="max-w-[180px] truncate font-medium text-[var(--cf-text)]" title={active.statement}>
            {nameOf(active)}
          </span>
        )}
        <span className="tabular-nums">{formatDuration(active.duration_ms)}</span>
        {/* How the batch as a whole went, next to how the selected statement went. Without it a run
            of twenty writes is twenty numbered tabs and no answer to "did that work" — you would
            have to click each one. Counted over the results that came *back*: the engines stop at
            the first failure, so a batch that broke at 5 returns five results and this says four of
            five, which is what actually ran. The tabs are what show which one broke. */}
        {!pin && results.length > 1 && (
          <>
            <span className="tabular-nums">
              {t("db.batchOk", {
                n: String(results.length - failedCount),
                total: String(results.length),
              })}
            </span>
            {failedCount > 0 && (
              <span className="tabular-nums text-[var(--cf-danger)]">
                {t("db.batchFailed", { n: String(failedCount) })}
              </span>
            )}
          </>
        )}
        {active.rows_affected !== null ? (
          <span className="tabular-nums">
            {t(counts.affected, { n: formatCount(active.rows_affected) })}
          </span>
        ) : (
          <span className="tabular-nums">
            {t(counts.n, { n: formatCount(active.rows.length) })}
          </span>
        )}
        {active.truncated && (
          <span
            title={t("db.truncatedHint")}
            className="flex items-center gap-1 whitespace-nowrap text-[var(--cf-warning)]"
          >
            <AlertTriangle size={11} />
            {t("db.moreRows")}
          </span>
        )}
        {canFetchMore && (
          <button
            type="button"
            disabled={tab.running}
            onClick={() => void store.fetchMoreRows(tab.id)}
            className="whitespace-nowrap text-note font-medium text-[var(--cf-accent)] hover:underline disabled:opacity-50"
          >
            {t("db.fetchMore")}
          </button>
        )}
        {change && (
          <span className="truncate">
            {change.kind === "same"
              ? t("db.changeSame")
              : change.kind === "rows"
                ? t("db.changeRows", { n: formatCount(change.before) })
                : change.kind === "values"
                  ? t(change.rows === 1 ? "db.changeValuesOne" : "db.changeValues", { n: formatCount(change.rows) })
                  : t("db.changeColumns")}
          </span>
        )}
        {chosen.length > 0 && (
          <span className="rounded bg-[color-mix(in_oklab,var(--cf-accent)_16%,transparent)] px-1.5 py-[1px] text-meta font-medium text-[var(--cf-text)]">
            {t(counts.selected, { n: String(chosen.length) })}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {!active.error && (active.columns.length > 0 || active.documents.length > 0) && (
            <ToolbarButton
              onClick={() => store.togglePin(tab.id, pin ? { pin: pin.id } : { index: Math.min(tab.activeResult, results.length - 1) })}
              active={isPinned}
              title={isPinned ? t("db.unpinResult") : t("db.pinResult")}
            >
              {isPinned ? <PinOff size={12} /> : <Pin size={12} />}
            </ToolbarButton>
          )}
          <ToolbarButton
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setMenu({ x: rect.right - 220, y: rect.bottom + 2, items: resultsLayoutItems(t, useDbPrefsStore.getState().resultsLayout) });
            }}
            title={t("db.resultsLayout")}
          >
            {beside ? <Columns2 size={12} /> : <Rows2 size={12} />}
          </ToolbarButton>
          {active.documents.length > 0 && (
            <>
              <ToolbarButton
                onClick={() => setUi(tab.id, { docView: "documents" })}
                active={docView === "documents"}
                title={t("db.documentList")}
              >
                <List size={12} />
              </ToolbarButton>
              <ToolbarButton
                onClick={() => setUi(tab.id, { docView: "json" })}
                active={docView === "json"}
                title={t("db.showJson")}
              >
                <Braces size={12} />
              </ToolbarButton>
              <ToolbarButton
                onClick={() => setUi(tab.id, { docView: "grid" })}
                active={docView === "grid"}
                title={t("db.showGrid")}
              >
                <Table2 size={12} />
              </ToolbarButton>
            </>
          )}
          {active.columns.length > 0 && !active.error && (
            <ToolbarButton
              onClick={() => setChart((current) => !current)}
              active={chart}
              disabled={active.rows.length === 0}
              title={t("db.chart.toggle")}
            >
              <BarChart3 size={12} />
            </ToolbarButton>
          )}
          <ToolbarButton
            onClick={openRecords}
            disabled={active.rows.length === 0}
            title={chosen.length > 0 ? t("db.viewRecordsSelected") : t("db.viewRecordsAll")}
          >
            <Rows3 size={12} />
          </ToolbarButton>
          <ToolbarButton
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setMenu({ x: rect.right - 180, y: rect.bottom + 2 });
            }}
            disabled={active.rows.length === 0}
            title={
              chosen.length > 0
                ? t("db.exportSelectedN", { n: String(chosen.length) })
                : t("db.export")
            }
            shortcut={chord("db.export")}
          >
            <Download size={12} />
          </ToolbarButton>
        </div>
      </div>

      {active.error ? (
        <QueryError
          key={active.statement + active.error}
          tab={tab}
          entry={active}
          place={placeOf(active)}
          alone={results.length === 1}
          onRetry={() => void store.runConsole(tab.id, active.statement)}
        />
      ) : active.documents.length > 0 && docView !== "grid" ? (
        docView === "documents" ? (
          <DocumentList documents={active.documents} />
        ) : (
          <DocumentsView id={tab.id} documents={active.documents} />
        )
      ) : active.columns.length === 0 && active.documents.length === 0 ? (
        /* A statement that succeeded and projected nothing — an INSERT, a DELETE, a CREATE TABLE.
           The grid's own empty state ("returned no columns") is *true* here and reads as a failure,
           which is the wrong answer to the only question being asked: did it work. It did, so the
           panel says so, and the row count that was already in the status line above is repeated
           here because that line is a strip of grey 11px numbers nobody reads after a write. */
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 p-3 text-center">
          <Check size={20} className="text-[var(--cf-success)]" />
          <p className="text-body font-medium text-[var(--cf-text)]">
            {active.rows_affected !== null
              ? t(counts.affected, { n: formatCount(active.rows_affected) })
              : t("db.statementOk")}
          </p>
          <p className="max-w-[30rem] text-note leading-snug text-[var(--cf-text-muted)]">
            {t("db.statementOkHint")}
          </p>
        </div>
      ) : chart ? (
        <div className="min-h-0 flex-1">
          <ResultChart columns={active.columns} rows={scoped.rows} />
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <ResultGrid
            engine={kind}
            columns={active.columns}
            rows={active.rows}
            // Per tab, for the same reason the data tab's are — one panel instance serves every
            // console, so widths held in the grid were applied by column name across all of them.
            widths={tab.ui.widths}
            columnLayout={tab.ui.columns}
            onColumnLayout={(columns) => setUi(tab.id, { columns })}
            onWidths={(widths) => setUi(tab.id, { widths })}
            // A console result is read-only — it is whatever the statement returned, not a table
            // with a primary key to write back through — so `onSet` is null and the menu comes out
            // as Copy alone. The three editing entries belong to the data tab, where there is
            // something to save them to.
            onCellContextMenu={(row, column, event) => {
              const columnIndex = active.columns.findIndex((entry) => entry.name === column);
              setMenu({
                x: event.clientX,
                y: event.clientY,
                items: cellMenuItems({ value: active.rows[row]?.[columnIndex] ?? null, onSet: null }, t),
              });
            }}
            selectedRows={selected}
            onSelectRow={selectRow}
            onSelectRange={selectRange}
            onSelectAllRows={(on) => {
              anchor.current = null;
              setSelected(on ? new Set(active.rows.map((_, index) => index)) : new Set());
            }}
          />
        </div>
      )}

      {/* Server chatter. Below the grid, not instead of it: a procedure that returns rows *and*
          raises notices should show both. */}
      {active.messages.length > 0 && <Messages messages={active.messages} />}
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items ?? exportItems}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

function ResultTab({
  active,
  pinned = false,
  failed = false,
  title,
  label,
  onClick,
}: {
  active: boolean;
  pinned?: boolean;
  failed?: boolean;
  title: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`flex h-[22px] max-w-[240px] shrink-0 items-center gap-1 rounded-md px-2 text-note font-medium tabular-nums ${
        active ? "bg-[var(--cf-accent-soft)] text-[var(--cf-accent)]" : "text-[var(--cf-text-muted)] hover:bg-[var(--cf-hover)]"
      } ${failed ? "text-[var(--cf-danger)]" : ""}`}
    >
      {pinned && <Pin size={11} aria-hidden className="shrink-0" />}
      {failed && <AlertTriangle size={12} aria-hidden className="shrink-0" />}
      <span className="truncate">{label}</span>
    </button>
  );
}

function Messages({ messages }: { messages: string[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="shrink-0 border-t border-[var(--cf-border)]">
      <button
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-left text-meta text-[var(--cf-text-muted)] hover:text-[var(--cf-text)]"
      >
        {t("db.serverMessages", { n: String(messages.length) })}
      </button>
      {open && (
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words px-2 pb-1 font-mono text-meta text-[var(--cf-text-muted)]">
          {messages.join("\n")}
        </pre>
      )}
    </div>
  );
}

/** `schema.table`, or just the name where there is no schema. Here rather than in each panel so the
 * tab strip, the data grid's toolbar and the generated `SELECT` all name an object the same way. */
export function nodeLabel(node: DbNodeRef): string {
  return node.schema ? `${node.schema}.${node.name ?? ""}` : (node.name ?? "");
}

/**
 * The console's session is inside a transaction — said where the Run button is, because that is
 * where the next statement is about to join it.
 *
 * Its own session now (see `DbLane`), so what is open here stays open until this console ends it:
 * the grid's Apply no longer commits it by accident, and an aborted one no longer blocks the rest of
 * the workspace. Aborted offers Rollback alone — Postgres answers a COMMIT there with a rollback
 * anyway, and a button labelled Commit that rolls back is a lie.
 */
function TransactionChip({
  state,
  busy,
  onCommit,
  onRollback,
}: {
  state: "open" | "aborted";
  busy: boolean;
  onCommit: () => void;
  onRollback: () => void;
}) {
  const t = useT();
  const aborted = state === "aborted";
  const tone = aborted ? "var(--cf-danger)" : "var(--cf-warning)";
  return (
    <span
      className="mr-1 flex h-7 shrink-0 items-center gap-0.5 rounded-md border px-1"
      style={{ borderColor: `color-mix(in oklab, ${tone} 45%, transparent)` }}
    >
      <Tooltip label={aborted ? t("db.txAborted") : t("db.txOpen")} description={aborted ? t("db.txAbortedHint") : t("db.txOpenHint")}>
        <span className="flex items-center gap-1 px-0.5 text-meta font-medium" style={{ color: tone }}>
          {aborted ? <AlertTriangle size={11} /> : <Layers size={11} />}
          <span className="hidden @[540px]:inline @[680px]:hidden @[900px]:inline">{aborted ? t("db.txAborted") : t("db.txOpen")}</span>
        </span>
      </Tooltip>
      {!aborted && (
        <ToolbarButton onClick={onCommit} disabled={busy} title={t("db.txCommit")}>
          <Check size={12} />
        </ToolbarButton>
      )}
      <ToolbarButton onClick={onRollback} disabled={busy} title={t("db.txRollback")}>
        <Undo2 size={12} />
      </ToolbarButton>
    </span>
  );
}

/** Which plan format `PlanView` should read for an engine — see `lib/db/planTree`. */
function planEngine(kind: DbKind): PlanEngine {
  switch (kind) {
    case "postgres":
    case "supabase":
      return "postgres";
    case "mysql":
    case "mariadb":
      return "mysql";
    case "sqlite":
      return "sqlite";
    case "sqlserver":
      return "mssql";
    case "oracle":
      return "oracle";
    default:
      return "other";
  }
}

/** A hint with the action's current key after it — read from the registry, so a rebind shows. */
function withChord(text: string, key: string | null): string {
  return key ? `${text} — ${key}` : text;
}
