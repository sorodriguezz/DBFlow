import { useUiStore } from "../state/uiStore";
import type { ShortcutScope } from "./shortcutTypes";

/** The scope of the part of the window on show. */
export function viewScope(): ShortcutScope {
  return useUiStore.getState().databasePart === "data" ? "db" : "messaging";
}

/** `a.b.c` → `a.b.c`, `a.b`, `a`. */
function withParents(scope: ShortcutScope): ShortcutScope[] {
  const out: ShortcutScope[] = [];
  let at = scope;
  for (;;) {
    out.push(at);
    const dot = at.lastIndexOf(".");
    if (dot < 0) break;
    at = at.slice(0, dot);
  }
  return out;
}

/**
 * The element the user last pressed the pointer on, for the keystrokes that arrive with the focus
 * on `<body>`.
 *
 * macOS WebKit does not focus a button, a row or a bare `div` on click, so after a click on a panel
 * the focus is nowhere and the keystroke's target is `<body>` — which made every scope declared on
 * that panel dead until something inside it took the focus. "Where the user last clicked" is what
 * they mean by "here", and it is what the scope chain falls back to. See `watchPointer`.
 */
let lastPointer: Element | null = null;

/** Tracks the last pointer press in a window. Returns the disposer. */
export function watchPointer(target: Window): () => void {
  const down = (event: PointerEvent) => {
    lastPointer = event.target instanceof Element ? event.target : null;
  };
  target.addEventListener("pointerdown", down, true);
  return () => target.removeEventListener("pointerdown", down, true);
}

export function shortcutAnchor(target: EventTarget | null): Element | null {
  if (typeof Element === "undefined") return null;
  const element =
    target instanceof Element ? target : typeof document !== "undefined" ? document.activeElement : null;
  const nowhere = !element || element === document.body || element === document.documentElement;
  if (nowhere && lastPointer?.isConnected) return lastPointer;
  return element;
}

/** The scopes a keystroke is in, most specific first, and how many of them came from the page
 *  around the focus rather than from the view. */
export interface ScopeChain {
  scopes: ShortcutScope[];
  /** `scopes[0 .. local)` are the focus's own surroundings; the rest are the view's and `global`. */
  local: number;
}

/**
 * The chain of scopes a keystroke is matched against.
 *
 * 1. Every `data-shortcut-scope` around the focus, innermost first — what the component the user is
 *    in says about itself.
 * 2. The scopes the runtime knows without being told: `code` inside a Monaco editor (but not
 *    in its find, replace or rename boxes, which are ordinary fields).
 *    These come *after* the declared ones on purpose: a SQL console or a request body is a Monaco
 *    editor too, and ⌘Enter there has to run the query or send the request — the component around
 *    the editor knows what the editor is for, and the editor does not.
 * 3. The active view's scope.
 * 4. `global`.
 *
 * Each declared scope brings its parents (`db.grid` brings `db`), and nothing appears twice.
 */
export function scopeChain(target: EventTarget | null): ScopeChain {
  const scopes: ShortcutScope[] = [];
  const add = (scope: ShortcutScope) => {
    for (const s of withParents(scope)) if (!scopes.includes(s)) scopes.push(s);
  };

  const start = shortcutAnchor(target);
  const auto: ShortcutScope[] = [];
  if (start) {
    const inWidgetField = !!start.closest(".monaco-inputbox");
    for (let el: Element | null = start; el; el = el.parentElement) {
      const declared = el.getAttribute("data-shortcut-scope");
      if (declared) for (const scope of declared.split(/\s+/)) if (scope) add(scope);
      if (!inWidgetField && el.classList.contains("monaco-editor") && !auto.includes("code")) {
        auto.push("code");
      }
    }
  }
  for (const scope of auto) add(scope);
  const local = scopes.length;

  add(viewScope());
  add("global");
  return { scopes, local };
}

/** Whether a scope is live in a chain — itself or, for `global`, always. */
export function scopeRank(chain: ScopeChain, scope: ShortcutScope): number {
  return chain.scopes.indexOf(scope);
}
