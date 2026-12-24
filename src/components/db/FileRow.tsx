import { FolderOpen, Trash2 } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { GhostButton } from "../common/Modal";
import { iconButtonClass } from "../common/Button";
import { INPUT, Row } from "./dbChrome";
import { useT } from "../../state/languageStore";

/**
 * A path, with a picker beside it.
 *
 * Typed as well as picked: these files live in `~/.ssh` and `/etc/ssl`, which several platforms'
 * file dialogs hide, and a user who knows the path should not have to fight a dialog to use it.
 */
export function FileRow({
  label,
  hint,
  value,
  onChange,
  filters,
  directory = false,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  /** What the dialog offers first; "All files" stays reachable in it on every platform. */
  filters?: { name: string; extensions: string[] }[];
  /** A folder rather than a file. */
  directory?: boolean;
}) {
  const t = useT();
  const browse = async () => {
    const picked = await open({ multiple: false, directory, filters });
    if (typeof picked === "string") onChange(picked);
  };
  return (
    <Row label={label} hint={hint}>
      <div className="flex items-center gap-1.5">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          className={`${INPUT} font-mono`}
        />
        <GhostButton onClick={() => void browse()}>
          <FolderOpen size={12} />
          {t("db.browse")}
        </GhostButton>
        {value && (
          <button type="button" onClick={() => onChange("")} title={t("db.clearFile")} aria-label={t("db.clearFile")} className={iconButtonClass()}>
            <Trash2 size={12} />
          </button>
        )}
      </div>
    </Row>
  );
}
