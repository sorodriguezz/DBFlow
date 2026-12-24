import { useEffect, useId, useRef } from "react";
import { useFocusTrap } from "../../lib/useFocusTrap";
import { useConfirmStore } from "../../state/confirmStore";
import { useT } from "../../state/languageStore";
import { buttonClass } from "./Button";
import { confirmKeyAction, focusPlace, opensOnCancel } from "./dialogKeys";

export function ConfirmModal() {
  const panelRef = useRef<HTMLDivElement>(null);
  const request = useConfirmStore((s) => s.request);
  const respond = useConfirmStore((s) => s.respond);
  const pick = useConfirmStore((s) => s.pick);
  const t = useT();
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    if (!request) return;
    // Enter belongs to the focused control; only with nothing interactive focused does it give the
    // dialog's default answer. See `dialogKeys`.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const action = confirmKeyAction(
        e.key,
        focusPlace(panelRef.current, document.activeElement),
        request.choices,
        request.danger,
      );
      switch (action.kind) {
        case "cancel":
          e.preventDefault();
          respond(false);
          break;
        case "confirm":
          e.preventDefault();
          respond(true);
          break;
        case "pick":
          e.preventDefault();
          pick(action.id);
          break;
        case "block":
          e.preventDefault();
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request, respond, pick]);

  useFocusTrap(panelRef, request !== null);

  if (!request) return null;

  const [title, ...rest] = request.message.split("\n");
  const body = rest.join("\n").trim();
  const stay = opensOnCancel(request.choices, request.danger ?? false);
  const answers = request.choices ?? [{ id: "", label: request.confirmLabel ?? "", variant: request.danger ? ("danger" as const) : ("primary" as const) }];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={() => respond(false)}>
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={body ? bodyId : undefined}
        tabIndex={-1}
        className={`cf-fade-in flex max-h-[calc(100vh-2rem)] max-w-full flex-col overflow-hidden rounded-2xl border border-[var(--cf-border)] bg-[var(--cf-surface-raised)] shadow-[var(--cf-shadow-modal)] ${
          answers.length > 1 ? "w-[460px]" : "w-[400px]"
        }`}
      >
        <div className="min-h-0 overflow-y-auto px-5 pb-5 pt-[18px]">
          <h2 id={titleId} className="break-words text-title font-semibold leading-snug text-[var(--cf-text)]">
            {title}
          </h2>
          {body && (
            <p id={bodyId} className="mt-1.5 whitespace-pre-line break-words text-body leading-relaxed text-[var(--cf-text-muted)]">
              {body}
            </p>
          )}
          {request.items && request.items.length > 0 && (
            <ul className="mt-3 max-h-44 divide-y divide-[var(--cf-border)] overflow-y-auto border-y border-[var(--cf-border)] text-body text-[var(--cf-text)]">
              {request.items.map((item, i) => (
                <li key={`${item}-${i}`} className="truncate py-1.5" title={item}>
                  {item}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* As many columns as answers, all the same: none is bigger for being longer to say. */}
        <div
          className="grid shrink-0 gap-2 border-t border-[var(--cf-border)] px-5 py-3.5"
          style={{ gridTemplateColumns: `repeat(${answers.length + 1}, minmax(0, 1fr))` }}
        >
          {/* A question whose first answer destroys something opens on Cancel, so the Enter pressed out
              of habit keeps it. */}
          <button onClick={() => respond(false)} autoFocus={stay} className={buttonClass({ variant: "secondary", size: "lg" })}>
            <span className="truncate">{request.cancelLabel ?? t("common.cancel")}</span>
          </button>
          {answers.map((answer, i) => (
            <button
              key={answer.id}
              onClick={() => (request.choices ? pick(answer.id) : respond(true))}
              autoFocus={!stay && i === 0}
              title={answer.label}
              className={buttonClass({ variant: answer.variant ?? "secondary", size: "lg" })}
            >
              <span className="truncate">{answer.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
