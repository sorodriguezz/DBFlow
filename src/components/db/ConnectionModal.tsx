import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Download,
  Link2,
  Loader2,
  Minus,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  Share2,
  ClipboardCopy,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { Modal, GhostButton } from "../common/Modal";
import { INPUT, Row } from "./dbChrome";
import { DriverGlyph } from "./DbLogo";
import { Checkbox } from "../common/Checkbox";
import { EmptyState } from "../common/EmptyState";
import { Select } from "../common/Select";
import { Segmented } from "../common/Segmented";
import { DriverMenu, menuAnchor } from "./DriverMenu";
import { DriversView } from "./DriversView";
import { ImportConnectionDialog, ShareConnectionDialog } from "./ConnectionShareDialogs";
import { connectionText } from "../../lib/db/connectionText";
import { microsoftFailure, readConnectionFailure, type ConnectFix } from "../../lib/db/connectionFailure";
import { addressOf, isAddress, parseAddress } from "../../lib/db/connectionUrl";
import { ConnectionFailure } from "./ConnectionFailure";
import { FileRow } from "./FileRow";
import { MicrosoftAccount, MicrosoftDirectory } from "./MicrosoftAccount";
import { LOGIN_HINT, LOGIN_LABEL, LOGIN_PASSWORD, LOGIN_USER } from "../../lib/db/logins";
import { OracleAddress, OracleRole, SignInFields, isTns, option, withOption } from "./ConnectionSignIn";
import { writeClipboardText } from "../../lib/clipboard";
import { UNGROUPED, parseSpec, redactUrl, urlHasPassword, useDbStore } from "../../state/dbStore";
import { dbHasPassword, dbSchemaCatalog } from "../../lib/tauri/dbCommands";
import { isUnknownHostKeyError } from "../../lib/hostKey";
import { useHostKeyStore } from "../../state/hostKeyStore";
import { chooseAction, confirmAction } from "../../state/confirmStore";
import { pushErrorToast, useToastStore } from "../../state/toastStore";
import { dbErrorText } from "../../lib/db/dbErrors";
import { useT } from "../../state/languageStore";
import type { TranslationKey } from "../../lib/i18n/translations";
import {
  catalogDriver,
  connectionDriverId,
  databaseWord,
  driverEngineInfo,
  driverFilesError,
  driverForm,
  driverPort,
  effectiveDriver,
  fieldValue,
  jdbcUrlPreview,
  newConnectionConfig,
  rowDriverId,
  shownLogin,
  type DriverDef,
  type DriverForm,
  type DriverLogin,
} from "../../lib/db/drivers";
import { driverReadiness, offerDriverDownload, useDriverDef, useDriverStore } from "../../state/driverStore";
import {
  type DbAuthMethod,
  type DbConnectionConfig,
  type DbConnectionRow,
  type DbDriverSettings,
  type DbEnvironment,
  ENVIRONMENT_COLOR,
  type DbKind,
  type DbSchemaGroup,
  type DbServerInfo,
  type DbSslMode,
} from "../../types/database";
import { buttonClass } from "../common/Button";
import { fieldClass } from "../common/recipes";

/**
 * The connection dialog: every saved connection down the left, the selected one's settings on the
 * right.
 *
 * It used to be a single-connection sheet, opened once per connection from the tree. That is the
 * wrong shape for the job it is actually asked to do — "set up my databases" is a session, not one
 * edit, and doing it a sheet at a time meant closing and reopening the dialog to copy a host from
 * one connection to the next. The list makes the set the subject, which is also what makes the
 * dialog worth opening from the workspace itself and not only from a connection's own menu.
 *
 * What it is careful about, beyond the layout:
 *
 * **The driver is chosen before this opens.** It decides what every field below it means — the
 * default port, the word for "database", the shape of the URL, for a JDBC driver which fields its
 * URL template asks for at all — so it is asked by the menu the `+` expands (see `DriverMenu`) and
 * the dialog opens already dressed for the answer. The picker stays above the tabs, because changing
 * your mind about an existing connection is a real edit.
 *
 * **Data sources and drivers.** The list on the left has two halves, as DataGrip's does: the
 * connections, and the drivers they are made with (`DriversView`) — where a JDBC driver's files are
 * downloaded, its class and URL templates changed, and its JVM configured. A test or a connect that
 * finds a driver's files missing asks to download them (`DriverDownloadDialog`) and tries again.
 *
 * **Fields or URL, never both.** They are alternatives — a pasted URI overrides every field — so
 * they are a two-mode switch rather than two sections where one silently wins. The old version
 * dimmed the fields when a URL was present, which left the user reading greyed-out boxes to work out
 * which half was live.
 *
 * **The password.** A saved one is never read back — there is no command that returns it — so the
 * box shows a "saved" placeholder and stays empty. Leaving it empty on save keeps whatever is in the
 * keychain; typing replaces it; the trash button removes it. That is the only model that doesn't
 * either lie about what is stored or make the user re-type a credential to change a port.
 *
 * **Unsaved edits are never dropped without asking** — neither on the way to another connection nor
 * on the way out, whether by Close, Cancel or Escape.
 */

type Mode = "fields" | "url";
type Tab = "general" | "options" | "ssh" | "schemas" | "advanced";
type View = "sources" | "drivers";

/** A driver by id, as the user has it — falling back to PostgreSQL for one nobody knows, which is
 *  what a blank form has always opened on. */
function driverFor(id: string | null): DriverDef {
  const settings = useDriverStore.getState().settings;
  return (id ? effectiveDriver(id, settings) : null) ?? catalogDriver("postgresql")!;
}

/** The blank form a new connection with this driver starts from. */
function blankConfig(driverId: string | null): DbConnectionConfig {
  return newConnectionConfig(driverFor(driverId));
}

/** The three states the right-hand pane loads from an entry in the list. */
function editorState(row: DbConnectionRow | null, driverId: string | null) {
  const spec = row ? parseSpec(row) : null;
  const config = spec ?? blankConfig(driverId);
  const def = effectiveDriver(connectionDriverId(config), useDriverStore.getState().settings);
  return {
    name: row?.name ?? "",
    config,
    // Opens on whichever half is actually in use, so editing a URL-based connection doesn't start
    // on a form of empty fields that aren't being used. A driver with no URL template can only be
    // reached by URL.
    mode: (spec?.url || (config.kind === "jdbc" && !def?.urls?.length) ? "url" : "fields") as Mode,
  };
}

/**
 * Whether two configs would connect to the same place.
 *
 * Field by field rather than a `JSON.stringify` comparison: one side comes from a form and the other
 * from `JSON.parse`, and their key order is only incidentally the same — a stringify would call a
 * connection dirty because its spec was written by an older build.
 */
function sameConfig(a: DbConnectionConfig, b: DbConnectionConfig) {
  return (
    a.kind === b.kind &&
    connectionDriverId(a) === connectionDriverId(b) &&
    a.url_template === b.url_template &&
    (a.login ?? "") === (b.login ?? "") &&
    a.url_values.length === b.url_values.length &&
    a.url_values.every(([key, value], i) => b.url_values[i]?.[0] === key && b.url_values[i]?.[1] === value) &&
    a.host === b.host &&
    a.port === b.port &&
    a.database === b.database &&
    a.user === b.user &&
    a.url === b.url &&
    a.ssl === b.ssl &&
    a.read_only === b.read_only &&
    a.environment === b.environment &&
    a.connect_timeout_ms === b.connect_timeout_ms &&
    a.show_all_databases === b.show_all_databases &&
    a.object_filter === b.object_filter &&
    a.object_filter_enabled === b.object_filter_enabled &&
    a.schema_filter === b.schema_filter &&
    a.schema_filter_enabled === b.schema_filter_enabled &&
    a.schema_object_filters.length === b.schema_object_filters.length &&
    a.schema_object_filters.every(
      (entry, i) =>
        b.schema_object_filters[i]?.schema === entry.schema &&
        b.schema_object_filters[i]?.pattern === entry.pattern &&
        b.schema_object_filters[i]?.enabled === entry.enabled,
    ) &&
    a.keep_alive_secs === b.keep_alive_secs &&
    a.auto_disconnect_secs === b.auto_disconnect_secs &&
    a.startup_script === b.startup_script &&
    a.ssl_ca_file === b.ssl_ca_file &&
    a.ssl_cert_file === b.ssl_cert_file &&
    a.ssl_key_file === b.ssl_key_file &&
    a.ssh_enabled === b.ssh_enabled &&
    a.ssh_host === b.ssh_host &&
    a.ssh_port === b.ssh_port &&
    a.ssh_user === b.ssh_user &&
    a.ssh_key_file === b.ssh_key_file &&
    a.auth_method === b.auth_method &&
    a.tenant_id === b.tenant_id &&
    (a.entra_account ?? "") === (b.entra_account ?? "") &&
    (a.entra_client_id ?? "") === (b.entra_client_id ?? "") &&
    a.schemas_filtered === b.schemas_filtered &&
    a.visible_schemas.length === b.visible_schemas.length &&
    a.visible_schemas.every((name, i) => b.visible_schemas[i] === name) &&
    a.options.length === b.options.length &&
    a.options.every(([key, value], i) => b.options[i]?.[0] === key && b.options[i]?.[1] === value)
  );
}

