import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Copy, Info, TriangleAlert, X } from "lucide-react";
import { writeClipboardText } from "../../lib/clipboard";
import { useT } from "../../state/languageStore";
import { useToastStore, type Toast } from "../../state/toastStore";
import { buttonClass, iconButtonClass } from "../common/Button";

const LOOK = {
  error: { icon: CircleAlert, color: "var(--cf-danger)", life: 12_000 },
  warning: { icon: TriangleAlert, color: "var(--cf-warning)", life: 9_000 },
  success: { icon: CircleCheck, color: "var(--cf-success)", life: 4_500 },
  info: { icon: Info, color: "var(--cf-blue)", life: 5_000 },
} as const;

/** The last few messages, bottom right. A card stays while the pointer or the focus is on it. */
export function Toasts() {
  const toasts = useToastStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-9 right-3 z-50 flex w-[360px] max-w-[calc(100vw-1.5rem)] flex-col gap-2">
      {toasts.slice(-5).map((toast) => (
        <Card key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

function Card({ toast }: { toast: Toast }) {
  const t = useT();
  const dismiss = useToastStore((s) => s.dismissToast);
  const [held, setHeld] = useState(false);
  const { icon: Icon, color, life } = LOOK[toast.type];

  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => dismiss(toast.id), toast.lifetimeMs ?? life);
    return () => clearTimeout(timer);
  }, [held, toast.id, toast.lifetimeMs, life, dismiss]);

  return (
    <div
      role={toast.type === "error" ? "alert" : "status"}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="cf-fade-in pointer-events-auto flex items-start gap-2.5 rounded-lg border border-[var(--cf-border)] bg-[var(--cf-surface-raised)] py-2.5 pl-3 pr-2 shadow-[var(--cf-shadow)]"
    >
      <Icon size={15} className="mt-0.5 shrink-0" style={{ color }} />
      <div className="min-w-0 flex-1">
        <p className="max-h-40 select-text overflow-y-auto whitespace-pre-wrap break-words text-body leading-snug">{toast.message}</p>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.run();
              dismiss(toast.id);
            }}
            className={buttonClass({ size: "sm", className: "mt-2" })}
          >
            {toast.action.label}
          </button>
        )}
      </div>
      {(toast.type === "error" || toast.type === "warning") && (
        <button
          type="button"
          onClick={() => void writeClipboardText(toast.detail ?? toast.message)}
          title={t("common.copy")}
          aria-label={t("common.copy")}
          className={iconButtonClass({ size: "xs" })}
        >
          <Copy size={12} />
        </button>
      )}
      <button type="button" onClick={() => dismiss(toast.id)} title={t("common.close")} aria-label={t("common.close")} className={iconButtonClass({ size: "xs" })}>
        <X size={13} />
      </button>
    </div>
  );
}
