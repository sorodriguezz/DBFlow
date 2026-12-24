import { invoke } from "./invoke";

export interface PreviewWorkspace {
  id: string;
  name: string;
  /** The workspace of this app with the same name, which the rows would go into. */
  existing: string | null;
}

export interface PreviewConnection {
  id: string;
  workspace_id: string;
  name: string;
  group_name: string;
  kind: string;
  consoles: number;
  /** Same name, group and engine as one already here. */
  conflict: boolean;
  /** What would change on the way in, as codes — see `noteText` in `ImportDialog`. */
  notes: string[];
  /** Why it can't be brought in, when it can't. */
  problem: string | null;
}

export interface ImportPreview {
  workspaces: PreviewWorkspace[];
  connections: PreviewConnection[];
  messaging: PreviewConnection[];
  history: number;
  /** Preferences and snippets, in a backup of this app. */
  settings: number;
  warnings: string[];
}

export interface ImportRequest {
  path: string;
  connections: string[];
  messaging: string[];
  /** Everything into this workspace; `null` keeps the source's, matched by name or created. */
  workspace_id: string | null;
  on_conflict: "skip" | "copy";
  /** Keeps the certificate and key paths: for a copy made on this same computer. */
  keep_paths: boolean;
  include_history: boolean;
  include_settings: boolean;
}

export interface ImportedItem {
  name: string;
  kind: string;
  notes: string[];
}

/** Names and counts only — it can be pasted in a ticket. */
export interface ImportReport {
  workspaces_created: string[];
  connections: ImportedItem[];
  messaging: ImportedItem[];
  skipped: ImportedItem[];
  consoles: number;
  history: number;
  settings: number;
}

export const importPreview = (path: string) => invoke<ImportPreview>("import_preview", { path });
export const importRun = (request: ImportRequest) => invoke<ImportReport>("import_run", { request });
/** Asks where, and writes every connection and console there — no password, no history. */
export const backupExport = (defaultName: string) => invoke<string | null>("backup_export", { defaultName });