export function ConnectionModal({
  connectionId,
  newDriver,
  newGroup = "",
  initialDriver,
  onClose,
}: {
  /** The connection to open on. Ignored when `newDriver` is set. */
  connectionId: string | null;
  /** Set when the dialog was opened to create a connection, holding the driver already chosen. */
  newDriver: string | null;
  /** Which folder a connection created here lands in — set when the dialog was opened from a
   * group's own menu. Empty is ungrouped, which is where every other entry point puts one. */
  newGroup?: string;
  /** Opens on the Drivers list, on this driver — `""` for the list with the first one. */
  initialDriver?: string;
  onClose: () => void;
}) {
  const t = useT();
  const connections = useDbStore((s) => s.connections);
  const store = useDbStore.getState();

  /** The row being edited. `null` means the draft — the unsaved new connection, when one exists. */
  const [selected, setSelected] = useState<string | null>(
    newDriver ? null : connectionId ?? connections[0]?.id ?? null,
  );
  /** Non-null while an unsaved new connection sits at the bottom of the list: its driver. */
  const [draftDriver, setDraftDriver] = useState<string | null>(newDriver);
  const [driverMenu, setDriverMenu] = useState<{ x: number; y: number; change: boolean } | null>(null);
  const [view, setView] = useState<View>(initialDriver !== undefined ? "drivers" : "sources");
  /** The driver the Drivers half shows. */
  const [driverSelected, setDriverSelected] = useState<string | null>(initialDriver || "postgresql");
  /** Unsaved changes to drivers, by id — applied with the dialog's Apply and Save, like the rest. */
  const [driverDrafts, setDriverDrafts] = useState<Record<string, DbDriverSettings>>({});
  const driversDirty = Object.keys(driverDrafts).length > 0;

  useEffect(() => {
    void useDriverStore.getState().load();
  }, []);

  // "Open driver settings" from a download prompt raised by this dialog's own test. Only a request
  // made after the dialog opened counts — the store keeps the last one.
  const focus = useDriverStore((s) => s.focus);
  const focusAtOpen = useRef(focus?.nonce);
  useEffect(() => {
    if (!focus || focus.nonce === focusAtOpen.current) return;
    setView("drivers");
    setDriverSelected(focus.driverId);
  }, [focus]);

  const first = useMemo(
    () => editorState(connections.find((c) => c.id === selected) ?? null, draftDriver),
    // Once, for the initial selection. Every later load goes through `load`.
    [],
  );
  const [name, setName] = useState(first.name);
  const [config, setConfig] = useState<DbConnectionConfig>(first.config);
  const [mode, setMode] = useState<Mode>(first.mode);
  const [tab, setTab] = useState<Tab>("general");
  const [password, setPassword] = useState("");
  /** Whether the keychain already holds one. Decides the placeholder and whether "clear" is shown. */
  const [hasStored, setHasStored] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [testing, setTesting] = useState(false);
  const [outcome, setOutcome] = useState<
    { ok: true; info: DbServerInfo } | { ok: false; error: string } | null
  >(null);
  const [saving, setSaving] = useState(false);
  /** Said once after an address was taken apart, until the form changes connection. */
  const [splitNote, setSplitNote] = useState<"db.addressSplit" | "db.addressSplitPassword" | "db.addressAsUrl" | null>(null);
  /** What is typed over the list, to find one connection among many. */
  const [search, setSearch] = useState("");
  /** Whether the keyring picker is up. Also passed to the dialog as `busy`, which is what stops
   *  Escape from closing this form out from under it. */
  /** The SSH host-key dialog, opened over this one by a failed test — `busy` for the same reason. */
  const hostKeyOpen = useHostKeyStore((s) => s.target !== null);
  /** The share and import dialogs, opened over this one — `busy` while they are up, like the picker. */
  const [sharing, setSharing] = useState(false);
  const [importing, setImporting] = useState(false);

  const driverId = connectionDriverId(config);
  const driverDef = useDriverDef(driverId);
  const engine = driverEngineInfo(driverDef, config.kind);
  /** What a JDBC driver's URL template asks for; `null` for the engines with fields of their own. */
  const atMicrosoft = config.auth_method !== "password";
  /** How it signs in, when the fields say so: a pasted URL or a Microsoft account decide it themselves. */
  const login = atMicrosoft || mode === "url" ? null : shownLogin(driverDef, config.login);
  const jdbc: DriverForm | null =
    config.kind === "jdbc" && driverDef ? driverForm(driverDef, config.url_template, login) : null;
  const defaultPort = (driverDef ? driverPort(driverDef, config) : 0) || engine.defaultPort;
  /** Oracle by a name out of `tnsnames.ora`, which brings its own host. */
  const tns = config.kind === "oracle" && mode !== "url" && isTns(config);
  /**
   * A file on this machine rather than a server: SQLite, or a JDBC template with no host in it
   * (DuckDB, an embedded H2). No tunnel, no TLS, no host in the name.
   */
  const local = jdbc ? !jdbc.host : engine.file;
  /** Whether the URL is what connects: the URL half chosen, or a driver with no template to fill. */
  const urlMode = mode === "url" || Boolean(jdbc && !jdbc.template);
  /** Whether the URL on screen already carries a password, which is what makes the separate box
   *  redundant rather than optional — see the box's own comment below. */
  const passwordInUrl = urlMode && urlHasPassword(config.url, config.kind);
  /** Signs in to Microsoft as somebody, with no password of the connection's own. */
  const asPerson = config.auth_method === "entra_browser" || config.auth_method === "entra_cli";
  /** Signed in on Microsoft's page, only Postgres and MySQL still log in as somebody the form names. */
  const accountIsUser = asPerson && config.kind !== "postgres" && config.kind !== "mysql";
  const microsoft = takesMicrosoft(config.kind, driverId);
  /** An engine's own URL names its user; Microsoft's account is never in it. */
  const asksUser = jdbc
    ? jdbc.user && !accountIsUser
    : urlMode
      ? config.auth_method === "entra_password" || config.auth_method === "entra_service_principal"
      : !accountIsUser && login?.user !== false;
  const asksPassword = !asPerson && !passwordInUrl && (jdbc ? jdbc.password : login?.password !== false);
  const driverOverview = useDriverStore((s) => s.overview);
  const driverSettings = useDriverStore((s) => s.settings);
  const readiness = driverDef ? driverReadiness(driverDef, driverOverview, driverSettings) : null;
  const row = connections.find((c) => c.id === selected) ?? null;
  const savedSpec = row ? parseSpec(row) : null;
  const savedMethod = savedSpec?.auth_method ?? null;

  useEffect(() => {
    if (!selected) return;
    void dbHasPassword(selected)
      .then(setHasStored)
      .catch(() => setHasStored(false));
    // Only for the connection the dialog opened on; `load` handles every later selection.
  }, []);

  const patch = (partial: Partial<DbConnectionConfig>) => {
    setConfig((current) => ({ ...current, ...partial }));
    setOutcome(null);
  };

  /** The driver a Windows account took this connection away from, to give it back with any other. */
  const lentBy = useRef<string | null>(null);

  /** One of the driver's own ways of signing in — or of the driver that has it, when this one doesn't. */
  const setLogin = (next: DriverLogin) => {
    const usual = blankConfig(driverId).user;
    const elsewhere = next.id === "windows" || next.id === "ldap" || next.id === "application";
    const change: Partial<DbConnectionConfig> = {
      auth_method: "password",
      login: next.id,
      // «sa» is nobody in a Windows domain either.
      user: elsewhere && config.user === usual ? "" : !elsewhere && !config.user ? usual : config.user,
      // Neither a directory's password nor a certificate travels without it.
      ...((next.id === "ldap" || next.id === "x509") && config.ssl === "disable" ? { ssl: "require" as DbSslMode } : {}),
    };
    if (next.driver) {
      lentBy.current = driverId;
      setDriver(next.driver);
    } else if (lentBy.current && next.id !== "windows") {
      setDriver(lentBy.current);
      lentBy.current = null;
    }
    patch(change);
  };

  /** Changing how it signs in. The engine's conventional user («sa») is nobody at Microsoft. */
  const setAuth = (auth_method: DbAuthMethod) => {
    const usual = blankConfig(driverId).user;
    const user = auth_method !== "password" && config.user === usual ? "" : auth_method === "password" && !config.user ? usual : config.user;
    if (lentBy.current) setDriver(lentBy.current);
    lentBy.current = null;
    patch({ auth_method, user });
  };

  /**
   * Switching driver keeps what is driver-independent — a host and user typed before the switch.
   * The driver's own defaults (its port, its conventional user) come with it.
   */
  const setDriver = (nextId: string) => {
    const defaults = blankConfig(nextId);
    const keepsLogin = driverFor(nextId).logins?.some((login) => login.id === config.login);
    const sameEngine = defaults.kind === config.kind;
    setConfig((current) => ({
      ...defaults,
      id: current.id,
      // A host means nothing to a driver addressed by an account or a file, and an empty one to a
      // driver that has a host means "localhost" again.
      host: defaults.host === "" ? "" : current.host || defaults.host,
      user: current.user || defaults.user,
      login: keepsLogin ? current.login : defaults.login,
      // A sibling on the same session — CockroachDB for PostgreSQL — keeps the filters and options
      // that were set; they still mean the same thing.
      ...(sameEngine
        ? {
            visible_schemas: current.visible_schemas,
            schemas_filtered: current.schemas_filtered,
            schema_filter: current.schema_filter,
            schema_filter_enabled: current.schema_filter_enabled,
            object_filter: current.object_filter,
            object_filter_enabled: current.object_filter_enabled,
            schema_object_filters: current.schema_object_filters,
            startup_script: current.startup_script,
            ssl: current.ssl,
            auth_method: takesMicrosoft(defaults.kind, nextId) ? current.auth_method : "password",
            tenant_id: current.tenant_id,
            entra_account: current.entra_account,
            entra_client_id: current.entra_client_id,
          }
        : {}),
      url: current.url,
      options: current.options,
      read_only: current.read_only,
      environment: current.environment,
      show_all_databases: current.show_all_databases,
      // How you reach the host and how long you hold it are true of the network and the machine,
      // not of the engine listening on it — a tunnel to a bastion survives realising you meant
      // MySQL rather than Postgres.
      keep_alive_secs: current.keep_alive_secs,
      auto_disconnect_secs: current.auto_disconnect_secs,
      ssl_ca_file: current.ssl_ca_file,
      ssl_cert_file: current.ssl_cert_file,
      ssl_key_file: current.ssl_key_file,
      ssh_enabled: current.ssh_enabled,
      ssh_host: current.ssh_host,
      ssh_port: current.ssh_port,
      ssh_user: current.ssh_user,
      ssh_key_file: current.ssh_key_file,
      // A port typed explicitly is kept; the engine's default (0) follows the new engine.
      port: current.port,
      database: current.database || defaults.database,
    }));
    // A driver without a URL template can only be reached by URL.
    const next = driverFor(nextId);
    if (next.engine === "jdbc" && !next.urls?.length) setMode("url");
    setOutcome(null);
  };

  /**
   * The name to save when the box is left empty.
   *
   * `user@host/database` rather than the engine's name: a workspace with three Postgres connections
   * called "PostgreSQL", "PostgreSQL copy" and "PostgreSQL copy copy" is the outcome of defaulting to
   * the engine, and this is the one piece of information that tells them apart.
   */
  const derivedName = useMemo(() => {
    // A file is named by its file name — `shop.db` — which is what tells two SQLite connections
    // apart; "localhost" would be the same for all of them.
    if (local && !urlMode) {
      const file = config.database.trim().split(/[\\/]/).pop() ?? "";
      return file || engine.label;
    }
    if (urlMode && config.url.trim()) {
      try {
        const url = new URL(config.url.trim().replace(/^jdbc:/, ""));
        return url.hostname || engine.label;
      } catch {
        return engine.label;
      }
    }
    // A driver addressed by something else — a Snowflake account, an Athena region — is named by
    // the first thing it asks for, with the driver's name for context.
    if (jdbc && !jdbc.host) {
      const first = jdbc.extra.map((field) => fieldValue(config, driverDef!, field.name)).find(Boolean);
      return first ? `${engine.label} · ${first}` : engine.label;
    }
    if (tns) return config.database.trim() || engine.label;
    const host = config.host.trim() || "localhost";
    const where = config.database.trim() ? `${host}/${config.database.trim()}` : host;
    const login = (accountIsUser ? config.entra_account : config.user).trim();
    // A Microsoft account brings an «@» of its own.
    const who = config.auth_method === "password" ? login : login.split("@")[0];
    return who ? `${who}@${where}` : where;
  }, [mode, urlMode, config, engine.label, local, jdbc, driverDef, accountIsUser, tns]);

  /** What a connect will actually address, once defaults are filled in. */
  const target = useMemo(() => {
    // Named first, because a tunnel changes what "reachable" means: the host below is resolved on
    // the far side of it, and a name that only exists inside that network is then correct rather
    // than a typo.
    const via = config.ssh_enabled
      ? ` ${t("db.viaTunnel", { host: config.ssh_host.trim() || "ssh" })}`
      : "";
    if (engine.file && !jdbc) return config.database.trim();
    if (urlMode && config.url.trim()) return `${redactUrl(config.url.trim())}${via}`;
    // A JDBC driver's URL, rendered the way the backend renders it — the one line that shows a
    // template's optional parts falling away, or a field still empty.
    if (jdbc && driverDef) {
      const url = jdbcUrlPreview({ ...config, url: "" }, driverDef);
      return url ? `${redactUrl(url)}${local ? "" : via}` : "";
    }
    if (tns) return `jdbc:oracle:thin:@${config.database.trim()}`;
    const port = config.port || engine.defaultPort;
    const where = `${config.host || "localhost"}:${port}`;
    const path = config.database ? `/${config.database}` : "";
    // IRIS is addressed by a JDBC URL, and showing it in full is what makes a connection still
    // pointed at the old REST port (52773) obvious before it is saved rather than after it fails.
    if (config.kind === "iris") return `jdbc:IRIS://${where}${path}${via}`;
    return `${where}${path}${via}`;
  }, [urlMode, config, engine.defaultPort, engine.file, jdbc, driverDef, local, tns, t]);

  /** «Copiar datos»: host, port, user and database as lines for a chat, from what the form shows. */
  const copyDetails = async () => {
    const text = connectionText({
      kind: config.kind,
      mode: urlMode ? "url" : "fields",
      url: config.url,
      host: config.host,
      port: config.port || null,
      defaultPort: defaultPort || null,
      user: asksUser ? config.user : "",
      database: config.database,
      file: local,
      extras: jdbc && driverDef ? jdbc.extra.map((field) => ({ label: field.label, value: fieldValue(config, driverDef, field.name) })) : [],
    });
    if (!text) return;
    try {
      await writeClipboardText(text);
      useToastStore.getState().pushToast(t("db.copyDetails.done"), "success");
    } catch (e) {
      pushErrorToast(String(e));
    }
  };

  /** What `save` would write, which is what "has this changed?" has to be asked about. */
  const pending = useMemo(
    () => ({ ...config, url: urlMode ? config.url : "" }),
    [config, urlMode],
  );

  const dirty = useMemo(() => {
    if (passwordTouched) return true;
    // A draft counts as dirty once it stops being the blank form its engine came with — so
    // clicking away from one you opened by accident doesn't ask about nothing.
    if (!row || !savedSpec) {
      return name.trim() !== "" || !sameConfig(pending, blankConfig(draftDriver));
    }
    return name.trim() !== row.name || !sameConfig(pending, savedSpec);
  }, [passwordTouched, row, savedSpec, name, pending, draftDriver]);

  /** Points the right-hand pane at another entry, discarding whatever the old one held. */
  const load = (id: string | null, driverForDraft: string | null) => {
    // From the store rather than this render's `connections`: a connection just imported is loaded
    // from a callback that was created before it existed.
    const next = editorState(
      useDbStore.getState().connections.find((c) => c.id === id) ?? null,
      driverForDraft,
    );
    lentBy.current = null;
    setSelected(id);
    setDraftDriver(driverForDraft);
    setName(next.name);
    setConfig(next.config);
    setMode(next.mode);
    setPassword("");
    setPasswordTouched(false);
    setOutcome(null);
    setSplitNote(null);
    setHasStored(false);
    if (id) {
      void dbHasPassword(id)
        .then(setHasStored)
        .catch(() => setHasStored(false));
    }
  };

  /** `load`, but it asks first when the pane holds work that isn't saved anywhere. */
  const select = async (id: string | null, driverForDraft: string | null) => {
    if (id === selected && driverForDraft === draftDriver) return;
    if (dirty && !(await confirmAction(t("db.discardConnectionChanges"), true, t("db.discard")))) return;
    load(id, driverForDraft);
  };

  /** `change` is a fix being tried: it is in the form too, but not in this render's `config` yet. */
  const test = async (change: Partial<DbConnectionConfig> = {}): Promise<void> => {
    setTesting(true);
    setOutcome(null);
    try {
      const info = await store.testConnection({
        ...config,
        ...change,
        id: selected ?? "",
        // The typed password wins; an untouched box means "use what's in the keychain", which the
        // backend resolves from the id.
        password: passwordTouched && asksPassword ? password : "",
        // The inactive half must not leak into the attempt: testing has to try exactly what the
        // dialog is showing.
        url: urlMode ? config.url : "",
      });
      setOutcome({ ok: true, info });
    } catch (e) {
      // The driver's files aren't here yet: DataGrip's "Incomplete configuration". Asked over this
      // dialog, and the test runs again by itself once they are downloaded.
      const missing = driverFilesError(e);
      if (missing) {
        setTesting(false);
        // The banner above and the dialog on top already say it, in the interface's own language.
        setOutcome(null);
        if (missing.kind === "missing") {
          // Awaited, so the `finally` below runs after the rerun rather than clearing its spinner.
          if (await useDriverStore.getState().ask(missing)) await test(change);
        } else {
          void useDriverStore.getState().ask(missing);
        }
        return;
      }
      // Those about Microsoft are read into a sentence and a button below, from their own words.
      setOutcome({ ok: false, error: microsoftFailure(String(e)) ? String(e) : dbErrorText(e) });
      // The first connection through a tunnel to a new bastion: ask about its key here, and test
      // again once it is trusted.
      if (config.ssh_enabled && config.ssh_host.trim() && isUnknownHostKeyError(e)) {
        useHostKeyStore
          .getState()
          .open(
            { host: config.ssh_host.trim(), port: config.ssh_port, user: config.ssh_user.trim() },
            () => void test(change),
          );
      }
    } finally {
      setTesting(false);
    }
  };

  /**
   * An address pasted whole: taken apart into the boxes, with its password in the password box. One
   * the boxes can't hold — several hosts, a parameter of its own — goes to the URL half, entire.
   */
  const takeAddress = (text: string) => {
    const parts = parseAddress(text, config.kind);
    if (!parts) {
      setMode("url");
      patch({ url: text.trim() });
      setSplitNote("db.addressAsUrl");
      return;
    }
    if (parts.kind !== config.kind) setDriver(parts.driverId);
    setMode("fields");
    patch({ ...parts.patch, url: "" });
    if (parts.password !== null) {
      setPassword(parts.password);
      setPasswordTouched(true);
    }
    setSplitNote(parts.password !== null ? "db.addressSplitPassword" : "db.addressSplit");
  };

  /** Campos ⇄ URL. Each half starts from what the other says, where one can be written as the other. */
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setSplitNote(null);
    if (next === "fields" && config.url.trim() && !jdbc && parseAddress(config.url, config.kind)) {
      takeAddress(config.url);
      return;
    }
    if (next === "url" && !config.url.trim() && !jdbc) {
      const url = addressOf(config, engine.defaultPort);
      if (url) patch({ url });
    }
    setMode(next);
    setOutcome(null);
  };

  /** What a failed test sends you to: the tab it is on, and the box itself. */
  const goTo = (field: Extract<ConnectFix, { kind: "goto" }>["field"]) => {
    if (field === "file") {
      void open({ multiple: false, directory: false }).then((picked) => {
        if (typeof picked === "string") patch({ database: picked });
      });
      return;
    }
    setTab(field === "ssh" || field === "ssl" ? "ssh" : "general");
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLElement>(`[data-cf-connection-form] [data-cf-field="${field}"]`);
      box?.focus();
      if (box instanceof HTMLInputElement) box.select();
    });
  };

  const applyFix = (fix: ConnectFix) => {
    if (fix.kind === "goto") return goTo(fix.field);
    if (fix.kind === "auth") {
      setAuth(fix.method);
      return goTo("microsoft");
    }
    const change = fix.kind === "port" ? { port: fix.port } : { ssl: fix.ssl };
    patch(change);
    void test(change);
  };

  const failure = useMemo(
    () =>
      outcome && !outcome.ok
        ? readConnectionFailure(outcome.error, {
            config,
            defaultPort,
            urlMode,
            file: local,
            hasPassword: !asksPassword || (passwordTouched ? password !== "" : hasStored),
            hasSsl: !jdbc && !local,
          })
        : null,
    [outcome],
  );

  /** Close, Cancel and Escape: none of them drops what was written without a word. */
  const close = async () => {
    if (!dirty && !driversDirty) return onClose();
    const answer = await chooseAction({
      message: t("db.unsavedConnection"),
      cancelLabel: t("db.leaveKeep"),
      choices: [
        { id: "save", label: t("common.save"), variant: "primary" },
        { id: "discard", label: t("db.discard"), variant: "danger" },
      ],
    });
    if (answer === "discard") onClose();
    if (answer === "save") await saveAndClose();
  };

  /** Writes the pane to the store. Returns the connection's id, or null when nothing was written. */
  const save = async (): Promise<string | null> => {
    setSaving(true);
    try {
      const finalName = name.trim() || derivedName;
      let saved = row;
      if (!saved) {
        saved = await store.createConnection(config.kind, finalName, newGroup);
        if (!saved) return null;
      }
      const ok = await store.saveConnection(
        { ...saved, name: finalName },
        { ...pending, id: saved.id, password: "" },
        // `null` means "leave the keychain alone" — which is what an untouched box means.
        passwordTouched && asksPassword ? password : null,
      );
      return ok ? saved.id : null;
    } finally {
      setSaving(false);
    }
  };

  /**
   * Writes the driver drafts. `false` when one was refused — a custom driver with no class — which
   * keeps the dialog open on it rather than closing over a change that didn't land.
   */
  const saveDrivers = async (): Promise<boolean> => {
    const drivers = useDriverStore.getState();
    for (const draft of Object.values(driverDrafts)) {
      if (!(await drivers.saveSettings(draft))) {
        pushErrorToast(useDriverStore.getState().errors[draft.id] ?? t("db.drivers.saveFailed"));
        setView("drivers");
        setDriverSelected(draft.id);
        return false;
      }
    }
    setDriverDrafts({});
    return true;
  };

  /** Save and stay, so a session of edits doesn't cost a reopen per connection. */
  const apply = async () => {
    if (driversDirty && !(await saveDrivers())) return;
    if (nothingSelected || !dirty) return;
    const id = await save();
    if (!id) return;
    setSelected(id);
    setDraftDriver(null);
    setName(name.trim() || derivedName);
    // What was saved can differ from what was typed: a password in the URL was lifted into the
    // keychain on the way (see `saveConnection`). Showing the stored version is what keeps the form
    // from reading as unsaved the moment it was saved.
    const stored = useDbStore.getState().connections.find((c) => c.id === id);
    const storedSpec = stored ? parseSpec(stored) : null;
    if (storedSpec) setConfig(storedSpec);
    // The typed password is in the keychain now, so the box goes back to showing that.
    setPassword("");
    setPasswordTouched(false);
    void dbHasPassword(id)
      .then(setHasStored)
      .catch(() => setHasStored(false));
  };

  const saveAndClose = async () => {
    if (driversDirty && !(await saveDrivers())) return;
    // Nothing selected — a dialog opened on the Drivers list — has no connection to write.
    if (nothingSelected || (await save())) onClose();
  };

  /** "Create Data Source" from a driver: a new connection with it, on the Data Sources half. */
  const createFromDriver = async (id: string) => {
    // A driver still being edited — one just added, above all — has to exist before a connection
    // can name it, so its changes are applied first, as DataGrip's own button does.
    if (driverDrafts[id] && !(await saveDrivers())) return;
    setView("sources");
    await select(null, id);
  };

  /**
   * Clones the selected connection and lands on the copy.
   *
   * The copy carries the settings and not the password — the keychain entry belongs to the
   * connection that earned it, and a duplicate that silently inherited a credential would be a way
   * to hand production's password to a connection named "staging".
   */
  const clone = async () => {
    if (!row) return;
    if (dirty && !(await confirmAction(t("db.discardConnectionChanges"), true, t("db.discard")))) return;
    const copy = await store.duplicateConnection(row.id);
    if (copy) load(copy.id, null);
  };

  /** "Import shared connection…" from the `+`. It lands on the new connection, which is a way out
   *  of this one, so it asks first like any other. */
  const startImport = async () => {
    if (dirty && !(await confirmAction(t("db.discardConnectionChanges"), true, t("db.discard")))) return;
    setImporting(true);
  };

  /** `−`: drops the draft, or deletes the saved connection after asking. */
  const remove = async () => {
    if (!row) {
      if (draftDriver === null) return;
      if (dirty && !(await confirmAction(t("db.discardConnectionChanges"), true, t("db.discard")))) return;
      load(connections[0]?.id ?? null, null);
      return;
    }
    if (!(await confirmAction(t("db.deleteConfirm", { name: row.name }), true, t("db.delete")))) return;
    await store.deleteConnection(row.id);
    load(connections.find((c) => c.id !== row.id)?.id ?? null, null);
  };

  const sslOptions = useMemo(
    () => [
      { value: "disable", label: t("db.ssl.disable") },
      { value: "require", label: t("db.ssl.require") },
      { value: "verify_full", label: t("db.ssl.verify") },
    ],
    [t],
  );

  const nothingSelected = !row && draftDriver === null;

  /** Every way in this engine has: its driver's own, then Microsoft's. A pasted URL is a password's. */
  const signInOptions = useMemo(() => {
    const own = mode === "url" ? [] : (driverDef?.logins ?? []);
    return [
      ...(own.length ? own.map(({ id }) => ({ value: id, label: t(LOGIN_LABEL[id] ?? "db.authPassword") })) : [{ value: "password", label: t("db.authPassword") }]),
      ...(microsoft
        ? [
            { value: "entra_password", label: t("db.authEntraPassword") },
            { value: "entra_browser", label: t("db.authEntraBrowser") },
            { value: "entra_service_principal", label: t("db.authEntraApp") },
            // Needs a program of its own installed: only for who already had it so.
            ...(config.auth_method === "entra_cli" || savedMethod === "entra_cli" ? [{ value: "entra_cli", label: t("db.authEntraCli") }] : []),
          ]
        : []),
    ];
  }, [mode, driverDef, microsoft, config.auth_method, savedMethod, t]);

  const listed = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return connections;
    return connections.filter((entry) =>
      [entry.name, entry.group_name, parseSpec(entry)?.host ?? ""].some((text) => text.toLowerCase().includes(needle)),
    );
  }, [connections, search]);

  /** How many connections each driver serves, for the Drivers list. */
  const usage = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entry of connections) {
      const id = rowDriverId(entry);
      counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }, [connections]);

  /**
   * What decides how much harm a statement here can do — which server this is, whether it may write,
   * and what AI may do with it — together, on the first tab. They were on the second one, where
   * nobody who had just filled in a production host was going to look.
   */
  const guards = (
    <div className="space-y-4 border-t border-[var(--cf-border)] pt-4">
      {/* Not `Row`: that is a <label>, and a click on its caption would press the first button of
          the group. */}
      <div>
        <span className="mb-[5px] block text-note font-semibold text-[var(--cf-text-faint)]">
          {t("db.environment")}
        </span>
        <Segmented
          size="sm"
          layoutId="cf-db-environment"
          value={config.environment || "none"}
          onChange={(value) => patch({ environment: (value === "none" ? "" : value) as DbEnvironment })}
          options={[
            { value: "none", label: t("db.envNone") },
            ...(["local", "dev", "test", "prod"] as const).map((env) => ({
              value: env,
              label: (
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: ENVIRONMENT_COLOR[env] }} />
                  {t(`app.env.${env}`)}
                </span>
              ),
            })),
          ]}
        />
        <span className="mt-1 block text-note leading-snug text-[var(--cf-text-muted)]">
          {t("db.environmentHint")}
        </span>
      </div>
      <Toggle
        checked={config.read_only}
        onChange={(read_only) => patch({ read_only })}
        label={t("db.readOnly")}
        hint={t("db.readOnlyHint")}
      />
    </div>
  );

  return (
    <Modal
      icon={Database}
      title={t("db.dataSources")}
      subtitle={view === "drivers" ? t("db.view.drivers") : nothingSelected ? undefined : engine.label}
      tourAnchor="db-data-sources"
      width="max-w-5xl"
      height="h-[80vh]"
      busy={saving || hostKeyOpen || sharing || importing}
      // A dozen fields and a password, none of it drafted anywhere: a click on the backdrop must not
      // be what throws it away. Close, Cancel and Escape stay.
      dismissOnBackdrop={false}
      onClose={() => void close()}
      // Data Sources ⇄ Drivers: two halves of the same dialog, so the header's segmented control, the
      // way the runner switches between its setup and its results. It used to be the first row of the
      // list column, and there it took the column's whole width whatever its shape — first as equal
      // halves in which "Orígenes de datos" wrapped onto two lines ("muy anchos y muy cuadrados"),
      // then as tabs whose two labels still filled the row ("ocupa todo el espacio"). One dialog is
      // open at a time, so the fixed `layoutId` never meets a second copy of itself.
      toolbar={
        <Segmented
          size="sm"
          layoutId="cf-db-sources-view"
          value={view}
          onChange={setView}
          options={[
            { value: "sources", label: t("db.view.dataSources") },
            { value: "drivers", label: t("db.view.drivers") },
          ]}
        />
      }
      footer={
        <div className="flex w-full items-center gap-2">
          {view === "sources" && (
            <GhostButton onClick={() => void test()} disabled={testing || nothingSelected}>
              {testing ? <Loader2 size={12} className="animate-spin" /> : <Plug size={12} />}
              {t("db.testConnection")}
            </GhostButton>
          )}
          <div className="ml-auto flex items-center gap-2">
            <GhostButton onClick={() => void close()}>{t("common.cancel")}</GhostButton>
            <GhostButton
              onClick={() => void apply()}
              disabled={saving || (!driversDirty && (nothingSelected || !dirty))}
            >
              {t("db.apply")}
            </GhostButton>
            <button
              onClick={() => void saveAndClose()}
              disabled={saving || (nothingSelected && !driversDirty && view === "sources")}
              className={buttonClass({ variant: "primary" })}
            >
              {t("common.save")}
            </button>
          </div>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1">
        {view === "drivers" ? (
          <DriversView
            selected={driverSelected}
            onSelect={setDriverSelected}
            drafts={driverDrafts}
            onDraft={(next) =>
              setDriverDrafts((current) => {
                if ("discard" in next) {
                  const { [next.id]: _dropped, ...rest } = current;
                  return rest;
                }
                return { ...current, [next.id]: next };
              })
            }
            onCreateDataSource={(id) => void createFromDriver(id)}
            usage={usage}
          />
        ) : (
          <>
            {/* The set of connections, which is what makes this a dialog about the workspace's
                databases rather than about one of them. */}
            <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--cf-border)]">
              <div className="flex shrink-0 items-center gap-0.5 border-b border-[var(--cf-border)] px-2 py-1.5">
                <span className="mr-auto truncate text-note font-semibold text-[var(--cf-text-muted)]">
                  {t("db.connectionsHeading")}
                </span>
                <IconButton
                  onClick={(e) => setDriverMenu({ ...menuAnchor(e), change: false })}
                  title={t("db.newConnection")}
                >
                  <Plus size={13} />
                </IconButton>
                {/* Create, then pass on, then remove — the one that destroys last and set apart, so
                    it isn't the button next to «+» a slipped click lands on (user, 2026-11-19). */}
                <IconButton onClick={() => void clone()} title={t("db.duplicate")}>
                  <Copy size={12} />
                </IconButton>
                {/* A draft has nothing saved to send yet. */}
                <IconButton onClick={() => setSharing(true)} title={t("db.share.title")} disabled={!row}>
                  <Share2 size={12} />
                </IconButton>
                <span aria-hidden className="mx-0.5 h-3.5 w-px bg-[var(--cf-border)]" />
                <IconButton onClick={() => void remove()} title={t("db.removeConnection")}>
                  <Minus size={13} />
                </IconButton>
                {/* No ordering controls here. This list is flat and the estate is not — since
                    connections were filed into groups, a pair of arrows acting on a flat list could
                    only ever move a row within its own folder while appearing to skip the neighbours
                    filed elsewhere. Ordering is the tree's gesture now: dragging a row is the one act
                    that both reorders it and moves it between folders, which is a thing two arrows
                    cannot express. The tree also keeps its context menu and `Alt`+arrows for a single
                    nudge within a folder. */}
              </div>

              {connections.length > 5 && (
                <div className="shrink-0 px-2 pt-2">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Escape" || !search) return;
                      // The box's own Escape: clearing it, not closing the dialog around it.
                      e.preventDefault();
                      e.nativeEvent.stopImmediatePropagation();
                      setSearch("");
                    }}
                    placeholder={t("db.searchConnections")}
                    aria-label={t("db.searchConnections")}
                    spellCheck={false}
                    className={fieldClass({ size: "sm", className: "w-full" })}
                  />
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-auto p-1">
                {listed.length === 0 && search.trim() && (
                  <p className="px-2 py-3 text-center text-note text-[var(--cf-text-faint)]">{t("db.noMatches")}</p>
                )}
                {listed.map((entry) => (
                  <ConnectionRow
                    key={entry.id}
                    glyph={
                      <DriverGlyph
                        driver={effectiveDriver(rowDriverId(entry), driverSettings)}
                        kind={entry.kind}
                      />
                    }
                    name={entry.name}
                    // The folder rides the host line, and only when there is one. This list is flat
                    // while the tree is not, so the folder is the only thing on the row that says where
                    // the connection will actually appear once the dialog closes.
                    detail={[parseSpec(entry)?.host ?? "", entry.group_name.trim()]
                      .filter((part) => part !== UNGROUPED)
                      .join(" · ")}
                    active={entry.id === selected}
                    onClick={() => void select(entry.id, null)}
                  />
                ))}
                {draftDriver !== null && (
                  <ConnectionRow
                    glyph={<DriverGlyph driver={driverFor(draftDriver)} />}
                    name={name.trim() || derivedName}
                    detail={t("db.draftConnection")}
                    active={selected === null}
                    onClick={() => void select(null, draftDriver)}
                  />
                )}
              </div>
            </aside>

            {nothingSelected ? (
              <div className="min-h-0 flex-1">
                <EmptyState
                  icon={Database}
                  title={t("db.noConnections")}
                  subtitle={t("db.noConnectionsHint")}
                />
              </div>
            ) : (
              // `min-w-0` for the same reason the panel needs it: the pane holds the pasted URL and the
              // target line, and without it their width becomes the pane's floor.
              <div data-cf-connection-form className="flex min-h-0 min-w-0 flex-1 flex-col">
                {/* Name and driver sit above the tabs: both are true of the connection whichever tab is
                    open, and burying the driver in one of them would hide what the other one means. */}
                <div className="shrink-0 border-b border-[var(--cf-border)] px-4 py-3">
                  <div className="grid grid-cols-[1fr_220px] gap-3">
                    <Row label={t("db.name")}>
                      <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={derivedName}
                        className={INPUT}
                      />
                    </Row>
                    <Row label={t("db.driver")}>
                      <DriverPicker
                        driver={driverDef}
                        kind={config.kind}
                        onOpen={(e) => setDriverMenu({ ...menuAnchor(e), change: true })}
                      />
                    </Row>
                  </div>
                </div>

                <div className="flex shrink-0 gap-0.5 border-b border-[var(--cf-border)] px-2 pt-1.5">
                  {(
                    [
                      { id: "general", label: t("db.tab.general") },
                      { id: "options", label: t("db.tab.options") },
                      { id: "ssh", label: t("db.tab.ssh") },
                      { id: "schemas", label: t("db.tab.schemas") },
                      { id: "advanced", label: t("db.advanced") },
                    ] as { id: Tab; label: string }[]
                  )
                    // A file on this machine has nothing to tunnel to.
                    .filter((entry) => !(local && entry.id === "ssh"))
                    .map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setTab(entry.id)}
                      aria-selected={tab === entry.id}
                      className={`-mb-px border-b-2 px-2.5 py-1.5 text-note font-medium transition-colors ${
                        tab === entry.id
                          ? "border-[var(--cf-accent)] text-[var(--cf-text)]"
                          : "border-transparent text-[var(--cf-text-muted)] hover:text-[var(--cf-text)]"
                      }`}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
                  {/* Said before Test is pressed, the way DataGrip does at the foot of its form: a
                      JDBC driver whose files aren't here can't connect, and the download is one click. */}
                  {tab === "general" && driverDef && readiness?.jvm && (!readiness.files || !readiness.runtime) && (
                    <DriverMissingBanner
                      def={driverDef}
                      manual={readiness.manual}
                      onSettings={() => {
                        setView("drivers");
                        setDriverSelected(driverDef.id);
                      }}
                    />
                  )}
                  {tab === "general" && !local && splitNote && (
                    <p role="status" className="flex items-center gap-1.5 text-note text-[var(--cf-text-muted)]">
                      <CheckCircle2 size={13} className="shrink-0 text-[var(--cf-success)]" />
                      {t(splitNote)}
                    </p>
                  )}
                  {tab === "general" && engine.file && !jdbc ? (
                    // A file is its own address: no URL, no host, no credentials — the one question is
                    // which file.
                    <FileRow
                      label={databaseWord(engine, t)}
                      hint={t("db.sqliteFileHint")}
                      value={config.database}
                      onChange={(database) => {
                        patch({ database });
                        setOutcome(null);
                      }}
                      filters={[{ name: "SQLite", extensions: ["db", "sqlite", "sqlite3", "db3"] }]}
                    />
                  ) : tab === "general" ? (
                    <>
                      {/* Fields or URL — alternatives, so only one is on screen. */}
                      <div>
                        {/* The keyring sits on the row that starts the credentials, because that is the
                            question it answers. It fills whichever half is on screen: the two are
                            alternatives where the URL silently wins, so writing both would leave the
                            visible fields not being the ones used. */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {/* A driver with no URL template has nothing for the fields to build. */}
                          {jdbc && !jdbc.template ? (
                            <span className="text-meta text-[var(--cf-text-muted)]">{t("db.drivers.urlOnly")}</span>
                          ) : (
                            <ModeSwitch
                              mode={mode}
                              onChange={switchMode}
                            />
                          )}
                          <span className="flex flex-wrap items-center gap-1">
                            {/* The plain-text sibling of «Compartir»: where the database is, to paste
                                in a chat. Never the password — see `lib/db/connectionText`. */}
                            <GhostButton onClick={() => void copyDetails()} title={t("db.copyDetails.title")}>
                              <ClipboardCopy size={12} />
                              {t("db.copyDetails")}
                            </GhostButton>
                          </span>
                        </div>

                        {urlMode ? (
                          <div className="mt-2 space-y-2.5">
                            <div>
                              <input
                                value={config.url}
                                onChange={(e) => patch({ url: e.target.value })}
                                placeholder={engine.urlPlaceholder}
                                spellCheck={false}
                                autoComplete="off"
                                className={`${INPUT} font-mono`}
                              />
                              <p className="mt-1 text-note text-[var(--cf-text-muted)]">
                                {t("db.urlOverrides")}
                              </p>
                            </div>
                          </div>
                        ) : jdbc && driverDef ? (
                          <JdbcFields def={driverDef} form={jdbc} config={config} patch={patch} port={defaultPort} />
                        ) : (
                          <>
                          {config.kind === "oracle" && <OracleAddress config={config} patch={patch} />}
                          {!tns && (
                          <div className="mt-2 space-y-2.5">
                            <div className="grid grid-cols-[1fr_104px] gap-2">
                              <Row label={t("db.host")}>
                                <input
                                  data-cf-field="host"
                                  value={config.host}
                                  onChange={(e) => patch({ host: e.target.value })}
                                  onPaste={(e) => {
                                    // A whole address, dropped in the first box that looks right.
                                    const text = e.clipboardData.getData("text");
                                    if (!isAddress(text)) return;
                                    e.preventDefault();
                                    takeAddress(text);
                                  }}
                                  spellCheck={false}
                                  autoComplete="off"
                                  className={INPUT}
                                />
                              </Row>
                              <Row label={t("db.port")}>
                                <NumberInput
                                  field="port"
                                  value={config.port}
                                  onChange={(port) => patch({ port })}
                                  placeholder={String(engine.defaultPort)}
                                />
                              </Row>
                            </div>

                            <Row label={config.kind === "oracle" ? t(option(config, "sid") === "true" ? "db.oracle.sid" : "db.oracle.service") : databaseWord(engine, t)}>
                              <input
                                data-cf-field="database"
                                value={config.database}
                                onChange={(e) => patch({ database: e.target.value })}
                                spellCheck={false}
                                autoComplete="off"
                                className={INPUT}
                              />
                            </Row>
                          </div>
                          )}
                          </>
                        )}
                      </div>

                      {/* Who signs in, the same block for every engine: how, and right under it the user and
                          the password, or whatever that way asks for instead. */}
                      {signInOptions.length > 1 && (
                        <Row label={t("db.authMethod")} hint={login && LOGIN_HINT[login.id] ? t(LOGIN_HINT[login.id]) : authHint(config, t)}>
                          <Select
                            value={atMicrosoft ? config.auth_method : (login?.id ?? "password")}
                            onChange={(id) => {
                              const own = driverDef?.logins?.find((known) => known.id === id);
                              if (own && mode !== "url") setLogin(own);
                              else setAuth(id as DbAuthMethod);
                            }}
                            options={signInOptions}
                            size="field"
                          />
                        </Row>
                      )}
                      {config.kind === "oracle" && !urlMode && <OracleRole config={config} patch={patch} />}

                      {config.auth_method === "entra_browser" && <MicrosoftAccount key={selected ?? "new"} config={config} patch={patch} />}

                      {(asksUser || asksPassword) && (
                        <div>
                          <div className={asksUser && asksPassword ? "grid grid-cols-2 gap-2" : ""}>
                            {asksUser && (
                              <Row
                                label={
                                  config.auth_method === "entra_service_principal"
                                    ? t("db.clientId")
                                    : config.auth_method === "entra_password"
                                      ? t("db.entra.account")
                                      : login && LOGIN_USER[login.id]
                                        ? t(LOGIN_USER[login.id])
                                        : ((jdbc && driverDef?.labels?.user) || t("db.user"))
                                }
                              >
                                <input
                                  data-cf-field="user"
                                  value={config.user}
                                  onChange={(e) => patch({ user: e.target.value })}
                                  placeholder={config.auth_method === "entra_password" ? t("db.entra.accountExample") : asPerson ? t("db.userFromMicrosoft") : ""}
                                  spellCheck={false}
                                  autoComplete="off"
                                  className={INPUT}
                                />
                              </Row>
                            )}
                            {asksPassword && (
                              <Row
                                label={
                                  config.auth_method === "entra_service_principal"
                                    ? t("db.clientSecret")
                                    : login && LOGIN_PASSWORD[login.id]
                                      ? t(LOGIN_PASSWORD[login.id])
                                      : (driverDef?.labels?.password ?? t("db.password"))
                                }
                              >
                                {/* No reveal button. It could never show the saved password — that one lives in
                                    the OS keychain and is never read back into this dialog; the field holds
                                    either nothing or what you are typing right now. So the eye offered to
                                    uncover a row of dots that stood for a value the app deliberately does not
                                    have, and on a connection you had just opened it did nothing at all. */}
                                <div className="relative flex items-center">
                                  <input
                                    type="password"
                                    data-cf-field="password"
                                    value={password}
                                    onChange={(e) => {
                                      setPassword(e.target.value);
                                      setPasswordTouched(true);
                                      setOutcome(null);
                                    }}
                                    placeholder={hasStored && !passwordTouched ? "••••••••" : ""}
                                    autoComplete="new-password"
                                    className={`${INPUT} ${hasStored ? "pr-8" : ""}`}
                                  />
                                  {hasStored && (
                                    <div className="absolute right-1.5 flex items-center">
                                      <IconButton
                                        onClick={() => {
                                          setPassword("");
                                          setPasswordTouched(true);
                                        }}
                                        title={t("db.clearPassword")}
                                      >
                                        <Trash2 size={12} />
                                      </IconButton>
                                    </div>
                                  )}
                                </div>
                              </Row>
                            )}
                          </div>
                          {asksPassword && (
                            <p className="mt-1 text-note leading-snug text-[var(--cf-text-muted)]">
                              {hasStored && !passwordTouched ? t("db.passwordStored") : t("db.passwordHint")}
                            </p>
                          )}
                        </div>
                      )}
                      {jdbc && !urlMode && <SignInFields fields={jdbc.signIn} files={driverDef?.fileFields} config={config} patch={patch} />}
                      {login?.id === "x509" && (
                        <FileRow
                          label={t("db.sslCert")}
                          hint={t("db.sslCertMongoHint")}
                          value={config.ssl_cert_file}
                          onChange={(ssl_cert_file) => patch({ ssl_cert_file })}
                        />
                      )}
                      {config.kind === "mongodb" && login?.id === "password" && (
                        <Row label={t("db.authSource")} hint={t("db.authSourceHint")}>
                          <input
                            value={option(config, "authSource")}
                            onChange={(e) => patch({ options: withOption(config.options, "authSource", e.target.value) })}
                            placeholder="admin"
                            spellCheck={false}
                            autoComplete="off"
                            className={INPUT}
                          />
                        </Row>
                      )}
                      {/* A URL that already carries a password has answered the question: saving moves it
                          into the keychain slot that box writes. */}
                      {passwordInUrl && (
                        <p className="text-note leading-relaxed text-[var(--cf-text-muted)]">
                          {t("db.passwordFromUrl")}
                        </p>
                      )}

                      {config.auth_method === "entra_password" && <MicrosoftDirectory key={selected ?? "new"} config={config} patch={patch} />}

                      {(config.auth_method === "entra_cli" || config.auth_method === "entra_service_principal") && (
                        <Row
                          label={t("db.tenantId")}
                          hint={
                            config.auth_method === "entra_cli"
                              ? t("db.tenantIdOptionalHint")
                              : t("db.tenantIdHint")
                          }
                        >
                          <input
                            value={config.tenant_id}
                            onChange={(e) => patch({ tenant_id: e.target.value })}
                            placeholder="00000000-0000-0000-0000-000000000000"
                            spellCheck={false}
                            autoComplete="off"
                            className={`${INPUT} font-mono`}
                          />
                        </Row>
                      )}
                    </>
                  ) : tab === "options" ? (
                    <>
                      <Toggle
                        checked={config.show_all_databases}
                        onChange={(show_all_databases) => patch({ show_all_databases })}
                        label={t("db.showAllDatabases")}
                        hint={t("db.showAllDatabasesHint")}
                      />

                      <div className="grid grid-cols-3 gap-2">
                        <Row label={t("db.timeout")}>
                          <NumberInput
                            // Kept in milliseconds, asked in seconds like the two beside it.
                            value={config.connect_timeout_ms > 0 ? Math.max(1, Math.round(config.connect_timeout_ms / 1000)) : 0}
                            onChange={(seconds) => patch({ connect_timeout_ms: seconds * 1000 })}
                            placeholder="15"
                          />
                        </Row>
                        <Row label={t("db.keepAlive")}>
                          <NumberInput
                            value={config.keep_alive_secs}
                            onChange={(keep_alive_secs) => patch({ keep_alive_secs })}
                            placeholder={t("db.off")}
                          />
                        </Row>
                        <Row label={t("db.autoDisconnect")}>
                          <NumberInput
                            value={config.auto_disconnect_secs}
                            onChange={(auto_disconnect_secs) => patch({ auto_disconnect_secs })}
                            placeholder={t("db.off")}
                          />
                        </Row>
                      </div>
                      <p className="text-note leading-snug text-[var(--cf-text-muted)]">
                        {t("db.sessionTimersHint")}
                      </p>

                      <Row label={t("db.startupScript")} hint={t("db.startupScriptHint")}>
                        <textarea
                          value={config.startup_script}
                          onChange={(e) => patch({ startup_script: e.target.value })}
                          rows={4}
                          spellCheck={false}
                          placeholder={startupScriptExample(config.kind)}
                          className={`${INPUT} resize-y font-mono`}
                        />
                      </Row>
                    </>
                  ) : tab === "ssh" ? (
                    <>
                      <Toggle
                        checked={config.ssh_enabled}
                        onChange={(ssh_enabled) => patch({ ssh_enabled })}
                        label={t("db.sshTunnel")}
                        hint={t("db.sshTunnelHint")}
                      />
                      {/* Said here rather than only at connect time: a URL names the host to reach
                          directly, which is the one thing a tunnel exists to avoid. */}
                      {config.ssh_enabled && urlMode && (
                        <p className="rounded-md border border-[var(--cf-warning)]/40 bg-[var(--cf-warning)]/[0.07] p-2.5 text-note leading-snug text-[var(--cf-text)]">
                          {t("db.sshNeedsFields")}
                        </p>
                      )}
                      {config.ssh_enabled && (
                        <div className="space-y-2.5 border-l-2 border-[var(--cf-border)] pl-3">
                          <div className="grid grid-cols-[1fr_104px] gap-2">
                            <Row label={t("db.sshHost")}>
                              <input
                                data-cf-field="ssh"
                                value={config.ssh_host}
                                onChange={(e) => patch({ ssh_host: e.target.value })}
                                placeholder="bastion.example.com"
                                spellCheck={false}
                                autoComplete="off"
                                className={INPUT}
                              />
                            </Row>
                            <Row label={t("db.port")}>
                              <NumberInput
                                value={config.ssh_port}
                                onChange={(ssh_port) => patch({ ssh_port })}
                                placeholder="22"
                              />
                            </Row>
                          </div>
                          <Row label={t("db.user")} hint={t("db.sshUserHint")}>
                            <input
                              value={config.ssh_user}
                              onChange={(e) => patch({ ssh_user: e.target.value })}
                              spellCheck={false}
                              autoComplete="off"
                              className={INPUT}
                            />
                          </Row>
                          <FileRow
                            label={t("db.sshKey")}
                            hint={t("db.sshKeyHint")}
                            value={config.ssh_key_file}
                            onChange={(ssh_key_file) => patch({ ssh_key_file })}
                          />
                        </div>
                      )}

                      {/* A JDBC driver reads TLS from its own URL parameters and properties — each driver
                          names them differently — so a mode here would be a switch wired to nothing. */}
                      {jdbc ? (
                        <p className="border-t border-[var(--cf-border)] pt-3 text-note leading-snug text-[var(--cf-text-muted)]">
                          {t("db.drivers.tlsInProperties")}
                        </p>
                      ) : (
                      <div className="border-t border-[var(--cf-border)] pt-3">
                        <Row label={t("db.ssl.label")}>
                          <Select
                            value={config.ssl}
                            options={sslOptions}
                            onChange={(ssl) => patch({ ssl: ssl as DbSslMode })}
                            size="field"
                          />
                        </Row>
                      </div>
                      )}
                      {config.ssl !== "disable" && !jdbc && (
                        <div className="space-y-2.5 border-l-2 border-[var(--cf-border)] pl-3">
                          <FileRow
                            label={t("db.sslCa")}
                            hint={t("db.sslCaHint")}
                            value={config.ssl_ca_file}
                            onChange={(ssl_ca_file) => patch({ ssl_ca_file })}
                          />
                          {/* A certificate that signs in is asked for beside the way of signing in. */}
                          {login?.id !== "x509" && (
                            <FileRow
                              label={t("db.sslCert")}
                              hint={
                                config.kind === "mongodb" ? t("db.sslCertMongoHint") : t("db.sslCertHint")
                              }
                              value={config.ssl_cert_file}
                              onChange={(ssl_cert_file) => patch({ ssl_cert_file })}
                            />
                          )}
                          {config.kind !== "mongodb" && (
                            <FileRow
                              label={t("db.sslKey")}
                              value={config.ssl_key_file}
                              onChange={(ssl_key_file) => patch({ ssl_key_file })}
                            />
                          )}
                          {config.kind === "iris" && (
                            <p className="text-note leading-snug text-[var(--cf-warning)]">
                              {t("db.sslIrisNote")}
                            </p>
                          )}
                          {config.kind === "sqlserver" && (
                            <p className="text-note leading-snug text-[var(--cf-text-muted)]">
                              {t("db.sslMssqlNote")}
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  ) : tab === "schemas" ? (
                    <SchemasTab
                      connectionId={selected}
                      visible={config.visible_schemas}
                      filtered={config.schemas_filtered}
                      onChange={patch}
                    />
                  ) : (
                    <DriverOptions
                      options={config.options}
                      onChange={(options) => patch({ options })}
                      kind={config.kind}
                      driver={driverDef}
                    />
                  )}
                  {tab === "general" && guards}
                </div>

                {/* Pinned under the tabs rather than inside one: what a connect will address, and how
                    the last one went, are true of the connection and not of the tab you happen to be
                    reading. The one line that catches a port left on the default, or a URL that quietly
                    overrode the fields. */}
                <div className="shrink-0 space-y-2 border-t border-[var(--cf-border)] px-4 py-2.5">
                  <p className="flex items-center gap-1.5 text-note text-[var(--cf-text-muted)]">
                    <Server size={11} className="shrink-0" />
                    <span className="shrink-0">{t("db.target")}</span>
                    <span className="min-w-0 truncate font-mono text-[var(--cf-text)]">{target}</span>
                  </p>

                  {outcome?.ok && (
                    <div className="max-h-32 overflow-auto rounded-lg border border-[var(--cf-success)]/40 bg-[var(--cf-success)]/[0.07] p-2.5 text-note">
                      <p className="flex items-start gap-1.5">
                        <CheckCircle2 size={13} className="mt-[2px] shrink-0 text-[var(--cf-success)]" />
                        <span className="min-w-0 break-words leading-snug text-[var(--cf-text)]">
                          {[outcome.info.version, outcome.info.database, outcome.info.user].filter(Boolean).join(" · ")}
                        </span>
                      </p>
                      {outcome.info.notes.map((note) => (
                        <p key={note} className="mt-1.5 pl-5 text-note leading-snug text-[var(--cf-text-muted)]">
                          {note}
                        </p>
                      ))}
                    </div>
                  )}
                  {outcome && !outcome.ok && failure && (
                    <ConnectionFailure failure={failure} message={outcome.error} busy={testing} onFix={applyFix} />
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {driverMenu && (
        <DriverMenu
          x={driverMenu.x}
          y={driverMenu.y}
          current={driverMenu.change ? driverId : undefined}
          onPick={(id) => (driverMenu.change ? setDriver(id) : void select(null, id))}
          onManage={() => setView("drivers")}
          onImport={driverMenu.change ? undefined : () => void startImport()}
          onClose={() => setDriverMenu(null)}
        />
      )}

      {sharing && row && (
        <ShareConnectionDialog row={row} unsaved={dirty} raised onClose={() => setSharing(false)} />
      )}
      {importing && (
        <ImportConnectionDialog
          group={newGroup}
          raised
          onImported={(id) => load(id, null)}
          onClose={() => setImporting(false)}
        />
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** A checkbox with its own label and explanation, which is the shape every switch here wants. */
function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <Checkbox checked={checked} onChange={onChange} className="mt-[2px]" />
      <span>
        <span className="block text-note text-[var(--cf-text)]">{label}</span>
        <span className="block text-note leading-snug text-[var(--cf-text-muted)]">{hint}</span>
      </span>
    </label>
  );
}

/** A starting point for the startup script, in the dialect the connection speaks. */
function startupScriptExample(kind: DbKind): string {
  switch (kind) {
    case "sqlserver":
      return "SET LOCK_TIMEOUT 5000;";
    case "iris":
      return "SET OPTION SUPPORT_DELIMITED_IDENTIFIERS = 1";
    case "mongodb":
      return "";
    // Names the connection in `CLIENT LIST` and in the slowlog, which is the one thing worth doing
    // on connect here — Redis has no session settings to establish.
    case "redis":
      return "CLIENT SETNAME dbflow";
    case "mysql":
    case "mariadb":
      return "SET SESSION time_zone = '+00:00';";
    case "sqlite":
      return "PRAGMA foreign_keys = ON;";
    case "oracle":
      return "ALTER SESSION SET CURRENT_SCHEMA = APP";
    // Sixty dialects behind one kind: no example would be right for most of them.
    case "jdbc":
      return "";
    default:
      return "SET search_path TO app, public;";
  }
}

/**
 * Which schemas the tree lists, and a name filter over what's inside them.
 *
 * A list of checkboxes with a select-all over it, because the number that matters is not two or
 * three — a warehouse has a hundred schemas and the only workable way through them is "take them
 * all, then untick the dozen I don't care about", or the reverse. So the header ticks and unticks
 * everything at once, the search box narrows what "everything" means while it is typed, and the
 * count says where you are without counting ticks.
 *
 * **Where the names come from.** The explorer's cache first, so the tab is instant and works on a
 * connection that is closed, behind a VPN or simply wrong — a tab that had to connect before it
 * could show anything would be useless in exactly the case you opened it to fix. `Load` asks the
 * server for the rest, and it has to be its own call (`dbSchemaCatalog`) rather than a tree
 * expansion: expanding applies the filter being edited, so a schema unticked once would never come
 * back. A name still missing can be typed — which is also how you pre-filter a connection you have
 * never opened.
 *
 * **Nothing ticked means everything shows.** That is the rule the backend applies, and the one that
 * makes the feature safe to discover: unticking your way to an empty tree takes a deliberate act,
 * and unticking everything undoes it rather than hiding the server.
 *
 * The selection is a set of names, matched case-insensitively against every database — the same
 * comparison the backend makes. It is not per-database, which is why a name known from more than
 * one shows them all rather than pretending you picked one of them.
 */
function SchemasTab({
  connectionId,
  visible,
  filtered: isFiltered,
  onChange,
}: {
  connectionId: string | null;
  visible: string[];
  /** Whether the list is being used as a filter at all. See `schemas_filtered`. */
  filtered: boolean;
  /** Schemas that carry a filter of their own, set from the tree or edited here. */
  onChange: (partial: Partial<DbConnectionConfig>) => void;
}) {
  const t = useT();
  const children = useDbStore((s) => s.children);
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  /** What `Load` last read from the server. Kept here, not in the store: it is this tab's material. */
  const [catalog, setCatalog] = useState<DbSchemaGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // The tab is opened per connection, and a stale catalog would be a list of another server's
  // schemas — worse than an empty one.
  useEffect(() => {
    setCatalog([]);
    setLoadError(null);
    setQuery("");
  }, [connectionId]);

  /** Every schema name in play, and which databases each was seen in. */
  const known = useMemo(() => {
    const seen = new Map<string, Set<string>>();
    const note = (name: string, database: string | null) => {
      const where = seen.get(name) ?? new Set<string>();
      if (database) where.add(database);
      seen.set(name, where);
    };
    // Chosen names first: one that no longer exists on the server must still be visible, or it
    // would filter the tree from a row nobody can find to untick.
    for (const name of visible) note(name, null);
    if (connectionId) {
      for (const [key, nodes] of Object.entries(children)) {
        if (!key.startsWith(`${connectionId}|`)) continue;
        for (const node of nodes) {
          if (node.kind === "schema") note(node.name, node.database);
        }
      }
    }
    for (const group of catalog) {
      for (const name of group.schemas) note(name, group.database);
    }
    return [...seen.entries()]
      .map(([name, where]) => ({ name, databases: [...where].sort((a, b) => a.localeCompare(b)) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [children, connectionId, visible, catalog]);

  /** Only worth naming the database on each row when there is more than one to tell apart. */
  const manyDatabases = useMemo(
    () => new Set(known.flatMap((entry) => entry.databases)).size > 1,
    [known],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? known.filter((entry) => entry.name.toLowerCase().includes(needle)) : known;
  }, [known, query]);

  const chosen = useMemo(() => new Set(visible.map((name) => name.toLowerCase())), [visible]);
  const isChosen = (name: string) => chosen.has(name.toLowerCase());

  /**
   * Every change here turns the list into a filter.
   *
   * Which is what makes unticking the last box mean "show none" instead of quietly reverting to
   * "show all" — the two used to be the same value. Turning the filter back off is its own action,
   * the "show every schema" link above, so it can never happen by accident.
   */
  const choose = (names: string[]) => onChange({ visible_schemas: names, schemas_filtered: true });

  const toggle = (name: string) => {
    choose(
      isChosen(name)
        ? visible.filter((entry) => entry.toLowerCase() !== name.toLowerCase())
        : [...visible, name],
    );
  };

  /** The select-all, over whatever the search has left on screen. */
  const setAll = (on: boolean) => {
    const names = filtered.map((entry) => entry.name);
    if (on) {
      choose([...visible, ...names.filter((name) => !isChosen(name))]);
      return;
    }
    const dropped = new Set(names.map((name) => name.toLowerCase()));
    choose(visible.filter((name) => !dropped.has(name.toLowerCase())));
  };

  const shownChosen = filtered.filter((entry) => isChosen(entry.name)).length;
  const allShownChosen = filtered.length > 0 && shownChosen === filtered.length;

  const load = async () => {
    if (!connectionId) return;
    setLoading(true);
    setLoadError(null);
    try {
      setCatalog(await dbSchemaCatalog(connectionId));
    } catch (e) {
      setLoadError(dbErrorText(e));
      offerDriverDownload(e, () => void load());
    } finally {
      setLoading(false);
      // This button is the single densest opener of sessions in the app: the catalog walks every
      // database on the server and each one it reaches is a session the registry keeps. Telling the
      // explorer means the dot lights up and its menu offers Disconnect — which is the only way to
      // hand those sessions back before the app quits.
      void useDbStore.getState().syncConnected();
    }
  };

  const add = () => {
    const name = typed.trim();
    if (!name || isChosen(name)) return;
    choose([...visible, name]);
    setTyped("");
  };

  return (
    <div className="space-y-3">
      <div>
        <span className="mb-1 flex items-center gap-2 text-note font-semibold text-[var(--cf-text-muted)]">
          {t("db.visibleSchemas")}
          {/* The way back out of the filter, offered whenever one is on — including when it is
              filtering to nothing, which is the state you most need a way out of. */}
          {isFiltered && (
            <button
              type="button"
              onClick={() => onChange({ visible_schemas: [], schemas_filtered: false })}
              className="font-normal normal-case tracking-normal text-[var(--cf-accent)] hover:underline"
            >
              {t("db.showAllSchemas")}
            </button>
          )}
        </span>
        <p
          className={`mb-2 text-note leading-snug ${
            isFiltered && visible.length === 0
              ? "text-[var(--cf-warning)]"
              : "text-[var(--cf-text-muted)]"
          }`}
        >
          {!isFiltered
            ? t("db.allSchemasShown")
            : visible.length === 0
              ? t("db.noSchemasShown")
              : t("db.someSchemasShown")}
        </p>

        <div className="overflow-hidden rounded-md border border-[var(--cf-border)]">
          {/* The header is the select-all, sitting over the rows it governs the way the first row
              of a table of checkboxes does. */}
          <div className="flex items-center gap-2 border-b border-[var(--cf-border)] bg-[var(--cf-hover)] px-2 py-1.5">
            <label className="flex min-w-0 cursor-pointer items-center gap-2">
              <Checkbox
                checked={allShownChosen}
                indeterminate={!allShownChosen && shownChosen > 0}
                onChange={setAll}
                disabled={filtered.length === 0}
              />
              <span className="truncate text-note text-[var(--cf-text)]">
                {query.trim() ? t("db.allMatchingSchemas") : t("db.allSchemas")}
              </span>
            </label>
            <span className="ml-auto shrink-0 tabular-nums text-meta text-[var(--cf-text-muted)]">
              {t("db.schemasChosen", { chosen: visible.length, total: known.length })}
            </span>
            <div className="relative w-[132px] shrink-0">
              <Search
                size={11}
                className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[var(--cf-text-muted)]"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("db.filterSchemas")}
                spellCheck={false}
                aria-label={t("db.filterSchemas")}
                className={fieldClass({ className: "w-full pl-6 pr-1.5" })}
              />
            </div>
            {/* Reading the full list costs a connection, so it is a button and not something the
                tab does on open. Unsaved connections have nothing to connect with — the settings
                are read from the row, not from this form. */}
            <IconButton
              onClick={() => void load()}
              disabled={!connectionId || loading}
              title={connectionId ? t("db.loadSchemas") : t("db.loadSchemasUnsaved")}
            >
              {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            </IconButton>
          </div>

          {filtered.length === 0 ? (
            <p className="p-2.5 text-note leading-snug text-[var(--cf-text-muted)]">
              {known.length > 0
                ? t("db.noSchemasMatch", { query: query.trim() })
                : connectionId
                  ? t("db.noSchemasKnown")
                  : t("db.loadSchemasUnsaved")}
            </p>
          ) : (
            <div className="max-h-52 space-y-0.5 overflow-auto p-1.5">
              {filtered.map((entry) => (
                <label
                  key={entry.name}
                  className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-[var(--cf-hover)]"
                >
                  <Checkbox checked={isChosen(entry.name)} onChange={() => toggle(entry.name)} />
                  <span className="min-w-0 truncate text-note text-[var(--cf-text)]">
                    {entry.name}
                  </span>
                  {manyDatabases && entry.databases.length > 0 && (
                    <span className="ml-auto min-w-0 shrink truncate text-meta text-[var(--cf-text-muted)]">
                      {entry.databases.join(", ")}
                    </span>
                  )}
                </label>
              ))}
            </div>
          )}

          {loadError && (
            <p className="flex items-start gap-1.5 border-t border-[var(--cf-border)] p-2 text-note leading-snug text-[var(--cf-danger)]">
              <XCircle size={11} className="mt-[2px] shrink-0" />
              <span className="min-w-0 break-words">{loadError}</span>
            </p>
          )}
        </div>

        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder={t("db.addSchemaPlaceholder")}
            spellCheck={false}
            className={INPUT}
          />
          <GhostButton onClick={add} disabled={!typed.trim()}>
            <Plus size={12} />
            {t("db.addSchema")}
          </GhostButton>
        </div>
      </div>

      {/* No pattern fields here. The tree's filter dialog is where a filter is written now — you
          right-click the level you want narrowed and edit that one, which is a scope this tab
          cannot express and a second, worse editor for the same three settings. Existing patterns
          keep applying and are listed, and removable, from that dialog. */}
    </div>
  );
}

/** One entry in the dialog's list of connections. */
function ConnectionRow({
  glyph,
  name,
  detail,
  active,
  onClick,
}: {
  glyph: React.ReactNode;
  name: string;
  detail: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${
        active
          ? "bg-[color-mix(in_oklab,var(--cf-accent)_16%,transparent)]"
          : "hover:bg-[var(--cf-hover)]"
      }`}
    >
      <span className="shrink-0">{glyph}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-note text-[var(--cf-text)]">{name}</span>
        {detail && (
          <span className="block truncate text-meta text-[var(--cf-text-muted)]">{detail}</span>
        )}
      </span>
    </button>
  );
}

/**
 * The driver field: the current driver, glyph and full name, opening the searchable driver menu.
 *
 * It was the app's `Select` over ten engines. Sixty-six drivers is a list that is searched rather
 * than scrolled, so the field opens `DriverMenu` — the same one the `+` opens — and keeps the look
 * of a select: a trigger showing what is chosen, with the chevron that says it can change.
 */
function DriverPicker({
  driver,
  kind,
  onOpen,
}: {
  driver: DriverDef | null;
  kind: DbKind;
  onOpen: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("db.driver")}
      aria-haspopup="dialog"
      className="flex h-[30px] w-full min-w-0 items-center gap-2 rounded-md border border-[var(--cf-field-border)] bg-[var(--cf-field)] px-2.5 text-left text-body text-[var(--cf-text)] outline-none hover:border-[var(--cf-border-strong)]"
    >
      <DriverGlyph driver={driver} kind={kind} />
      <span className="min-w-0 flex-1 truncate">{driver?.name ?? kind}</span>
      <ChevronDown size={13} className="shrink-0 text-[var(--cf-text-muted)]" />
    </button>
  );
}

/**
 * What a JDBC driver's URL template asks for, as boxes: host and port, the database or the file,
 * the fields of its own (an account, a region, a catalog) under the names the catalogue gives
 * them, and the template itself when the driver has more than one way of being reached.
 */
function JdbcFields({
  def,
  form,
  config,
  patch,
  port,
}: {
  def: DriverDef;
  form: DriverForm;
  config: DbConnectionConfig;
  /** The one it dials when none is typed. */
  port: number;
  patch: (partial: Partial<DbConnectionConfig>) => void;
}) {
  const t = useT();
  const urls = def.urls ?? [];

  return (
    <div className="mt-2 space-y-2.5">
      {urls.length > 1 && (
        <Row label={t("db.urlTemplate")}>
          <Select
            value={form.template?.name ?? ""}
            onChange={(url_template) => patch({ url_template })}
            options={urls.map((url) => ({ value: url.name, label: url.name === "default" ? t("db.urlTemplateUsual") : url.name }))}
            size="field"
          />
        </Row>
      )}

      {form.host && (
        <div className={form.port ? "grid grid-cols-[1fr_104px] gap-2" : ""}>
          <Row label={t("db.host")}>
            <input
              value={config.host}
              onChange={(e) => patch({ host: e.target.value })}
              placeholder={form.host.fallback ?? ""}
              spellCheck={false}
              autoComplete="off"
              className={INPUT}
            />
          </Row>
          {form.port && (
            <Row label={t("db.port")}>
              <NumberInput
                value={config.port}
                onChange={(port) => patch({ port })}
                placeholder={String(port || form.port.fallback || "")}
              />
            </Row>
          )}
        </div>
      )}

      {form.file && (
        <FileRow
          label={def.labels?.file ?? t("db.file")}
          value={config.database}
          // H2 names a database by its path *without* `.mv.db` — the file a picker hands back.
          onChange={(database) => patch({ database: def.id === "h2" ? database.replace(/\.mv\.db$/i, "") : database })}
        />
      )}

      {(form.database || form.extra.length > 0) && (
        <SignInFields fields={form.extra} files={def.fileFields} config={config} patch={patch}>
          {form.database && (
            <Row label={def.labels?.database ?? t("db.database")}>
              <input
                value={config.database}
                onChange={(e) => patch({ database: e.target.value })}
                placeholder={form.database.fallback ?? ""}
                spellCheck={false}
                autoComplete="off"
                className={INPUT}
              />
            </Row>
          )}
        </SignInFields>
      )}
    </div>
  );
}

/**
 * "The driver files aren't downloaded", at the head of the General tab of a connection whose driver
 * lacks them — with the download one click away, or, for a driver whose files can only be added by
 * hand, the way to its settings.
 */
function DriverMissingBanner({
  def,
  manual,
  onSettings,
}: {
  def: DriverDef;
  manual: boolean;
  onSettings: () => void;
}) {
  const t = useT();
  const downloading = useDriverStore((s) => s.downloading.includes(def.id));
  const error = useDriverStore((s) => s.errors[def.id]);
  return (
    <div className="rounded-md border border-[var(--cf-warning)]/40 bg-[var(--cf-warning)]/[0.07] p-2.5 text-note leading-snug">
      <div className="flex items-center gap-2">
        <TriangleAlert size={13} className="shrink-0 text-[var(--cf-warning)]" />
        <span className="min-w-0 flex-1 text-[var(--cf-text)]">
          {manual ? t("db.drivers.manualBanner", { name: def.name }) : t("db.drivers.missingBanner", { name: def.name })}
        </span>
        {manual ? (
          <GhostButton onClick={onSettings}>{t("db.drivers.openSettings")}</GhostButton>
        ) : (
          <GhostButton onClick={() => void useDriverStore.getState().download(def.id)} disabled={downloading}>
            {downloading ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
            {t("db.drivers.downloadNow")}
          </GhostButton>
        )}
      </div>
      {error && <p className="mt-1.5 break-words pl-5 text-[var(--cf-danger)]">{error}</p>}
    </div>
  );
}

/** Fields ⇄ URL. A two-item segmented control, because they are the same setting expressed twice. */
function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const t = useT();
  const entries: { id: Mode; label: string; icon: typeof Link2 }[] = [
    { id: "fields", label: t("db.mode.fields"), icon: SlidersHorizontal },
    { id: "url", label: t("db.mode.url"), icon: Link2 },
  ];
  return (
    // A segmented control is a recessed track with a raised thumb, and it only reads that way if
    // the thumb is lighter than what surrounds it. This one painted the thumb `--cf-surface` — the
    // dialog's *own* background — over a track lightened with `white/6%`. On the light theme that
    // happens to work, because there the panel is the lightest surface there is. On the dark theme
    // it inverts: the selected half comes out the same colour as the dialog behind it, sunk into a
    // lighter track, so the option you had *not* picked was the one that looked picked.
    //
    // Both halves are now relative to the panel instead of to one theme: the track goes darker than
    // it (`black/…` in both), the thumb goes to `--cf-surface-raised`, which is a step above the
    // panel in either theme. The hairline is what carries the edge on dark, where a drop shadow
    // over a dark track is invisible.
    <div className="inline-flex gap-0.5 rounded-lg bg-[var(--cf-hover)] p-[3px] dark:bg-black/25">
      {entries.map((entry) => {
        const Icon = entry.icon;
        return (
          <button
            key={entry.id}
            type="button"
            onClick={() => onChange(entry.id)}
            aria-pressed={mode === entry.id}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-note font-medium transition-colors ${
              mode === entry.id
                ? "bg-[var(--cf-surface-raised)] text-[var(--cf-text)] shadow-sm ring-1 ring-inset ring-[var(--cf-border)]"
                : "text-[var(--cf-text-muted)] hover:text-[var(--cf-text)]"
            }`}
          >
            <Icon size={11} className="opacity-70" />
            {entry.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The engines whose driver signs in with a Microsoft Entra ID token — what workload identity is on
 * this computer: Azure SQL, Azure Database for PostgreSQL and for MySQL, Azure's Redis and Azure
 * DocumentDB (Cosmos DB for MongoDB vCore). The backend refuses nothing for the others; the choice
 * just is not offered where no driver would use it.
 */
const ENTRA_KINDS: DbKind[] = ["sqlserver", "postgres", "mysql", "redis", "mongodb"];
const takesMicrosoft = (kind: DbKind, driverId: string) => ENTRA_KINDS.includes(kind) || driverId === "sqlserver-jdbc";

/** What choosing each sign-in commits the user to, which isn't obvious from its name. */
function authHint({ auth_method: method, kind }: DbConnectionConfig, t: (key: TranslationKey) => string): string | undefined {
  if (method === "password") return undefined;
  if (method === "entra_password") return t("db.authEntraPasswordHint");
  if (kind === "redis") return t("db.authEntraRedisHint");
  if (kind === "mongodb") return t("db.authEntraMongoHint");
  if (method === "entra_browser") return t("db.authEntraBrowserHint");
  if (method === "entra_cli") return t("db.authEntraCliHint");
  return t(kind === "postgres" ? "db.authEntraPgAppHint" : kind === "mysql" ? "db.authEntraMysqlAppHint" : "db.authEntraAppHint");
}

/**
 * A number box without the stepper.
 *
 * `type="number"`'s spin buttons are two arrows nobody clicks that eat 20px of a 104px field and make
 * it look like a different control from the boxes beside it. `inputMode="numeric"` gets the phone
 * keypad and the numeric hints without them. Non-digits are dropped on the way in, and `0` is stored
 * for an empty box — which is what "use the engine's default" means throughout.
 */
function NumberInput({
  value,
  onChange,
  placeholder,
  field,
}: {
  value: number;
  onChange: (value: number) => void;
  placeholder?: string;
  /** What a failed test calls this box when it sends the user to it. */
  field?: string;
}) {
  return (
    <input
      type="text"
      inputMode="numeric"
      data-cf-field={field}
      value={value === 0 ? "" : String(value)}
      onChange={(e) => onChange(Number(e.target.value.replace(/[^\d]/g, "")) || 0)}
      placeholder={placeholder}
      className={`${INPUT} tabular-nums`}
    />
  );
}

/** A borderless button sized to sit inside an input's padding. */
function IconButton({
  onClick,
  title,
  disabled,
  children,
}: {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      disabled={disabled}
      className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-md text-[var(--cf-text-muted)] hover:bg-[var(--cf-press)] hover:text-[var(--cf-text)] disabled:pointer-events-none disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/**
 * The engine-specific extras, as free key/value pairs.
 *
 * Free-form rather than a field per option: every engine has a long tail of connection parameters,
 * and a form offering only the ones we thought of would make the rest unreachable. The suggested
 * names are clickable, so the ones that actually come up cost one click instead of being typed from
 * memory.
 */
function DriverOptions({
  options,
  onChange,
  kind,
  driver,
}: {
  options: [string, string][];
  onChange: (options: [string, string][]) => void;
  kind: DbKind;
  /** For a JDBC driver, whose properties these are — the catalogue's own names are suggested. */
  driver: DriverDef | null;
}) {
  const t = useT();
  const suggestions: Record<DbKind, string[]> = {
    // `entra_role`: the role an Entra ID application logs in as — see `entra_role` in postgres.rs.
    postgres: ["application_name", "entra_role"],
    supabase: ["application_name"],
    sqlserver: ["instance_name", "application_name"],
    // Properties of the InterSystems JDBC driver, spelled the way it names them (they are matched
    // case-insensitively, but suggesting the driver's own spelling keeps its docs searchable).
    // `SSL configuration name` is the one that matters in practice: it is how a server-side client
    // TLS configuration is selected.
    iris: ["SSL configuration name", "TransactionIsolationLevel", "NetworkTimeout"],
    mongodb: ["application_name"],
    // `protocol=3` opts into RESP3, which renders much better in the console (maps stay maps) but
    // needs Redis 6+ and is refused by some proxies. `namespace_separator` is what the tree splits
    // keys on — `:` by convention, but a keyspace built on `/` or `.` would otherwise come back as
    // one flat list.
    redis: ["protocol", "namespace_separator", "client_name"],
    // The MySQL driver takes nothing through here; its settings are the fields and the startup
    // script. SQLite has no driver options at all.
    mysql: [],
    mariadb: [],
    sqlite: [],
    // Oracle JDBC properties, passed to the thin driver as they are.
    oracle: ["oracle.net.CONNECT_TIMEOUT", "oracle.jdbc.ReadTimeout"],
    // Passed to the driver as JDBC properties, over the ones its catalogue entry sets — which are
    // the names worth suggesting, since they are the ones known to matter for it.
    jdbc: Object.keys(driver?.properties ?? {}),
  };
  const unused = suggestions[kind].filter(
    (suggestion) => !options.some(([key]) => key === suggestion),
  );

  return (
    <div>
      <span className="mb-1 block text-note font-semibold text-[var(--cf-text-muted)]">
        {t("db.driverOptions")}
      </span>
      <div className="space-y-1.5">
        {options.map(([key, value], index) => (
          <div key={index} className="flex items-center gap-1.5">
            <input
              value={key}
              onChange={(e) =>
                onChange(options.map((entry, i) => (i === index ? [e.target.value, entry[1]] : entry)))
              }
              placeholder={t("db.optionKey")}
              spellCheck={false}
              className={`${INPUT} font-mono`}
            />
            <input
              value={value}
              onChange={(e) =>
                onChange(options.map((entry, i) => (i === index ? [entry[0], e.target.value] : entry)))
              }
              placeholder={t("db.optionValue")}
              spellCheck={false}
              className={`${INPUT} font-mono`}
            />
            <IconButton
              onClick={() => onChange(options.filter((_, i) => i !== index))}
              title={t("db.delete")}
            >
              <Trash2 size={12} />
            </IconButton>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-1.5">
          <GhostButton onClick={() => onChange([...options, ["", ""]])}>
            <Plus size={12} />
            {t("db.addOption")}
          </GhostButton>
          {unused.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onChange([...options, [suggestion, ""]])}
              className="rounded-md border border-dashed border-[var(--cf-border)] px-1.5 py-0.5 font-mono text-meta text-[var(--cf-text-muted)] hover:border-[var(--cf-accent)] hover:text-[var(--cf-accent)]"
            >
              + {suggestion}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
