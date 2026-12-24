import { useDbCommandStore } from "../state/dbCommandStore";
import { useDbModalStore } from "../state/dbModalStore";
import { useUiStore } from "../state/uiStore";
import type { TranslationKey } from "./i18n/translations";
import { closePage, openAssistant, openPage, toggleSidebar } from "./appActions";
import { newConsoleHere } from "./db/newConsole";
import { defineShortcuts, type InlineLabel, type ShortcutDef } from "./shortcutTypes";

/**
 * Every command with a key, in one list: what the dispatcher runs, Settings › Shortcuts shows and lets
 * the user rebind, and the tooltips read. A command without a `run` acts on state that lives in the
 * component that draws it, which registers a handler for it (`useShortcutHandlers`).
 */

const send = (command: Parameters<ReturnType<typeof useDbCommandStore.getState>["send"]>[0]) => () =>
  useDbCommandStore.getState().send(command);

const ALL_SHORTCUTS = defineShortcuts([
  // ── The app ─────────────────────────────────────────────────────────────────────────────────
  {
    id: "app.palette",
    group: "app", scope: "global",
    label: { es: "Buscar y ejecutar", en: "Search and run" },
    defaultChord: "Mod+K",
    run: () => useUiStore.getState().openPalette(),
  },
  {
    id: "app.settings",
    group: "app", scope: "global",
    label: { es: "Ajustes", en: "Settings" },
    defaultChord: "Mod+,",
    run: () => useUiStore.getState().openSettings(),
  },
  {
    id: "app.shortcuts",
    group: "app", scope: "global",
    label: { es: "Atajos de teclado", en: "Keyboard shortcuts" },
    defaultChord: "Mod+Alt+K",
    run: () => useUiStore.getState().openSettings("shortcuts"),
  },
  {
    id: "app.zoomIn",
    group: "app", scope: "global",
    label: { es: "Acercar", en: "Zoom in" },
    defaultChord: ["Mod+=", "Mod++", "Mod+Shift+="],
    run: () => useUiStore.getState().stepZoom(1),
  },
  {
    id: "app.zoomOut",
    group: "app", scope: "global",
    label: { es: "Alejar", en: "Zoom out" },
    defaultChord: "Mod+-",
    run: () => useUiStore.getState().stepZoom(-1),
  },
  {
    id: "app.zoomReset",
    group: "app", scope: "global",
    label: { es: "Tamaño original", en: "Actual size" },
    defaultChord: "Mod+0",
    run: () => useUiStore.getState().stepZoom(0),
  },
  {
    id: "view.database",
    group: "app", scope: "global",
    label: { es: "Ir a los datos", en: "Go to the data" },
    defaultChord: "Mod+1",
    run: closePage,
  },
  {
    id: "view.messaging",
    group: "app", scope: "global",
    label: { es: "Ir a Mensajería", en: "Go to Messaging" },
    defaultChord: "Mod+2",
    run: () => openPage("messaging"),
  },
  {
    id: "app.toggleSidebar",
    group: "app", scope: "global",
    label: { es: "Mostrar u ocultar el panel lateral", en: "Show or hide the side panel" },
    defaultChord: "Mod+B",
    run: toggleSidebar,
  },

  // ── The database workspace ──────────────────────────────────────────────────────────────────
  { id: "db.newConsole", group: "database", scope: "db", labelKey: "db.newConsole", defaultChord: "Mod+N", run: newConsoleHere },
  {
    id: "db.connections",
    group: "database", scope: "db",
    labelKey: "db.dataSources",
    defaultChord: "Mod+Alt+C",
    run: () => useDbModalStore.getState().openDbModal({ kind: "connections" }),
  },
  {
    id: "db.objectSearch",
    group: "database", scope: "db",
    labelKey: "db.objectSearch",
    defaultChord: "Mod+P",
    run: () => useDbModalStore.getState().openDbModal({ kind: "objectSearch" }),
  },
  { id: "db.refresh", group: "database", scope: "db", labelKey: "db.refresh", defaultChord: "Mod+R", run: send("refresh") },
  { id: "db.filter", group: "database", scope: "db", labelKey: "db.filter", defaultChord: "Mod+Alt+F", run: send("filter") },
  { id: "db.apply", group: "database", scope: "db", labelKey: "db.apply", defaultChord: "Mod+Alt+Enter", run: send("apply") },
  { id: "db.askAi", group: "database", scope: "global", labelKey: "db.askAi", defaultChord: "Mod+I", run: () => openAssistant() },
  {
    id: "editor.save",
    group: "database", scope: "db",
    label: { es: "Guardar la consola", en: "Save the console" },
    defaultChord: "Mod+S",
  },
  { id: "editor.closeTab", group: "database", scope: "db", labelKey: "db.closeTab", defaultChord: "Mod+W" },

  // ── Database: the console ───────────────────────────────────────────────────────────────────
  {
    id: "db.run",
    group: "database", scope: "db.console",
    label: { es: "Ejecutar la sentencia", en: "Run the statement" },
    defaultChord: "Mod+Enter",
  },
  {
    id: "db.runAll",
    group: "database", scope: "db.console",
    label: { es: "Ejecutar todo", en: "Run all" },
    defaultChord: "Mod+Shift+Enter",
  },
  {
    id: "db.cancel",
    group: "database", scope: "db",
    label: { es: "Cancelar la consulta", en: "Cancel the query" },
    defaultChord: "Escape",
  },
  {
    id: "db.format",
    group: "database", scope: "db",
    label: { es: "Formatear SQL", en: "Format SQL" },
    defaultChord: "Alt+Shift+F",
    // ⌥⇧F types a glyph on a Mac: the console is a Monaco editor, which is a text field to the guard.
    allowInText: true,
  },
  {
    id: "db.explain",
    group: "database", scope: "db",
    label: { es: "Explicar el plan", en: "Explain the plan" },
    defaultChord: "Mod+Shift+E",
  },
  {
    id: "db.changeScope",
    group: "database", scope: "db",
    label: { es: "Cambiar de base de datos o esquema", en: "Change database or schema" },
    defaultChord: "Mod+E",
  },
  {
    id: "db.revert",
    group: "database", scope: "db",
    label: { es: "Revertir (ROLLBACK o cambios de la grilla)", en: "Revert (ROLLBACK or grid changes)" },
    defaultChord: "Mod+Alt+Backspace",
  },
  {
    id: "db.nextTab",
    group: "database", scope: "db",
    label: { es: "Pestaña siguiente", en: "Next tab" },
    defaultChord: { mac: "Ctrl+Tab", win: "Mod+Tab" },
  },
  {
    id: "db.prevTab",
    group: "database", scope: "db",
    label: { es: "Pestaña anterior", en: "Previous tab" },
    defaultChord: { mac: "Ctrl+Shift+Tab", win: "Mod+Shift+Tab" },
  },

  // ── Database: results ───────────────────────────────────────────────────────────────────────
  {
    id: "db.export",
    group: "database", scope: "db",
    label: { es: "Exportar resultados", en: "Export results" },
    defaultChord: "Mod+Shift+S",
  },
  {
    id: "db.newRow",
    group: "database", scope: "db",
    label: { es: "Nueva fila", en: "New row" },
    defaultChord: "Mod+Shift+N",
  },
  {
    id: "db.find",
    group: "database", scope: "db",
    label: { es: "Buscar en el resultado", en: "Find in the result" },
    defaultChord: "Mod+F",
  },
  {
    id: "db.deleteRows",
    group: "database", scope: "db",
    label: { es: "Marcar las filas seleccionadas para borrar", en: "Mark the selected rows for deletion" },
    // Bare keys: the typing guard keeps them out of every field, which is what the hand-written
    // listener this replaced checked for by tag name.
    defaultChord: ["Delete", "Backspace"],
  },
  {
    id: "db.setNull",
    group: "database", scope: "db.grid",
    label: { es: "Poner NULL en la celda", en: "Set the cell to NULL" },
    defaultChord: ["Mod+Backspace", "Mod+Delete"],
  },
  {
    id: "db.copyRows",
    group: "database", scope: "db.grid",
    label: { es: "Copiar las filas seleccionadas", en: "Copy the selected rows" },
    defaultChord: "Mod+C",
  },
  {
    id: "db.nextPage",
    group: "database", scope: "db.grid",
    label: { es: "Página siguiente", en: "Next page" },
    defaultChord: "Alt+ArrowRight",
  },
  {
    id: "db.prevPage",
    group: "database", scope: "db.grid",
    label: { es: "Página anterior", en: "Previous page" },
    defaultChord: "Alt+ArrowLeft",
  },

  // ── Database: the explorer and the record view ──────────────────────────────────────────────
  {
    id: "db.newConnection",
    group: "database", scope: "db.explorer",
    label: { es: "Nueva conexión", en: "New connection" },
    defaultChord: "Mod+Shift+N",
  },
  {
    id: "db.moveConnectionUp",
    group: "database", scope: "db.explorer",
    label: { es: "Subir la conexión", en: "Move the connection up" },
    defaultChord: "Alt+ArrowUp",
  },
  {
    id: "db.moveConnectionDown",
    group: "database", scope: "db.explorer",
    label: { es: "Bajar la conexión", en: "Move the connection down" },
    defaultChord: "Alt+ArrowDown",
  },
  {
    id: "db.recordsSearch",
    group: "database", scope: "db.records",
    label: { es: "Buscar un campo", en: "Find a field" },
    defaultChord: "/",
  },
]);

export type ShortcutId = (typeof ALL_SHORTCUTS)[number]["id"];
export type ShortcutGroup = "app" | "database";

export interface ShortcutCommand extends ShortcutDef {
  id: ShortcutId;
}

export const SHORTCUT_GROUPS: Record<ShortcutGroup, InlineLabel> = {
  app: { es: "Aplicación", en: "Application" },
  database: { es: "Bases de datos", en: "Databases" },
};

export const SHORTCUT_COMMANDS: readonly ShortcutCommand[] = ALL_SHORTCUTS as readonly ShortcutCommand[];
export const SHORTCUT_BY_ID = new Map<string, ShortcutCommand>(SHORTCUT_COMMANDS.map((c) => [c.id, c]));

/** A command's name in the language on screen. */
export function shortcutName(
  command: Pick<ShortcutDef, "id" | "label" | "labelKey">,
  t: (key: TranslationKey) => string,
  language: "es" | "en",
): string {
  return command.labelKey ? t(command.labelKey) : (command.label?.[language] ?? command.id);
}
