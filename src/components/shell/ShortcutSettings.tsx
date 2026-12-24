import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { chordKeycaps, eventToChord, isBindable, type Binding } from "../../lib/keys";
import { SHORTCUT_BY_ID, SHORTCUT_COMMANDS, SHORTCUT_GROUPS, shortcutName, type ShortcutGroup, type ShortcutId } from "../../lib/shortcuts";
import { useLanguageStore, useT } from "../../state/languageStore";
import { bindingsFor, useShortcutsStore } from "../../state/shortcutsStore";
import { Button, iconButtonClass, Kbd } from "../common/Button";
import { sectionLabelClass } from "../common/recipes";

/** Every command and its keys, each of which can be pressed anew. */
export function ShortcutSettings() {
  const t = useT();
  const language = useLanguageStore((s) => s.language);
  const { overrides, recordingId, setBinding, resetBinding, resetAll, setRecording } = useShortcutsStore();
  const [taken, setTaken] = useState<{ id: ShortcutId; by: ShortcutId } | null>(null);
  const recorder = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!recordingId) return;
    recorder.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") return setRecording(null);
      const chord = eventToChord(event);
      if (!chord || !isBindable(chord)) return;
      // The same keys may do different things in different places; only the same place is a clash.
      const scope = SHORTCUT_BY_ID.get(recordingId)?.scope;
      const by = SHORTCUT_COMMANDS.find(
        (other) => other.id !== recordingId && other.scope === scope && bindingsFor(other.id, overrides).includes(chord),
      );
      if (by) return setTaken({ id: recordingId, by: by.id });
      setTaken(null);
      setRecording(null);
      void setBinding(recordingId, chord);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingId, overrides, setBinding, setRecording]);

  useEffect(() => () => setRecording(null), [setRecording]);

  const name = (id: ShortcutId) => {
    const command = SHORTCUT_BY_ID.get(id);
    return command ? shortcutName(command, t, language) : id;
  };

  return (
    <div>
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-note text-[var(--cf-text-muted)]">{t("settings.shortcutsHint")}</p>
        <Button size="sm" disabled={Object.keys(overrides).length === 0} onClick={() => void resetAll()}>
          {t("settings.shortcutsReset")}
        </Button>
      </div>
      <div className="gap-8 @min-[660px]:columns-2">
        {(Object.keys(SHORTCUT_GROUPS) as ShortcutGroup[]).map((group) => (
          <section key={group} className="break-inside-avoid">
            <h3 className={sectionLabelClass}>{SHORTCUT_GROUPS[group][language]}</h3>
            <ul>
              {SHORTCUT_COMMANDS.filter((command) => command.group === group).map((command) => {
                const bindings = bindingsFor(command.id, overrides);
                const recording = recordingId === command.id;
                return (
                  <li key={command.id} className="flex min-h-8 flex-wrap items-center gap-x-2 border-b border-[var(--cf-border)] px-1.5 py-1 last:border-b-0">
                    <span className="min-w-0 flex-1">{name(command.id)}</span>
                    {command.id in overrides && (
                      <button
                        type="button"
                        onClick={() => void resetBinding(command.id)}
                        title={t("settings.shortcutReset")}
                        aria-label={`${t("settings.shortcutReset")}: ${name(command.id)}`}
                        className={iconButtonClass({ size: "xs" })}
                      >
                        <RotateCcw size={12} />
                      </button>
                    )}
                    <button
                      ref={recording ? recorder : undefined}
                      type="button"
                      aria-label={`${name(command.id)}: ${recording ? t("settings.shortcutPress") : bindings.map((b) => chordKeycaps(b).join(" ")).join(", ") || t("settings.shortcutNone")}`}
                      onClick={() => {
                        setTaken(null);
                        setRecording(recording ? null : command.id);
                      }}
                      className={`flex h-7 items-center gap-2 rounded-md px-2 hover:bg-[var(--cf-hover)] ${recording ? "bg-[var(--cf-accent-soft)] text-note" : ""}`}
                    >
                      {recording ? t("settings.shortcutPress") : bindings.length === 0 ? <span className="text-note text-[var(--cf-text-faint)]">{t("settings.shortcutNone")}</span> : bindings.slice(0, 2).map((binding) => <Keys key={binding} binding={binding} />)}
                    </button>
                    {taken?.id === command.id && (
                      <span role="alert" className="w-full text-right text-note text-[var(--cf-danger)]">
                        {t("settings.shortcutTaken", { name: name(taken.by) })}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Keys({ binding }: { binding: Binding }) {
  return (
    <span className="flex items-center gap-0.5">
      {chordKeycaps(binding).map((cap, i) => (
        <Kbd key={i}>{cap}</Kbd>
      ))}
    </span>
  );
}
