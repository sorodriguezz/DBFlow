import { useLayoutEffect, useRef } from "react";

/** The column to write next, going `step` from `from` over the ones on screen in their order, or null past the
 *  end. The ones in `auto` are left out: the server fills them. */
export function nextColumn(order: number[], from: number | null, step: 1 | -1, auto: (column: number) => boolean): number | null {
  let at = from === null ? (step === 1 ? -1 : order.length) : order.indexOf(from);
  for (at += step; at >= 0 && at < order.length; at += step) if (!auto(order[at])) return order[at];
  return null;
}

/** Calls `onNew` when a row is added to the same page of rows: not when another page, or another table, comes
 *  with rows of its own. */
export function useNewRow(rows: unknown, added: number, onNew: () => void): void {
  const last = useRef({ rows, added });
  const latest = useRef(onNew);
  latest.current = onNew;
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { rows, added };
    if (before.rows === rows && added > before.added) latest.current();
  }, [rows, added]);
}
