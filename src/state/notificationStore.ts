import type { TranslationKey } from "../lib/i18n/translations";
import { translate } from "./languageStore";
import { useToastStore } from "./toastStore";

export interface NotificationInput {
  titleKey: TranslationKey;
  params?: Record<string, string | number>;
  status: "success" | "warning" | "error" | "info";
  detail?: string;
  /** The user is looking at the thing that finished: it already answered them. */
  seenHere?: boolean;
}

/** Says that long work ended, to someone who went to look at something else meanwhile. */
export function notify({ titleKey, params, status, detail, seenHere }: NotificationInput): void {
  if (seenHere) return;
  const title = translate(titleKey, params);
  useToastStore.getState().pushToast(title, status, detail ? { detail } : undefined);
}

export const windowVisible = (): boolean => typeof document !== "undefined" && !document.hidden;
