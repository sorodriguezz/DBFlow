import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, FileCode2, LayoutList, MessageSquareCode, Network, Search, SquareTerminal, Zap, type LucideIcon } from "lucide-react";
import { closePage, openAssistant } from "../../lib/appActions";
import { indexConnection, score, type FoundObject } from "../../lib/db/objectSearch";
import type { TranslationKey } from "../../lib/i18n/translations";
import { SHORTCUT_COMMANDS, shortcutName, type ShortcutId } from "../../lib/shortcuts";
import { useShortcutChord } from "../../lib/useShortcutHint";
import { useDbStore } from "../../state/dbStore";
import { useLanguageStore, useT } from "../../state/languageStore";
import { useUiStore } from "../../state/uiStore";
import type { DbNodeRef } from "../../types/database";
import { nodeIcon } from "../db/dbChrome";

interface Entry {
  key: string;
  group: TranslationKey;
  icon: LucideIcon;
  label: string;
  detail?: string;
  run: () => void;
}

/** How many of each kind are worth listing at once. */
const PER_GROUP = 8;

/** Everything the app can go to or do, by typing part of its name. */
export function CommandPalette() {
  const t = useT();
  const language = useLanguageStore((s) => s.language);
  const chord = useShortcutChord();
  const close = useUiStore((s) => s.closePalette);
  const { tabs, connections, connected } = useDbStore.getState();
  const [query, setQuery] = useState("");
  const [objects, setObjects] = useState<FoundObject[]>([]);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null);

  useEffect(() => {
    let alive = true;
    for (const id of connected.filter((id) => connections.some((c) => c.id === id))) {
      void indexConnection(id).then((found) => alive && setObjects((now) => [...now, ...found]), () => {});
    }
    return () => {
      alive = false;
    };
    // What was connected when it opened is what it searches.
  }, []);

  const entries = useMemo(() => {
    const store = useDbStore.getState();
    const nameOf = (id: string) => connections.find((c) => c.id === id)?.name ?? "";
    const all: Entry[] = [
      ...tabs.map((tab): Entry => ({ key: `tab|${tab.id}`, group: "app.palette.tabs", icon: tab.kind === "console" ? FileCode2 : tab.kind === "diagram" ? Network : tab.kind === "schema" ? LayoutList : nodeIcon(tab.kind === "ddl" ? "routine" : "table"), label: tab.name, detail: nameOf(tab.connectionId), run: () => (closePage(), store.setActiveTab(tab.id)) })),
      ...objects.map((object): Entry => {
        const node: DbNodeRef = { kind: object.kind, database: object.database, schema: object.schema, name: object.name };
        const code = object.kind === "routine" || object.kind === "sequence";
        return {
          key: `object|${object.connectionId}|${object.database}|${object.schema}|${object.kind}|${object.name}`,
          group: "app.palette.objects",
          icon: nodeIcon(object.kind),
          label: object.name,
          detail: [nameOf(object.connectionId), object.schema].filter(Boolean).join(" · "),
          run: () => (closePage(), code ? void store.openDdl(object.connectionId, node, object.name) : store.openData(object.connectionId, node, object.name)),
        };
      }),
      ...connections.map((c): Entry => ({ key: `console|${c.id}`, group: "app.palette.consoles", icon: SquareTerminal, label: c.name, detail: t("db.newConsole"), run: () => (closePage(), store.newConsole(c.id)) })),
      ...SHORTCUT_COMMANDS.filter((command) => command.run && command.id !== "app.palette").map((command): Entry => ({
        key: `command|${command.id}`,
        group: "app.palette.commands",
        icon: Zap,
        label: shortcutName(command, t, language),
        detail: chord(command.id as ShortcutId) ?? undefined,
        run: () => void command.run?.(),
      })),
    ];
    const needle = query.trim().toLowerCase();
    const matching = needle
      ? all
          .map((entry) => ({ entry, score: score(entry.label, needle) }))
          .filter((found): found is { entry: Entry; score: number } => found.score !== null)
          .sort((a, b) => a.score - b.score)
          .map((found) => found.entry)
      : all;
    const groups: TranslationKey[] = ["app.palette.tabs", "app.palette.objects", "app.palette.consoles", "app.palette.commands"];
    const shown = groups.flatMap((group) => matching.filter((entry) => entry.group === group).slice(0, PER_GROUP));
    if (needle && connections.length > 0) {
      shown.push({ key: "ask", group: "app.palette.ask", icon: MessageSquareCode, label: query.trim(), run: () => openAssistant(query.trim()) });
    }
    return shown;
  }, [query, objects, tabs, connections, language, chord, t]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const leave = () => {
    close();
    opener.current?.focus?.();
  };
  const run = (entry: Entry | undefined) => {
    if (!entry) return;
    close();
    entry.run();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/35 pt-[11vh]" onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <div role="dialog" aria-modal="true" aria-label={t("app.palette")} className="flex max-h-[64vh] w-[min(660px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl bg-[var(--cf-surface-raised)] shadow-[var(--cf-shadow-modal),0_0_0_1px_var(--cf-border)]">
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-[var(--cf-border)] px-4">
          <Search size={18} className="shrink-0 text-[var(--cf-accent)]" aria-hidden />
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="palette-list"
            aria-activedescendant={entries[active] ? `palette-${active}` : undefined}
            value={query}
            spellCheck={false}
            placeholder={t("app.palettePlaceholder")}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
              if (step && entries.length > 0) {
                e.preventDefault();
                setActive((now) => (now + step + entries.length) % entries.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(entries[active]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                leave();
              } else if (e.key === "Tab") e.preventDefault();
            }}
            className="min-w-0 flex-1 bg-transparent text-title outline-none placeholder:text-[var(--cf-text-faint)]"
          />
        </div>
        <div ref={list} id="palette-list" role="listbox" aria-label={t("app.palette")} className="min-h-0 flex-1 overflow-y-auto p-2">
          {entries.length === 0 && <p className="px-3 py-4 text-body text-[var(--cf-text-muted)]">{t("db.noMatches")}</p>}
          {entries.map((entry, index) => (
            <div key={entry.key} role="presentation">
              {entry.group !== entries[index - 1]?.group && <p className="px-2.5 pb-1 pt-2.5 text-note font-semibold text-[var(--cf-text-faint)]">{t(entry.group)}</p>}
              <button
                type="button"
                role="option"
                id={`palette-${index}`}
                data-index={index}
                aria-selected={index === active}
                tabIndex={-1}
                onMouseMove={() => index !== active && setActive(index)}
                onClick={() => run(entry)}
                className={`flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-body ${index === active ? "bg-[var(--cf-tab)] text-[var(--cf-tab-text)]" : ""}`}
              >
                <entry.icon size={15} className="shrink-0 opacity-70" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.detail && <span className="max-w-[45%] shrink-0 truncate text-note opacity-65">{entry.detail}</span>}
                {index === active && <CornerDownLeft size={13} className="shrink-0 opacity-70" aria-hidden />}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
