import { isMac } from "./platform";

/**
 * What a browser offers and this window must not: reload, find in page, print, view source, the
 * inspector, going back. `browserAcceleratorKeys` turns them off on Windows; this covers the rest.
 */

type Keystroke = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

const FUNCTION_KEYS = new Set(["F3", "F5", "F7", "F12"]);
/** With Ctrl or ⌘: reload, print, view source, find, find next, downloads, save page, open file. */
const WITH_MOD = new Set(["KeyR", "KeyP", "KeyU", "KeyF", "KeyG", "KeyJ", "KeyS", "KeyO"]);
/** With Ctrl+Shift or ⌘⌥: the inspector, the console, the element picker, the network panel. */
const INSPECTOR = new Set(["KeyI", "KeyJ", "KeyC", "KeyK", "KeyE", "KeyM"]);

export function isBrowserKey(event: Keystroke, mac: boolean): boolean {
  if (FUNCTION_KEYS.has(event.key)) return true;
  if (event.key === "BrowserBack" || event.key === "BrowserForward" || event.key === "BrowserRefresh") return true;
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.key === "Home") return true;
  // Ctrl alone moves the caret in a macOS text field (Ctrl+F is one character on).
  if (!(mac ? event.metaKey : event.ctrlKey)) return false;
  if ((event.shiftKey || event.altKey) && INSPECTOR.has(event.code)) return true;
  return WITH_MOD.has(event.code) || event.code === "BracketLeft" || event.code === "BracketRight";
}

/**
 * The last word on every right-click and keystroke: the app's own menus and commands have answered
 * by the time either reaches the window, so what is left is the browser's to do, and it is stopped.
 * `onText` gets the right-clicks on something to write in or a selection, for a menu of the app's.
 */
export function guardBrowser(onText: (event: MouseEvent) => void): () => void {
  const menu = (event: MouseEvent) => {
    const taken = event.defaultPrevented;
    event.preventDefault();
    if (!taken) onText(event);
  };
  // A handler that stops the event on its way up would leave its default standing.
  const evenIfStopped = (event: Event) => {
    if (event.type === "keydown" && !isBrowserKey(event as KeyboardEvent, isMac())) return;
    event.stopPropagation = () => {
      event.preventDefault();
      Event.prototype.stopPropagation.call(event);
    };
  };
  const key = (event: KeyboardEvent) => {
    if (isBrowserKey(event, isMac())) event.preventDefault();
  };
  // A link or an image dragged out of the page is the browser's gesture too; rows and tabs use pointer events.
  const drag = (event: DragEvent) => event.preventDefault();
  window.addEventListener("contextmenu", evenIfStopped, true);
  window.addEventListener("keydown", evenIfStopped, true);
  window.addEventListener("contextmenu", menu);
  window.addEventListener("keydown", key);
  window.addEventListener("dragstart", drag);
  return () => {
    window.removeEventListener("contextmenu", evenIfStopped, true);
    window.removeEventListener("keydown", evenIfStopped, true);
    window.removeEventListener("contextmenu", menu);
    window.removeEventListener("keydown", key);
    window.removeEventListener("dragstart", drag);
  };
}
