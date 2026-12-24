import { offerDriverDownload } from "../../state/driverStore";
import { translate } from "../../state/languageStore";
import { pushErrorToast } from "../../state/toastStore";
import { microsoftFailure } from "./connectionFailure";
import { driverErrorText } from "./drivers";

/** What the backend puts in front of the errors this window has to tell apart. */
const OUTCOME_UNKNOWN = "outcome-unknown:";
const CREDENTIAL_STORE = "credential-store:";
/** How every read-only refusal of the backend begins, whichever writer it stopped. */
const READ_ONLY = "This connection is marked read-only";
const CONFIRM_PRODUCTION = "confirm-production:";

const after = (text: string, prefix: string) => text.slice(text.indexOf(prefix) + prefix.length).trim();

/** A write cut off before its answer: it may or may not have been applied, and nothing repeats it. */
export const isOutcomeUnknown = (error: unknown): boolean => String(error).includes(OUTCOME_UNKNOWN);

/** The system's credential store is locked, missing or refused — the server was never asked. */
export const isCredentialStoreError = (error: unknown): boolean => String(error).includes(CREDENTIAL_STORE);

/** An error as a person should read it. */
export function dbErrorText(error: unknown): string {
  const text = String(error);
  if (isOutcomeUnknown(text)) return translate("db.outcomeUnknown", { reason: after(text, OUTCOME_UNKNOWN) });
  if (isCredentialStoreError(text)) return translate("db.storeUnavailable", { reason: after(text, CREDENTIAL_STORE) });
  if (text.includes(READ_ONLY)) return translate("db.readOnlyRefused");
  if (text.includes(CONFIRM_PRODUCTION)) return translate("db.productionUnconfirmed");
  const microsoft = microsoftFailure(text);
  if (microsoft) return translate(`db.fail.${microsoft}`);
  return driverErrorText(error);
}

/**
 * An error as a toast — unless it says a driver's files aren't downloaded, which is a question
 * (`DriverDownloadDialog`) rather than a sentence to read and dismiss.
 */
export function reportDbError(error: unknown): void {
  if (!offerDriverDownload(error)) pushErrorToast(dbErrorText(error));
}
