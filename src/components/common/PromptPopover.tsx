import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDismissOnOutside } from "../../lib/useDismissOnOutside";
import { useTriggerCloses } from "../../lib/useTriggerCloses";
import { usePromptStore } from "../../state/promptStore";
import { buttonClass } from "./Button";
import { popoverClass } from "./recipes";

const WIDTH = 296;
const GAP = 10;
const EDGE = 8;

/** Asks for a name at the side of what was pressed: one field and one button, on one line. Enter takes
 *  it; Escape, or a press anywhere else, leaves it. */
export function PromptPopover() {
  const request = usePromptStore((s) => s.request);
  // One per question: the answer to the last one is not where the next starts.
  return request && <Ask key={request.message + request.initial} {...request} />;
}

function Ask({ message, anchor, initial, confirmLabel }: { message: string; anchor: Element; initial: string; confirmLabel: string }) {
  const respond = usePromptStore((s) => s.respond);
  const panel = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [rect] = useState(() => anchor.getBoundingClientRect());
  const [height, setHeight] = useState(0);
  const cancel = useCallback(() => respond(null), [respond]);

  useTriggerCloses([panel], rect);
  useDismissOnOutside(true, cancel, [panel]);
  useLayoutEffect(() => {
    setHeight(panel.current?.offsetHeight ?? 0);
    field.current?.select();
  }, []);

  const name = value.trim();
  const right = rect.right + GAP + WIDTH + EDGE <= window.innerWidth;
  const left = right ? rect.right + GAP : Math.max(EDGE, rect.left - GAP - WIDTH);
  const top = Math.max(EDGE, Math.min((rect.top + rect.bottom - height) / 2, window.innerHeight - height - EDGE));

  return createPortal(
    <form
      ref={panel}
      role="dialog"
      data-prompt
      aria-label={message}
      onSubmit={(event) => {
        event.preventDefault();
        if (name) respond(name);
      }}
      style={{ position: "fixed", left, top, width: WIDTH }}
      className={`cf-fade-in z-[9999] flex items-center gap-1.5 ${popoverClass}`}
    >
      <input
        ref={field}
        autoFocus
        value={value}
        aria-label={message}
        placeholder={message}
        spellCheck={false}
        onChange={(event) => setValue(event.target.value)}
        className="h-7 min-w-0 flex-1 bg-transparent px-2 text-body text-[var(--cf-text)] outline-none placeholder:text-[var(--cf-text-faint)]"
      />
      <button type="submit" disabled={!name} className={buttonClass({ variant: "primary", size: "sm" })}>
        {confirmLabel}
      </button>
    </form>,
    document.body,
  );
}
