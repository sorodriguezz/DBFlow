import { useEffect, useState } from "react";
import { ClipboardPaste, Copy, Scissors, TextSelect } from "lucide-react";
import { guardBrowser } from "../../lib/browserGuard";
import { clipboardReadText, clipboardWriteText } from "../../lib/tauri/commands";
import { useT } from "../../state/languageStore";
import { pushErrorToast } from "../../state/toastStore";
import { ContextMenu, type MenuItem } from "../common/ContextMenu";

type Field = HTMLInputElement | HTMLTextAreaElement;
interface Target {
  x: number;
  y: number;
  field: Field | null;
  /** Kept from the press: opening the menu takes the focus, and a field may forget its selection. */
  start: number;
  end: number;
  text: string;
}

const WRITABLE = 'input:not([type=checkbox], [type=radio], [type=color], [type=range], [type=button], [type=submit]), textarea';

/** Cut, copy and paste for text, in place of the webview's own menu — and nothing in place of the rest of it. */
export function TextMenu() {
  const t = useT();
  const [target, setTarget] = useState<Target | null>(null);
  useEffect(
    () =>
      guardBrowser((event) => {
        const on = event.target instanceof Element ? event.target : null;
        const field = on?.closest<Field>(WRITABLE) ?? null;
        const at = { x: event.clientX, y: event.clientY };
        if (field) {
          const [start, end] = [field.selectionStart ?? 0, field.selectionEnd ?? field.value.length];
          setTarget({ ...at, field, start, end, text: field.type === "password" ? "" : field.value.slice(start, end) });
          return;
        }
        const text = window.getSelection()?.toString() ?? "";
        setTarget(text ? { ...at, field: null, start: 0, end: 0, text } : null);
      }),
    [],
  );
  if (!target) return null;

  const { field, start, end, text } = target;
  const copy = () => clipboardWriteText(text);
  /** Typed in, rather than assigned, so the field's own undo and its React handler both see it. */
  const type = (next: string) => {
    if (!field) return;
    field.focus();
    if (field.selectionStart !== null) field.setSelectionRange(start, end);
    document.execCommand(next ? "insertText" : "delete", false, next);
  };
  const report = (work: Promise<unknown>) => void work.catch((e) => pushErrorToast(e instanceof Error ? e.message : String(e)));
  const fixed = field !== null && (field.readOnly || field.disabled);

  const items: MenuItem[] = [];
  if (field && !fixed) items.push({ label: t("text.cut"), icon: Scissors, disabled: !text, onClick: () => report(copy().then(() => type(""))) });
  items.push({ label: t("common.copy"), icon: Copy, disabled: !text, onClick: () => report(copy()) });
  if (field && !fixed) items.push({ label: t("text.paste"), icon: ClipboardPaste, onClick: () => report(clipboardReadText().then((next) => next && type(next))) });
  if (field) items.push({ label: t("text.selectAll"), icon: TextSelect, separated: true, disabled: !field.value, onClick: () => (field.focus(), field.select()) });
  return <ContextMenu x={target.x} y={target.y} items={items} onClose={() => setTarget(null)} />;
}
