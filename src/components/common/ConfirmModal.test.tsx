import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/**
 * The shared confirmation modal with more than two answers. `renderToStaticMarkup` reads a zustand
 * store's initial state, so the store hook is stood in for.
 */

const state = vi.hoisted(() => ({
  request: null as null | Record<string, unknown>,
  respond: () => {},
  pick: () => {},
}));

vi.mock("../../state/confirmStore", () => ({
  useConfirmStore: (select: (s: typeof state) => unknown) => select(state),
}));
vi.mock("../../state/languageStore", () => ({ useT: () => (key: string) => key }));

import { ConfirmModal } from "./ConfirmModal";
import { confirmKeyAction } from "./dialogKeys";

describe("ConfirmModal", () => {
  it("draws every answer, Cancel first and the default focused, with the listed items", () => {
    state.request = {
      message: "There are unsaved changes (2).",
      danger: true,
      items: ["src/a.ts — app", "notes.md — docs"],
      choices: [
        { id: "save", label: "Save all and quit", variant: "primary" },
        { id: "discard", label: "Quit without saving", variant: "danger" },
      ],
      settle: () => {},
    };
    const markup = renderToStaticMarkup(<ConfirmModal />);
    expect(markup).toContain("There are unsaved changes (2).");
    expect(markup).toContain("src/a.ts — app");
    expect(markup).toContain("notes.md — docs");
    const cancel = markup.indexOf("common.cancel");
    const save = markup.indexOf("Save all and quit");
    const discard = markup.indexOf("Quit without saving");
    expect(cancel).toBeGreaterThan(-1);
    expect(save).toBeGreaterThan(cancel);
    expect(discard).toBeGreaterThan(save);
    // Not the yes/no dialog's button: a many-answer question has no generic "Confirm".
    expect(markup).not.toContain("common.confirm");
  });

  it("asks in the title, says what comes of it under it, and names the action in its button", () => {
    state.request = { message: "Delete it?\nIts consoles go with it.\n\nServer: A", danger: true, confirmLabel: "Delete", settle: () => {} };
    const markup = renderToStaticMarkup(<ConfirmModal />);
    expect(markup).toMatch(/<h2[^>]*>Delete it\?<\/h2>/);
    expect(markup).toMatch(/<p[^>]*>Its consoles go with it\.\n\nServer: A<\/p>/);
    expect(markup).toContain(">Delete</span>");
    expect(markup).not.toContain("<ul");
    expect(markup).not.toContain("<svg");
  });
});

describe("what a reflex Enter answers", () => {
  it("stays when the first answer would lose something", () => {
    const lose = [{ id: "ROLLBACK", variant: "danger" }, { id: "COMMIT", variant: "secondary" }];
    expect(confirmKeyAction("Enter", "inert", lose)).toEqual({ kind: "cancel" });
    expect(confirmKeyAction("Enter", "inert", undefined, true)).toEqual({ kind: "cancel" });
    expect(confirmKeyAction("Enter", "inert", [{ id: "save" }])).toEqual({ kind: "pick", id: "save" });
    expect(confirmKeyAction("Enter", "inert")).toEqual({ kind: "confirm" });
  });
});
