import { useMemo, useState } from "react";
import { Import } from "lucide-react";
import { writeClipboardText } from "../../lib/clipboard";
import { forgetSettings } from "../../lib/tauri/commands";
import { dbErrorText } from "../../lib/db/dbErrors";
import type { TranslationKey } from "../../lib/i18n/translations";
import { importRun, type ImportedItem, type ImportPreview, type ImportReport, type PreviewConnection } from "../../lib/tauri/migration";
import { useDbStore } from "../../state/dbStore";
import { useLanguageStore, useT, type Translate } from "../../state/languageStore";
import { useDbPrefsStore } from "../../state/dbPrefsStore";
import { useShortcutsStore } from "../../state/shortcutsStore";
import { useThemeStore } from "../../state/themeStore";
import { useUiStore } from "../../state/uiStore";
import { useWorkspaceStore } from "../../state/workspaceStore";
import { Button } from "../common/Button";
import { Checkbox } from "../common/Checkbox";
import { GhostButton, Modal, Row } from "../common/Modal";
import { chipClass, sectionLabelClass } from "../common/recipes";
import { Segmented } from "../common/Segmented";
import { Select } from "../common/Select";
import { Spinner } from "../common/Spinner";

const NOTES: Record<string, TranslationKey> = {
  "password-moved": "import.note.password-moved",
  "option-dropped": "import.note.option-dropped",
  "startup-script-dropped": "import.note.startup-script-dropped",
  "path-dropped": "import.note.path-dropped",
  "custom-driver": "import.note.custom-driver",
  "unknown-engine": "import.note.unknown-engine",
  conflict: "import.exists",
};

/** A note's code in words. Anything that isn't a code is the backend's own sentence. */
function noteText(t: Translate, note: string): string {
  const [code, ...rest] = note.split(":");
  const key = NOTES[code];
  return key ? t(key, { what: rest.at(-1) ?? "" }) : note;
}

export function ImportDialog({ path, preview, onClose }: { path: string; preview: ImportPreview; onClose: () => void }) {
  const t = useT();
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const usable = (rows: PreviewConnection[]) => rows.filter((row) => !row.problem).map((row) => row.id);
  const [connections, setConnections] = useState(() => new Set(usable(preview.connections)));
  const [messaging, setMessaging] = useState(() => new Set(usable(preview.messaging)));
  const [into, setInto] = useState("");
  const [onConflict, setOnConflict] = useState<"skip" | "copy">("skip");
  const [keepPaths, setKeepPaths] = useState(false);
  const [history, setHistory] = useState(false);
  const [settings, setSettings] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null);
  const chosen = connections.size + messaging.size;
  const empty = preview.connections.length + preview.messaging.length === 0;

  const run = async () => {
    setRunning(true);
    setError("");
    try {
      const done = await importRun({
        path,
        connections: [...connections],
        messaging: [...messaging],
        workspace_id: into || null,
        on_conflict: onConflict,
        keep_paths: keepPaths,
        include_history: history,
        include_settings: settings,
      });
      await useWorkspaceStore.getState().reload();
      await useDbStore.getState().reloadTree();
      if (done.settings > 0) {
        forgetSettings();
        const stores = [useThemeStore, useLanguageStore, useUiStore, useShortcutsStore];
        await Promise.all([...stores.map((store) => store.getState().init()), useDbPrefsStore.getState().load()]);
      }
      setReport(done);
    } catch (e) {
      setError(t("import.failed", { reason: dbErrorText(e) }));
    } finally {
      setRunning(false);
    }
  };

  if (report) return <Report report={report} onClose={onClose} />;
  return (
    <Modal
      icon={Import}
      title={t("import.title")}
      subtitle={empty ? undefined : t("import.found", { n: preview.connections.length, m: preview.messaging.length })}
      width="max-w-2xl"
      raised
      busy={running}
      dismissOnBackdrop={false}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          {running && <Spinner />}
          <GhostButton onClick={onClose} disabled={running}>
            {t("common.cancel")}
          </GhostButton>
          <Button variant="primary" disabled={running || (chosen === 0 && !settings)} onClick={() => void run()}>
            {running ? t("import.running") : t("import.run", { n: chosen })}
          </Button>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {empty && <p>{t("import.none")}</p>}
        {[...preview.warnings, error].filter(Boolean).map((warning) => (
          <p key={warning} role="alert" className="text-body text-[var(--cf-warning)]">
            {warning === "wal-present" ? t("import.wal") : warning}
          </p>
        ))}
        {!empty && (
          <>
            <List title={t("app.data")} rows={preview.connections} preview={preview} chosen={connections} onChange={setConnections} />
            <List title={t("import.brokers")} rows={preview.messaging} preview={preview} chosen={messaging} onChange={setMessaging} />
            <div className="border-t border-[var(--cf-border)] pt-2">
              <Row label={t("import.into")} wide>
                <Select
                  className="w-full"
                  ariaLabel={t("import.into")}
                  value={into}
                  onChange={setInto}
                  options={[{ value: "", label: t("import.keepWorkspaces") }, ...workspaces.map((w) => ({ value: w.id, label: w.name }))]}
                />
              </Row>
              <Row label={t("import.conflicts")} wide>
                <Segmented
                  layoutId="import-conflicts"
                  value={onConflict}
                  onChange={setOnConflict}
                  options={[
                    { value: "skip", label: t("import.skip") },
                    { value: "copy", label: t("import.copy") },
                  ]}
                />
              </Row>
              <Check checked={keepPaths} onChange={setKeepPaths} label={t("import.keepPaths")} />
              {preview.history > 0 && <Check checked={history} onChange={setHistory} label={t("import.history", { n: preview.history })} />}
              {preview.settings > 0 && <Check checked={settings} onChange={setSettings} label={t("import.settings")} />}
            </div>
            <p className="text-note text-[var(--cf-text-muted)]">{t("import.passwords")}</p>
          </>
        )}
      </div>
    </Modal>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2.5 py-1 text-body">
      <Checkbox checked={checked} onChange={onChange} />
      {label}
    </label>
  );
}

