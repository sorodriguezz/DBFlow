import { useEffect, useMemo, useState } from "react";
import { Copy, MessageSquareCode, Network, PencilLine, Search, SquareTerminal, Table2, Trash2, X, type LucideIcon } from "lucide-react";
import { iconButtonClass } from "../common/Button";
import { fieldClass, sectionLabelClass } from "../common/recipes";
import { Segmented } from "../common/Segmented";
import { Select } from "../common/Select";
import { Tooltip } from "../common/Tooltip";
import { ToolFrame } from "../shell/ToolFrame";
import { ToolbarButton, dangerIconButtonClass, formatCount, formatDuration } from "./dbChrome";
import { recordModel } from "../../lib/db/engineModel";
import { dayKey, groupHistory, mergeHistory, type HistoryDay, type HistoryFilter, type HistoryLine, type HistoryOrigin } from "../../lib/db/historyGroups";
import { openFromHistory, useDbStore } from "../../state/dbStore";
import { confirmAction } from "../../state/confirmStore";
import { useLanguageStore, useT } from "../../state/languageStore";

const ORIGIN_ICON: Record<HistoryOrigin, LucideIcon> = {
  console: SquareTerminal,
  ai: MessageSquareCode,
  grid: Table2,
  edit: PencilLine,
  schema: Network,
};

/**
 * Every statement that ran, newest first, by day: what was written in a console, what the assistant
 * ran, and what the app sent by itself to open a table or save an edit. The mark of each line says
 * which. The first two are saved; the rest is this session's.
 *
 * Failed statements are kept and marked, not hidden — a statement that errored is the one most worth
 * finding again, because it is about to be fixed and re-run. The same statement run several times in
 * a row is one line that says how many. Clicking a line writes it into the console already open on
 * its connection rather than running it: re-running a `DELETE` on click would be the worst possible
 * interpretation of "I want to look at this again".
 */
export function DbHistoryPanel() {
  const t = useT();
  const language = useLanguageStore((s) => s.language);
  const saved = useDbStore((s) => s.history);
  const session = useDbStore((s) => s.sqlLog);
  const connections = useDbStore((s) => s.connections);
  const workspaceId = useDbStore((s) => s.workspaceId);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [connectionId, setConnectionId] = useState("");

  // What an agent ran is saved without passing through this window.
  useEffect(() => void useDbStore.getState().refreshHistory(), [workspaceId]);

  const history = useMemo(() => mergeHistory(saved, session), [saved, session]);
  /** The connections that ran something, deleted ones included: their statements are still here. */
  const used = useMemo(() => {
    const names = new Map<string, string>();
    for (const entry of history) if (!names.has(entry.connectionId)) names.set(entry.connectionId, entry.connectionName || "—");
    return [...names.entries()];
  }, [history]);
  // The one chosen may have left with its last statement, and the list to change it with it.
  const chosen = used.some(([id]) => id === connectionId) ? connectionId : "";
  const days = useMemo(() => groupHistory(history, { query, filter, connectionId: chosen }), [history, query, filter, chosen]);

  const dayName = (day: HistoryDay) => {
    if (!day.date) return t("db.historyNoDate");
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (day.key === dayKey(today)) return t("db.historyToday");
    if (day.key === dayKey(yesterday)) return t("db.historyYesterday");
    return day.date.toLocaleDateString(language, {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(day.date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
    });
  };

  return (
    <ToolFrame
      title={t("db.history")}
      actions={
        history.length > 0 && (
          <Tooltip label={t("db.clearHistory")}>
            <button
              type="button"
              onClick={async () => {
                if (await confirmAction(t("db.clearHistoryConfirm"), true, t("db.clearHistory"))) void useDbStore.getState().clearHistory();
              }}
              aria-label={t("db.clearHistory")}
              className={dangerIconButtonClass({ size: "sm" })}
            >
              <Trash2 size={15} />
            </button>
          </Tooltip>
        )
      }
    >
      {history.length > 0 && (
        <div className="flex shrink-0 flex-col gap-1.5 px-2.5 pb-1 pt-2">
          <label className={fieldClass({ size: "lg", className: "flex cursor-text items-center gap-2" })}>
            <Search size={15} className="shrink-0 text-[var(--cf-text-faint)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape" || !query) return;
                e.preventDefault();
                setQuery("");
              }}
              placeholder={t("db.searchHistory")}
              aria-label={t("db.searchHistory")}
              className="h-full min-w-0 flex-1 select-text bg-transparent text-[var(--cf-text)] outline-none placeholder:text-[var(--cf-text-faint)]"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} title={t("db.clearSearch")} aria-label={t("db.clearSearch")} className={iconButtonClass({ size: "xs" })}>
                <X size={13} />
              </button>
            )}
          </label>
          <Segmented
            size="sm"
            full
            layoutId="cf-db-history-filter"
            value={filter}
            onChange={(next) => setFilter(next as HistoryFilter)}
            options={[
              { value: "all", label: t("db.historyAll") },
              { value: "console", label: t("db.historyConsole") },
              { value: "errors", label: t("db.historyErrors") },
            ]}
          />
          {used.length > 1 && (
            <Select
              size="sm"
              ariaLabel={t("db.historyConnection")}
              value={chosen}
              onChange={setConnectionId}
              options={[{ value: "", label: t("db.historyAnyConnection") }, ...used.map(([value, label]) => ({ value, label }))]}
            />
          )}
        </div>
      )}

      {days.length === 0 ? (
        // The state in one faint line — there is nothing to do about an empty history but run
        // something, which happens elsewhere.
        <p className="flex min-h-0 flex-1 items-center justify-center px-4 text-center text-note text-[var(--cf-text-faint)]">
          {history.length === 0 ? t("db.noHistory") : t("db.historyNoMatch")}
        </p>
      ) : (
        <div className="min-h-0 flex-1 select-none overflow-auto px-2 pb-2.5">
          {days.map((day) => (
            <div key={day.key || "none"} role="group" aria-label={dayName(day)}>
              <div className={sectionLabelClass}>
                <span className="min-w-0 flex-1 truncate first-letter:uppercase">{dayName(day)}</span>
              </div>
              {day.lines.map((line) => (
                <Line key={line.entry.id} line={line} exists={connections.some((c) => c.id === line.entry.connectionId)} />
              ))}
            </div>
          ))}
        </div>
      )}
    </ToolFrame>
  );
}

