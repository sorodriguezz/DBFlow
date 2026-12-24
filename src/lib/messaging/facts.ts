import type { TranslationKey } from "../i18n/translations";
import { bytes } from "./model";

const FACTS = ["topics", "partitions", "cluster", "vhost", "queues", "exchanges", "connections", "consumers", "server", "streams", "storage"];

type Translate = (key: TranslationKey) => string;

/** What a broker says of itself, named in the user's language; one we don't know keeps its own name. */
export const factLabel = (t: Translate, fact: string) => (FACTS.includes(fact) ? t(`messaging.fact.${fact}` as TranslationKey) : fact);

/** The one that is a size, as a size. */
export const factValue = (fact: string, value: string) => (fact === "storage" && /^\d+$/.test(value) ? bytes(Number(value)) : value);

export const brokerNote = (t: Translate, note: string) => (note.startsWith("JetStream is not enabled") ? t("messaging.noJetStream") : note);

/** Where a message went, without the backend's own words: `orders.new → ORDERS · #7`. */
export const publishedDetail = (detail: string) => detail.replace(/ · (routed|delivered)$/, "").replace(/ · stored in (.+) · seq (\d+)$/, " → $1 · #$2");
