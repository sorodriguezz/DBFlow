import { useLayoutEffect, useRef } from "react";
import { EASE_OUT, motionOff } from "../../lib/motion";

/** Where each group's pill was last drawn, so the next one can start from there. */
const last = new Map<string, { rect: DOMRect; at: number }>();
/** Older than this, the pill is a new one appearing, not the same one moving. */
const SAME_GESTURE_MS = 10_000;

/**
 * The fill behind whichever item in a group is selected. Changing selection slides it from the item
 * it was on: render it only inside the active button, with a `layoutId` the group has to itself, and
 * make that button `relative` with its content in a `relative` span, so it stays above the fill.
 */
export function ActivePill({
  layoutId,
  inset = "inset-0",
  radius = "rounded-md",
  variant = "soft",
}: {
  layoutId: string;
  inset?: string;
  radius?: string;
  /** `soft` marks the selected row of a list; `raised` is the thumb of a segmented control. */
  variant?: "soft" | "raised";
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const from = last.get(layoutId);
    if (from && performance.now() - from.at < SAME_GESTURE_MS && !motionOff() && rect.width > 0) {
      const x = from.rect.left - rect.left;
      const y = from.rect.top - rect.top;
      if (x !== 0 || y !== 0) {
        element.animate(
          [
            { transformOrigin: "0 0", transform: `translate(${x}px, ${y}px) scale(${from.rect.width / rect.width}, ${from.rect.height / rect.height})` },
            { transformOrigin: "0 0", transform: "none" },
          ],
          { duration: 180, easing: EASE_OUT },
        );
      }
    }
    return () => {
      last.set(layoutId, { rect: element.getBoundingClientRect(), at: performance.now() });
    };
  }, [layoutId]);

  return (
    <span
      ref={ref}
      aria-hidden
      className={`absolute ${inset} ${radius} ${
        variant === "raised"
          ? "bg-[var(--cf-control)] shadow-[var(--cf-shadow-lift),0_0_0_1px_var(--cf-border)]"
          : "bg-[var(--cf-accent-soft)]"
      }`}
    />
  );
}
