import { defaultConnectionConfig, type DbConnectionConfig, type DbKind } from "../../types/database";
import { liftUrlSecret } from "./connectionSecrets";

/**
 * A connection handed from one person to another as a single link: `dbflow://connection?d=` +
 * base64url(JSON), unpadded. `codeflow://connection?d=` carries the same thing and is read too when
 * pasted — this app doesn't register that scheme, which belongs to CodeFlow.
 *
 * **The password is opt-in, and it never passes through the webview on the way out.** There is
 * deliberately no command that returns a saved one. A link without it is built here; a link with it is
 * built by the backend (`db_copy_share_link_with_password`), which reads the keychain, writes the link
 * straight to the clipboard and clears it after a while.
 *
 * It is an encoding, not encryption: anyone holding a link with a password can read the password.
 *
 * **What comes in is somebody else's text.** It may say where a server is and how to talk to it, not
 * what to run or load on this computer: `importedConfig` leaves out start-up scripts, driver options
 * that name code, and file paths, and says which.
 */

export const SHARE_LINK_PREFIX = "dbflow://connection?d=";
/** Far more than any connection needs; past it the text isn't decoded at all. */
const MAX_DATA = 64 * 1024;
const SHARE_VERSION = 1;

/** What a link carries. */
export interface SharedConnection {
  v: number;
  name: string;
  /** The saved settings, without `id` or `password`. */
  spec: Partial<DbConnectionConfig> & { kind: DbKind };
  /** Present only when the sender chose to include it. */
  password?: string;
}

const KINDS: readonly DbKind[] = [
  "postgres",
  "supabase",
  "sqlserver",
  "iris",
  "mongodb",
  "redis",
  "mysql",
  "mariadb",
  "sqlite",
  "oracle",
  "jdbc",
];

/**
 * The payload for a saved connection, ready to encode.
 *
 * A URL that still carries a password of its own (one saved before passwords were lifted out of
 * URLs) has it removed here: "without password" has to mean without, whichever box it was typed in.
 */
export function sharePayload(name: string, config: DbConnectionConfig): SharedConnection {
  const { id: _id, password: _password, entra_account: _account, ...rest } = config;
  const lifted = liftUrlSecret(config.kind, config.url);
  return {
    v: SHARE_VERSION,
    name,
    spec: {
      ...rest,
      url: lifted.password !== null ? lifted.url : config.url,
      user: lifted.user ?? config.user,
    },
  };
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(data: string): string {
  const normal = data.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normal + "=".repeat((4 - (normal.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** The link for a payload that carries no password — see the module comment for the other kind. */
export function encodeShareLink(payload: SharedConnection): string {
  return SHARE_LINK_PREFIX + toBase64Url(JSON.stringify(payload));
}

/**
 * The connection a pasted text carries, or `null` when it carries none.
 *
 * Finds the link anywhere in the text — a chat message pasted whole, with a greeting around it or
 * wrapped in angle brackets by the app it came through — and refuses anything that does not decode
 * to a payload this build understands.
 */
export function decodeShareLink(text: string): SharedConnection | null {
  const match = /\b(?:dbflow|codeflow):\/\/connection\/?\?(?:[^\s"'<>]*&)?d=([A-Za-z0-9_-]+)/.exec(text);
  if (!match || match[1].length > MAX_DATA) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(match[1]));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const value = parsed as Record<string, unknown>;
  if (value.v !== SHARE_VERSION) return null;
  if (typeof value.name !== "string" || value.name.length > 200) return null;
  const spec = value.spec as Record<string, unknown> | undefined;
  if (!spec || typeof spec !== "object" || !KINDS.includes(spec.kind as DbKind)) return null;
  const password = typeof value.password === "string" && value.password !== "" ? value.password : undefined;
  return {
    v: SHARE_VERSION,
    name: value.name,
    spec: spec as SharedConnection["spec"],
    ...(password !== undefined ? { password } : {}),
  };
}

/** Something a link carried that was left out. */
export type LeftOut = "startupScript" | "options" | "paths";

export interface ImportedConfig {
  config: DbConnectionConfig;
  /** The password the link carried, wherever it was: its own field, the URL or an option. */
  password: string | null;
  leftOut: LeftOut[];
}

/** Options that name a class to load or a file to run rather than a server to reach. The backend's
 *  batch import has the same two lists (`migration.rs`). */
const NAMES_CODE = /class|factory|plugin|interceptor|^socketfactoryarg$/i;
const NAMES_A_SECRET = /password|passwd|pwd|secret|token|apikey|api_key|accesskey|privatekey|private_key|credential/i;
const PATHS = ["ssl_ca_file", "ssl_cert_file", "ssl_key_file", "ssh_key_file"] as const;

const isPairs = (value: unknown): value is [string, string][] =>
  Array.isArray(value) && value.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every((part) => typeof part === "string"));

/**
 * The settings a shared connection is saved with on this side.
 *
 * Laid over the engine's defaults, and only the fields this build knows: a value of the wrong type (a
 * port as a string) is dropped rather than saved, so the form never opens on something it cannot show.
 */
export function importedConfig(shared: SharedConnection): ImportedConfig {
  const base = defaultConnectionConfig(shared.spec.kind);
  const next: Record<string, unknown> = { ...base };
  const leftOut = new Set<LeftOut>();
  for (const key of Object.keys(base) as (keyof DbConnectionConfig)[]) {
    if (key === "id" || key === "password" || key === "kind" || key === "entra_account") continue;
    const incoming = (shared.spec as Record<string, unknown>)[key];
    if (incoming === undefined) continue;
    const expected = base[key];
    if (key === "options" || key === "url_values") {
      if (!isPairs(incoming)) continue;
      const safe = incoming.filter(([name]) => !NAMES_CODE.test(name) && !NAMES_A_SECRET.test(name));
      if (safe.length < incoming.length) leftOut.add("options");
      next[key] = safe;
    } else if (Array.isArray(expected) ? Array.isArray(incoming) : typeof incoming === typeof expected) {
      next[key] = incoming;
    }
  }
  const config = { ...(next as unknown as DbConnectionConfig), id: "", password: "", kind: shared.spec.kind };
  if (config.startup_script.trim()) leftOut.add("startupScript");
  config.startup_script = "";
  for (const path of PATHS) {
    if (config[path]) leftOut.add("paths");
    config[path] = "";
  }
  const lifted = liftUrlSecret(config.kind, config.url);
  if (lifted.password !== null) {
    config.url = lifted.url;
    config.user = lifted.user ?? config.user;
  }
  return { config, password: shared.password ?? lifted.password, leftOut: [...leftOut] };
}
