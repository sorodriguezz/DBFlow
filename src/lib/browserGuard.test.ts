import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardBrowser, isBrowserKey } from "./browserGuard";

const key = (code: string, held: Partial<KeyboardEvent> = {}) =>
  ({ key: code.replace("Key", "").toLowerCase(), code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...held }) as KeyboardEvent;

describe("browser keys", () => {
  it.each([
    [key("F5", { key: "F5" })],
    [key("F12", { key: "F12" })],
    [key("KeyR", { ctrlKey: true })],
    [key("KeyR", { ctrlKey: true, shiftKey: true })],
    [key("KeyP", { ctrlKey: true })],
    [key("KeyU", { ctrlKey: true })],
    [key("KeyI", { ctrlKey: true, shiftKey: true })],
    [key("KeyC", { ctrlKey: true, shiftKey: true })],
  ])("stops %o", (event) => expect(isBrowserKey(event, false)).toBe(true));

  it("stops the macOS inspector and reload", () => {
    expect(isBrowserKey(key("KeyI", { metaKey: true, altKey: true }), true)).toBe(true);
    expect(isBrowserKey(key("KeyR", { metaKey: true }), true)).toBe(true);
  });

  it("leaves writing alone", () => {
    for (const code of ["KeyC", "KeyV", "KeyX", "KeyA", "KeyZ"]) expect(isBrowserKey(key(code, { ctrlKey: true }), false)).toBe(false);
    expect(isBrowserKey(key("KeyF", { ctrlKey: true }), true)).toBe(false);
    expect(isBrowserKey(key("KeyR"), false)).toBe(false);
  });
});

describe("right-click", () => {
  const onText = vi.fn();
  let stop: () => void;
  beforeEach(() => {
    vi.stubGlobal("window", new EventTarget());
    stop = guardBrowser(onText);
  });
  afterEach(() => (stop(), onText.mockReset(), vi.unstubAllGlobals()));
  const press = () => {
    const event = new Event("contextmenu", { cancelable: true });
    window.dispatchEvent(event);
    return event;
  };

  it("never reaches the browser's menu", () => {
    expect(press().defaultPrevented).toBe(true);
    expect(onText).toHaveBeenCalledOnce();
  });

  it("nor when something below stops the event", () => {
    window.addEventListener("contextmenu", (event) => event.stopPropagation(), true);
    expect(press().defaultPrevented).toBe(true);
  });

  it("leaves alone what a menu of the app's already answered", () => {
    // With one target there is no path to climb: the app's menu goes first by being there first.
    stop();
    window.addEventListener("contextmenu", (event) => event.preventDefault());
    stop = guardBrowser(onText);
    press();
    expect(onText).not.toHaveBeenCalled();
  });
});
