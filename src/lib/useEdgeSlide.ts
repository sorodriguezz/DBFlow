/**
 * Whether a panel's edge is being dragged. What lays itself out from its own width at a cost waits
 * for the edge to land instead of paying on every frame.
 */
let moving = 0;
const waiting = new Set<() => void>();

export const edgeMoving = (): boolean => moving > 0;

/** Runs `task` once every edge resizing now has landed. */
export function whenEdgeSettles(task: () => void): void {
  waiting.add(task);
}

/** Marks an edge as resizing; the function returned marks it landed (once, however often called). */
export function beginEdgeResize(): () => void {
  moving += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    moving -= 1;
    if (moving > 0) return;
    const tasks = [...waiting];
    waiting.clear();
    for (const task of tasks) task();
  };
}
