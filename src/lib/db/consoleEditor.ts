/** The editor of the console on screen, for what sits outside its panel: the assistant writes in it. */
let insert: ((text: string) => void) | null = null;

/** Returns what lets go of it, which does nothing once another console has taken its place. */
export function registerConsoleInsert(fn: (text: string) => void): () => void {
  insert = fn;
  return () => {
    if (insert === fn) insert = null;
  };
}

export const insertInConsole = (text: string): void => insert?.(text);
