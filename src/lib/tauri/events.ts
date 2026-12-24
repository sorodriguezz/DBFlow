import { listen } from "@tauri-apps/api/event";
import type { OwnModelDownload } from "./ai";
import type { DbDriverProgress } from "../../types/database";

/** A database driver's download — its files, or the Java runtime first. See `datasource/drivers.rs`. */
export const onDbDriverDownload = (handler: (event: DbDriverProgress) => void) =>
  listen<DbDriverProgress>("db:driver-download", (e) => handler(e.payload));
/** How much of a new version of the app is here. */
export const onUpdateProgress = (handler: (progress: { done: number; total: number | null }) => void) =>
  listen<{ done: number; total: number | null }>("update:progress", (e) => handler(e.payload));
/** How the model being downloaded is coming. */
export const onOwnModelProgress = (handler: (download: OwnModelDownload) => void) => listen<OwnModelDownload>("ai:own-model", (e) => handler(e.payload));
