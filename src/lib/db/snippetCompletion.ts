import type { languages as MonacoLanguages } from "monaco-editor";
import { monaco } from "../monacoSetup";
import { ensureDbPrefsLoaded, useDbPrefsStore } from "../../state/dbPrefsStore";
import { snippetsFor, type DbSnippet } from "./snippets";
import { textBeforeCursor } from "./sqlCompletion";
import { dialectOf, isReserved, slotAt } from "./sqlSlot";

/**
 * Offers the console's snippets in the completion list, beside the catalog's names.
 *
 * A provider of its own rather than a branch in `sqlCompletion`: the Mongo and Redis consoles get
 * snippets too, and those languages have no catalog provider. Same selector score as the SQL one,
 * so Monaco asks both and merges the lists. Only for `cf-db:` models — the editor's `.sql` files
 * are someone's repository, not this console.
 */
const LANGUAGES: { monaco: string; console: "sql" | "javascript" | "redis" }[] = [
  { monaco: "sql", console: "sql" },
  { monaco: "javascript", console: "javascript" },
  { monaco: "shell", console: "redis" },
];

/**
 * Whether a snippet can go where the cursor is: one that starts a statement at the start of one, a
 * `JOIN` after a table, and one that is just an expression wherever a value goes. After a `FROM` none is
 * what comes next, and they sat above the tables.
 */
function fits(snippet: DbSnippet, before: string): boolean {
  const slot = slotAt(before, dialectOf("jdbc"));
  const first = /^\s*([A-Za-z]+)/.exec(snippet.body)?.[1].toUpperCase() ?? "";
  if (slot.keywords.some((keyword) => keyword.split(" ")[0] === first)) return true;
  if (isReserved(first) || slot.relations) return false;
  return slot.columns || slot.keywords[0] === "SELECT";
}

let installed = false;

export function installSnippetCompletions(): void {
  if (installed) return;
  installed = true;
  ensureDbPrefsLoaded();
  for (const language of LANGUAGES) {
    const provider: MonacoLanguages.CompletionItemProvider = {
      provideCompletionItems(model, position) {
        if (model.uri.scheme !== "cf-db") return { suggestions: [] };
        const word = model.getWordUntilPosition(position);
        // Right after a dot the next word is a name (`schema.`, `alias.`, `db.collection.`), never
        // the start of a statement: a snippet there only crowds out — or stands in for — the names.
        const before = model.getValueInRange({ startLineNumber: position.lineNumber, startColumn: Math.max(1, word.startColumn - 1), endLineNumber: position.lineNumber, endColumn: word.startColumn });
        if (before === ".") return { suggestions: [] };
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        const text = language.console === "sql" ? textBeforeCursor(model, position) : null;
        const all = snippetsFor(useDbPrefsStore.getState().snippets, language.console);
        const suggestions = (text === null ? all : all.filter((snippet) => fits(snippet, text))).map((snippet) => ({
          label: { label: snippet.prefix, description: snippet.description },
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: snippet.body,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: { value: "```\n" + snippet.body + "\n```" },
          // Ahead of keywords that share the letters: a prefix is typed on purpose.
          sortText: `0${snippet.prefix}`,
          range,
        }));
        return { suggestions };
      },
    };
    monaco.languages.registerCompletionItemProvider(language.monaco, provider);
  }
}
