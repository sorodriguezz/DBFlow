import { useState } from "react";
import { dbErrorText } from "../../lib/db/dbErrors";
import { pickFile } from "../../lib/tauri/files";
import { backupExport, importPreview, type ImportPreview } from "../../lib/tauri/migration";
import { flushPersistTabs } from "../../state/dbStore";
import { useT } from "../../state/languageStore";
import { pushErrorToast, pushSuccessToast } from "../../state/toastStore";
import { Button } from "../common/Button";
import { ImportDialog } from "./ImportDialog";

export function TransferSettings() {
  const t = useT();
  const [found, setFound] = useState<{ path: string; preview: ImportPreview } | null>(null);
  const save = async () => {
    try {
      await flushPersistTabs();
      const path = await backupExport(`DBFlow ${new Date().toISOString().slice(0, 10)}.json`);
      if (path) pushSuccessToast(t("settings.export.done", { path }));
    } catch (e) {
      pushErrorToast(dbErrorText(e));
    }
  };
  const choose = async () => {
    try {
      const path = await pickFile(["json", "db", "sqlite", "sqlite3"]);
      if (path) setFound({ path, preview: await importPreview(path) });
    } catch (e) {
      pushErrorToast(dbErrorText(e));
    }
  };
  return (
    <div className="flex flex-col gap-6">
      <Block title={t("settings.import.title")} body={t("settings.import.body")} action={t("settings.import.action")} onClick={() => void choose()} />
      <Block title={t("settings.export.title")} body={t("settings.export.body")} action={t("settings.export.action")} onClick={() => void save()} />
      {found && <ImportDialog path={found.path} preview={found.preview} onClose={() => setFound(null)} />}
    </div>
  );
}

function Block({ title, body, action, onClick }: { title: string; body: string; action: string; onClick: () => void }) {
  return (
    <section className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold">{title}</h3>
        <p className="max-w-[70ch] pt-0.5 text-note leading-relaxed text-[var(--cf-text-muted)]">{body}</p>
      </div>
      <Button onClick={onClick}>{action}</Button>
    </section>
  );
}
