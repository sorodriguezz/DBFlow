import type { LayoutKey } from "../state/layoutStore";

/**
 * Sharing out the width of an app between its content and its side panels when there is not enough
 * for everyone — a small screen, a small window on a large one, or one of several apps side by side.
 *
 * Nothing here is ever written to the user's layout: what it answers is what to *draw*. The widths on
 * record and the panels the user folded stay as they are, so when the room comes back so does the
 * arrangement.
 */

/** What is left of a panel that folded: the bar that opens it (`CollapsedPanelBar`). */
export const BAR_WIDTH = 28;

export interface FitPanel {
  id: string;
  side: "left" | "right";
  /** The width on record. */
  want: number;
  /** The narrowest it still works at. */
  min: number;
  /** Folded by the user: it only takes its bar, and room never unfolds it. */
  shut?: boolean;
  /** Kept beside the content by the user: the last to fold, the lowest number the very last. */
  pinned?: number;
}

export interface FitResult {
  /** Drawn width of each panel that is beside the content. */
  widths: Record<string, number>;
  /** Folded for lack of room — not the ones the user shut. */
  folded: string[];
}

/**
 * First every panel gives width, down to its minimum; then they fold one at a time — the right-hand
 * ones first, from the outside in, then the lists on the left — until the content has `center`.
 * A panel that turns out to fit after a bigger one folded comes back.
 */
export function fitPanels(width: number, center: number, panels: readonly FitPanel[]): FitResult {
  const open = panels.filter((panel) => !panel.shut);
  const rights = open.filter((panel) => panel.side === "right").reverse();
  const lefts = open.filter((panel) => panel.side === "left").reverse();
  const order = [...rights, ...lefts];
  const queue = [
    ...order.filter((panel) => panel.pinned === undefined),
    ...order.filter((panel) => panel.pinned !== undefined).sort((a, b) => (b.pinned ?? 0) - (a.pinned ?? 0)),
  ];

  const folded = new Set<string>();
  const shutBars = (panels.length - open.length) * BAR_WIDTH;
  const needed = () =>
    shutBars + open.reduce((sum, panel) => sum + (folded.has(panel.id) ? BAR_WIDTH : panel.min), 0);

  const gone: FitPanel[] = [];
  for (const panel of queue) {
    if (width - needed() >= center) break;
    folded.add(panel.id);
    gone.unshift(panel);
  }
  for (const panel of gone) {
    folded.delete(panel.id);
    if (width - needed() < center) folded.add(panel.id);
  }

  const live = open.filter((panel) => !folded.has(panel.id));
  const room = width - center - needed();
  const gap = live.reduce((sum, panel) => sum + Math.max(0, panel.want - panel.min), 0);
  const share = gap > 0 ? Math.max(0, Math.min(1, room / gap)) : 0;
  const widths: Record<string, number> = {};
  for (const panel of live) {
    widths[panel.id] = Math.floor(panel.min + Math.max(0, panel.want - panel.min) * share);
  }
  return { widths, folded: [...folded] };
}

/** The narrowest each side panel still works at, and the edge it stands on. */
export const PANEL_FIT: Partial<Record<LayoutKey, { min: number; side: "left" | "right" }>> = {
  dbSidebarWidth: { min: 220, side: "left" },
  dbAiWidth: { min: 280, side: "right" },
};

/** The width the content is never squeezed under while a panel can still give way. */
export const CENTER_MIN = 480;
