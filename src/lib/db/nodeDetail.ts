import { translate } from "../../state/languageStore";

const count = (n: string) => Number(n).toLocaleString();

/** What a driver says of an object (`~1200 rows · its comment`, `≥40 keys`), in the user's language. */
export const nodeDetail = (detail: string) =>
  detail
    .replace(/^~(\d+) rows(?= · |$)/, (_, n: string) => translate("db.rowEstimate", { n: count(n) }))
    .replace(/^(≥?)(\d+) keys$/, (_, least: string, n: string) => least + translate("db.keyCount", { n: count(n) }));
