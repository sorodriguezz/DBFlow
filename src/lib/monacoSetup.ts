import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import { setMonacoInstance } from "./monacoInstance";
import { ALL_THEMES, monacoThemeName, tokenRulesFor, type CodeTheme, GROUND } from "./codeThemes";
// Subpaths go through the package's own `exports` map (`./*` → `./esm/vs/*.js`).
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/language/json/json.worker?worker";

/**
 * Monaco from this app's own files, with its workers — imported before anything renders an editor.
 *
 * `@monaco-editor/react` would otherwise fetch the editor from a CDN, which the app's content policy
 * refuses and which would need a network. SQL has no language worker: completion is this app's own
 * (`lib/db/sqlCompletion`), so only the generic worker and JSON's (documents) are bundled.
 */
declare global {
  interface Window {
    MonacoEnvironment?: monaco.Environment;
  }
}

window.MonacoEnvironment = {
  getWorker: (_id, label) => (label === "json" ? new jsonWorker() : new editorWorker()),
};

loader.config({ monaco });
setMonacoInstance(monaco);

// Every editor types into a `<textarea>`: WebView2 alone has the EditContext API, and there every
// "is the user typing?" check would take a keystroke in the editor for one aimed at the page.
monaco.editor.EditorOptions.editContext.defaultValue = false;

const bare = (hex: string) => hex.replace("#", "");

function defineScheme(theme: CodeTheme) {
  const { tokens } = theme;
  const ui = GROUND[theme.mode];
  monaco.editor.defineTheme(monacoThemeName(theme.id), {
    base: theme.mode === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: tokenRulesFor(theme).map((rule) => ({
      token: rule.token,
      foreground: bare(rule.foreground),
      ...(rule.fontStyle ? { fontStyle: rule.fontStyle } : {}),
      ...(rule.token === "" ? { background: bare(ui.surface) } : {}),
    })),
    colors: {
      "editor.background": ui.surface,
      "editor.foreground": tokens.variable,
      "editorLineNumber.foreground": ui.textMuted,
      "editorLineNumber.activeForeground": ui.text,
      "editorCursor.foreground": ui.text,
      "editor.lineHighlightBackground": `${ui.border}55`,
      // Alpha so the selection tints the code rather than hiding it.
      "editor.selectionBackground": `${ui.border}cc`,
      "editor.inactiveSelectionBackground": `${ui.border}80`,
      "editorIndentGuide.background1": ui.border,
      "editorWhitespace.foreground": ui.border,
      "editorWidget.background": ui.surfaceRaised,
      "editorWidget.foreground": ui.text,
      "editorWidget.border": ui.border,
      "editorHoverWidget.background": ui.surfaceRaised,
      "editorHoverWidget.foreground": ui.text,
      "editorHoverWidget.border": ui.border,
      "editorSuggestWidget.background": ui.surfaceRaised,
      "editorSuggestWidget.foreground": ui.text,
      "editorSuggestWidget.border": ui.border,
      "editorSuggestWidget.selectedBackground": ui.border,
      "editorSuggestWidget.selectedForeground": ui.text,
      "editorSuggestWidget.highlightForeground": tokens.keyword,
      // Its own colour, or the picked row keeps Monaco's: pale blue, on our pale grey.
      "editorSuggestWidget.focusHighlightForeground": tokens.keyword,
      "editorSuggestWidget.selectedIconForeground": ui.text,
      "editorGutter.background": ui.surface,
      "input.background": ui.surface,
      "input.foreground": ui.text,
      "input.border": ui.border,
      // The focus is never drawn, here or in the rest of the app.
      focusBorder: "#00000000",
    },
  });
}
// All of them up front: it only stores a rule list, and switching can then never race a definition.
for (const theme of ALL_THEMES) defineScheme(theme);

export { monaco };

/**
 * What every embedded editor needs so its find box, hovers and suggestions aren't clipped at the edge
 * of the pane it sits in: they are drawn in a container on `document.body` instead.
 */
export const OVERFLOW_SAFE_OPTIONS = { fixedOverflowWidgets: true } as const;

// Monaco measures a font once and caches it; the bundled face arrives after the first editor may have
// measured its fallback, which leaves the caret a little further off with every column.
void document.fonts
  ?.load('13px "JetBrains Mono Variable"')
  .then(() => monaco.editor.remeasureFonts())
  .catch(() => {});
