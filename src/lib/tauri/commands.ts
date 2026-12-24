import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "./invoke";
import type { Workspace } from "../../types/domain";

// ── Settings ────────────────────────────────────────────────────────────────────────────────────

/** The settings table, read once: every store asks for its keys while the window starts. */
let stored: Promise<Record<string, string>> | null = null;
/** Writes in flight per key, so the last value set is the last one written. */
const writes = new Map<string, Promise<unknown>>();

function settings(): Promise<Record<string, string>> {
  stored ??= invoke<Record<string, string>>("settings_all").catch((error) => {
    stored = null;
    throw error;
  });
  return stored;
}

/** Forgets what was read, after something other than this window wrote the table. */
export function forgetSettings(): void {
  stored = null;
}

export async function getSetting(key: string): Promise<string | null> {
  return (await settings())[key] ?? null;
}

/** The settings among `keys` that were ever set. */
export async function getSettings(keys: string[]): Promise<Record<string, string>> {
  const all = await settings();
  return Object.fromEntries(keys.filter((key) => key in all).map((key) => [key, all[key]]));
}

export async function setSetting(key: string, value: string): Promise<void> {
  if (stored) (await stored.catch(() => ({}) as Record<string, string>))[key] = value;
  const before = writes.get(key) ?? Promise.resolve();
  const write = before.catch(() => {}).then(() => invoke<void>("settings_set", { key, value }));
  writes.set(key, write);
  await write;
}

// ── The app ─────────────────────────────────────────────────────────────────────────────────────

export interface AppInfo {
  version: string;
  platform: "macos" | "windows" | "linux";
  arch: string;
  data_dir: string;
  /** This build can replace itself with a newer one. */
  updates: boolean;
}

export const appInfo = () => invoke<AppInfo>("app_info");
/** The window can now answer `app:close-requested`. */
export const appDrawn = () => invoke<void>("app_drawn");
export const appReady = () => invoke<void>("app_ready");
export const appQuit = () => invoke<void>("app_quit");
/** The newer version there is, or `null`. */
export const updateCheck = () => invoke<string | null>("update_check");
export const updateDownload = () => invoke<void>("update_download");
/** Installs what was downloaded and opens the app again: it only answers when it couldn't. */
export const updateInstall = () => invoke<void>("update_install");

export const workspacesList = () => invoke<Workspace[]>("workspaces_list");
export const workspaceCreate = (name: string, color: string) =>
  invoke<Workspace>("workspace_create", { name, color });
export const workspaceUpdate = (id: string, name: string, color: string) =>
  invoke<void>("workspace_update", { id, name, color });
export const workspaceDelete = (id: string) => invoke<void>("workspace_delete", { id });

/** The workspaces a set of rows is shared with, beside the one they live in. */
export const scopeSharesOf = (rowIds: string[]) => invoke<string[]>("db_shares_of", { rowIds });

// ── The system ──────────────────────────────────────────────────────────────────────────────────

/** Opens a web page in the user's browser. Only web pages: the capability allows nothing else. */
export const openExternalUrl = (url: string) => openUrl(url);
export const clipboardWriteText = (text: string) => invoke<void>("clipboard_write_text", { text });
export const clipboardReadText = () => invoke<string>("clipboard_read_text");
/** Shows a file in Finder, the Explorer or the file manager. */
export const revealInFileManager = (path: string) => invoke<void>("reveal_path", { path });
