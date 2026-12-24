import type { DbQueryHistoryEntry } from "../../types/database";
import type { DbSqlLogEntry } from "../../state/dbStore";

/**
 * Where a statement came from. The console's and the assistant's are saved; the ones the app sends by
 * itself — opening a table, applying an edit, reading a schema — last as long as the session.
 */
export type HistoryOrigin = "console" | "ai" | DbSqlLogEntry["source"];

/** A statement that ran, saved or of this session, read the same way. */
export interface HistoryEntry {
  id: string;
  saved: boolean;
  origin: HistoryOrigin;
  connectionId: string;
  connectionName: string;
  database: string;
  /** Empty when the server was never reached. */
  statement: string;
  at: Date | null;
  durationMs: number | null;
  rows: number | null;
  /** Empty when it succeeded. */
  error: string;
}

/** One line of the history: an entry, and how many times in a row it ran. */
export interface HistoryLine {
  entry: HistoryEntry;
  /** Every entry this line stands for, so deleting it deletes them all. */
  entries: HistoryEntry[];
}

export interface HistoryDay {
  /** Local `YYYY-MM-DD`; empty when the entry carries no readable date. */
  key: string;
  /** The day itself, for the caller to write in the user's language. */
  date: Date | null;
  lines: HistoryLine[];
}

export type HistoryFilter = "all" | "console" | "errors";

/** The stored timestamp as a date. SQLite's `YYYY-MM-DD HH:MM:SS` is UTC and says so nowhere. */
export function historyDate(ranAt: string): Date | null {
  const text = ranAt.trim();
  if (!text) return null;
  const iso = /^\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(text) ? `${text.replace(" ", "T")}Z` : text;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The saved history and this session's own statements in one list, newest first. */
export function mergeHistory(saved: readonly DbQueryHistoryEntry[], session: readonly DbSqlLogEntry[]): HistoryEntry[] {
  const all: HistoryEntry[] = [
    // Newest last in the session: turned round, so that two of the same instant keep their order.
    ...[...session].reverse().map((entry) => ({
      id: entry.id,
      saved: false,
      origin: entry.source,
      connectionId: entry.connectionId,
      connectionName: entry.connectionName,
      database: entry.database,
      statement: entry.sql,
      at: new Date(entry.at),
      durationMs: entry.durationMs,
      rows: entry.rows,
      error: entry.error ?? "",
    })),
    ...saved.map((entry) => ({
      id: entry.id,
      saved: true,
      origin: entry.source === "ai" ? ("ai" as const) : ("console" as const),
      connectionId: entry.connection_id,
      connectionName: entry.connection_name,
      database: entry.database_name,
      statement: entry.statement,
      at: historyDate(entry.ran_at),
      durationMs: entry.duration_ms,
      rows: entry.row_count,
      error: entry.error,
    })),
  ];
  // The ones with no date go last.
  return all.sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
}

export function groupHistory(
  history: readonly HistoryEntry[],
  { query = "", filter = "all", connectionId = "" }: { query?: string; filter?: HistoryFilter; connectionId?: string } = {},
): HistoryDay[] {
  const needle = query.trim().toLowerCase();
  const days: HistoryDay[] = [];
  for (const entry of history) {
    if (filter === "errors" && !entry.error) continue;
    if (filter === "console" && entry.origin !== "console") continue;
    if (connectionId && entry.connectionId !== connectionId) continue;
    if (needle && ![entry.statement, entry.connectionName, entry.error].some((text) => text.toLowerCase().includes(needle))) continue;
    const key = entry.at ? dayKey(entry.at) : "";
    let day = days[days.length - 1];
    if (!day || day.key !== key) days.push((day = { key, date: entry.at, lines: [] }));
    const last = day.lines[day.lines.length - 1];
    if (
      last &&
      last.entry.origin === entry.origin &&
      last.entry.connectionId === entry.connectionId &&
      last.entry.database === entry.database &&
      last.entry.statement.trim() === entry.statement.trim() &&
      // A failure and a success are not the same line: the one that failed has to stay visible.
      Boolean(last.entry.error) === Boolean(entry.error)
    ) {
      last.entries.push(entry);
    } else day.lines.push({ entry, entries: [entry] });
  }
  return days;
}
