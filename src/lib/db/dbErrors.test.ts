import { describe, expect, it, vi } from "vitest";

vi.mock("../../state/languageStore", () => ({
  translate: (key: string, params?: Record<string, string>) => `${key}${params ? ` ${JSON.stringify(params)}` : ""}`,
}));

import { dbErrorText, isCredentialStoreError, isOutcomeUnknown } from "./dbErrors";

describe("errors that mean something other than what the server said", () => {
  it("tells a write that may have been applied from one that was refused", () => {
    const cut = "outcome-unknown: connection reset by peer";
    expect(isOutcomeUnknown(cut)).toBe(true);
    expect(dbErrorText(cut)).toBe('db.outcomeUnknown {"reason":"connection reset by peer"}');
    expect(isOutcomeUnknown("duplicate key value")).toBe(false);
    expect(dbErrorText("duplicate key value")).toBe("duplicate key value");
  });

  it("blames the credential store when the server was never asked", () => {
    const locked = new Error("credential-store: the keychain is locked");
    expect(isCredentialStoreError(locked)).toBe(true);
    expect(dbErrorText(locked)).toBe('db.storeUnavailable {"reason":"the keychain is locked"}');
  });

  it("words the backend's refusal of an unconfirmed production write", () => {
    expect(dbErrorText("confirm-production: UPDATE")).toBe("db.productionUnconfirmed");
  });

  it("words a read-only refusal, whichever statement it names", () => {
    expect(dbErrorText("This connection is marked read-only, so `DELETE` was not sent. Turn off…")).toBe("db.readOnlyRefused");
  });
});
