import { create } from "zustand";
import { isCredentialStoreError } from "../lib/db/dbErrors";

/**
 * The connection whose password the system's credential store couldn't give, if any — what
 * `SessionPasswordDialog` asks about.
 *
 * The password typed there lives in the backend's memory until the app closes. There is no "save it
 * somewhere else": a locked keychain is a reason to ask, never to write the password in a file.
 */
export interface CredentialPrompt {
  connectionId: string;
  /** A broker's secret instead of a database's password: they are stored apart. */
  messaging: boolean;
  reason: string;
  retry: () => void;
}

interface CredentialState {
  prompt: CredentialPrompt | null;
  close: () => void;
}

export const useCredentialStore = create<CredentialState>((set) => ({
  prompt: null,
  close: () => set({ prompt: null }),
}));

/** Asks for a password for this session when that is what `error` is about. Returns whether it did. */
export function offerSessionPassword(error: unknown, connectionId: string, retry: () => void, messaging = false): boolean {
  if (!isCredentialStoreError(error)) return false;
  // The first question stays: a tree with ten open nodes fails ten times for one locked keychain.
  if (!useCredentialStore.getState().prompt) {
    useCredentialStore.setState({ prompt: { connectionId, messaging, reason: String(error), retry } });
  }
  return true;
}
