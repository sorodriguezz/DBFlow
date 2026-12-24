import { translate } from "./languageStore";
import { aiCancel } from "../lib/tauri/ai";

/** One assistant question in flight. The backend finds the run by it to cancel it. */
export function newRunId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export const cancelAiRun = (runId: string): Promise<void> => aiCancel(runId);

/** Whether a failed run is one the user stopped, which is not an error to show. */
export function isCancellation(error: unknown): boolean {
  return String(error).includes("ai-cancelled");
}

/** Whether the assistant has no provider set up: the cure is in Settings, not in a retry. */
export function isAiOff(error: unknown): boolean {
  return String(error).startsWith("ai-off:");
}

export function aiErrorText(error: unknown): string {
  return isAiOff(error) ? translate("db.ai.off") : String(error);
}
