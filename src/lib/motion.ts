export type MotionLevel = "off" | "medium";

/** Whether anything should move: the system's reduce-motion setting decides, for CSS and script alike. */
export function motionLevel(): MotionLevel {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? "off"
    : "medium";
}

/** The arrival curve `cf-panel-in` uses — fast out, long settle. */
export const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

export const motionOff = (): boolean => motionLevel() === "off";