function List({
  title,
  rows,
  preview,
  chosen,
  onChange,
}: {
  title: string;
  rows: PreviewConnection[];
  preview: ImportPreview;
  chosen: Set<string>;
  onChange: (chosen: Set<string>) => void;
}) {
  const t = useT();
  const names = useMemo(() => new Map(preview.workspaces.map((w) => [w.id, w.name])), [preview]);
  if (rows.length === 0) return null;
  const usable = rows.filter((row) => !row.problem);
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    onChange(next);
  };
  return (
    <section>
      <label className={`${sectionLabelClass} cursor-pointer gap-2.5`}>
        <Checkbox
          checked={chosen.size === usable.length && usable.length > 0}
          indeterminate={chosen.size > 0 && chosen.size < usable.length}
          disabled={usable.length === 0}
          onChange={(all) => onChange(new Set(all ? usable.map((row) => row.id) : []))}
        />
        {title}
      </label>
      <ul className="rounded-lg border border-[var(--cf-border)]">
        {rows.map((row) => (
          <li key={row.id} className="border-b border-[var(--cf-border)] last:border-b-0">
            <label className="flex items-start gap-2.5 px-2 py-1.5">
              <Checkbox className="mt-0.5" checked={chosen.has(row.id)} disabled={row.problem !== null} onChange={(on) => toggle(row.id, on)} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{row.name}</span>
                  <span className="text-note text-[var(--cf-text-muted)]">
                    {[row.kind, names.get(row.workspace_id), row.group_name, row.consoles > 0 && t("import.consoles", { n: row.consoles })].filter(Boolean).join(" · ")}
                  </span>
                  {row.conflict && <span className={chipClass("warn")}>{t("import.exists")}</span>}
                </span>
                {[row.problem, ...row.notes].filter((note): note is string => Boolean(note)).map((note) => (
                  <span key={note} className="block text-note text-[var(--cf-text-muted)]">
                    {noteText(t, note)}
                  </span>
                ))}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Report({ report, onClose }: { report: ImportReport; onClose: () => void }) {
  const t = useT();
  const line = (item: ImportedItem) => [item.name, item.kind, ...item.notes.map((note) => noteText(t, note))].join(" · ");
  const summary = t("import.doneBody", {
    connections: report.connections.length,
    messaging: report.messaging.length,
    consoles: report.consoles,
    skipped: report.skipped.length,
  });
  const lines = [...report.connections, ...report.messaging, ...report.skipped].map(line);
  return (
    <Modal
      icon={Import}
      title={t("import.done")}
      width="max-w-2xl"
      raised
      onClose={onClose}
      footer={
        <div className="flex w-full justify-end gap-2">
          <GhostButton onClick={() => void writeClipboardText([t("import.reportTitle"), summary, ...lines].join("\n"))}>{t("import.copyReport")}</GhostButton>
          <Button variant="primary" onClick={onClose}>
            {t("common.close")}
          </Button>
        </div>
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-3">{summary}</p>
        <ul className="select-text text-body text-[var(--cf-text-muted)]">
          {lines.map((text, i) => (
            <li key={i} className="break-words py-0.5">
              {text}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