function Line({ line, exists }: { line: HistoryLine; exists: boolean }) {
  const t = useT();
  const language = useLanguageStore((s) => s.language);
  // The engine the statement ran on, not the workspace's default: a list mixing Postgres and Mongo
  // would otherwise call both of them rows.
  const kind = useDbStore((s) => s.connections.find((c) => c.id === line.entry.connectionId)?.kind) ?? "postgres";
  const { entry, entries } = line;
  const Icon = ORIGIN_ICON[entry.origin];
  const origin = t(`db.historyFrom.${entry.origin}`);
  // A schema's line names what was read, it isn't a statement; and one that never left has no text.
  const opens = exists && entry.origin !== "schema" && Boolean(entry.statement.trim());
  const facts = [
    entry.durationMs === null ? null : formatDuration(entry.durationMs),
    entry.rows === null || entry.error ? null : t(recordModel(kind).counts.n, { n: formatCount(entry.rows) }),
  ].filter(Boolean);
  return (
    <div data-origin={entry.origin} className="group relative rounded-md hover:bg-[var(--cf-hover)]">
      <button
        type="button"
        onClick={() => openFromHistory(entry)}
        // A connection that has been deleted can't host a console, so the entry becomes a record to
        // read rather than one to reopen.
        disabled={!opens}
        title={exists ? entry.statement || undefined : t("db.connectionGone")}
        className="flex w-full gap-2 px-1.5 py-1.5 text-left disabled:cursor-default"
      >
        <span title={origin} aria-label={origin} role="img" className={`flex h-[18px] shrink-0 items-center ${entry.error ? "text-[var(--cf-danger)]" : "text-[var(--cf-text-faint)]"}`}>
          <Icon size={14} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-3 break-words font-mono text-note leading-[18px] ${entry.statement ? "text-[var(--cf-text)]" : "text-[var(--cf-text-muted)]"}`}>
            {entry.statement.replace(/\s+/g, " ").trim() || t("db.historyUnreached")}
          </span>
          {entry.error && <span className="mt-0.5 line-clamp-3 break-words text-note text-[var(--cf-danger)]">{entry.error}</span>}
          <span className="mt-0.5 flex items-center gap-1.5 text-meta text-[var(--cf-text-faint)]">
            {entry.at && <span className="shrink-0 tabular-nums">{entry.at.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}</span>}
            {entries.length > 1 && (
              <span className="shrink-0 rounded-full border border-[var(--cf-border)] px-1.5 tabular-nums">{t("db.historyTimes", { n: String(entries.length) })}</span>
            )}
            <span className="min-w-0 truncate">{[entry.connectionName || "—", entry.database].filter(Boolean).join(" · ")}</span>
            <span className="ml-auto shrink-0 tabular-nums">{facts.join(" · ")}</span>
          </span>
        </span>
      </button>
      {/* Over the entry's corner rather than in a column of their own, on the row's own colour so the
          statement doesn't show through. */}
      <span className="absolute right-1 top-1 flex items-center rounded-md bg-[var(--cf-surface-raised)] opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        {entry.statement && (
          <ToolbarButton onClick={() => void navigator.clipboard.writeText(entry.statement)} title={t("db.copy")}>
            <Copy size={13} />
          </ToolbarButton>
        )}
        <Tooltip label={t("db.deleteEntry")}>
          <button
            type="button"
            onClick={() => entries.forEach(({ id }) => void useDbStore.getState().deleteHistory(id))}
            aria-label={t("db.deleteEntry")}
            className={dangerIconButtonClass()}
          >
            <Trash2 size={13} />
          </button>
        </Tooltip>
      </span>
    </div>
  );
}
