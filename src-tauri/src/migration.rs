//! Bringing connections in from elsewhere, and taking them out: a **copy** of CodeFlow's SQLite file,
//! or this app's own portable backup.
//!
//! What crosses is configuration. Passwords never do: the credential store of another app is not
//! read, and a password found *inside* a connection URL is moved to this app's credential store
//! rather than kept in the row. Nothing that could run on this machine crosses either — driver
//! files, JVM options and statements to run on connect are left behind and named in the report.
//!
//! The source is opened read-only and immutable, so not even SQLite's own side files appear beside
//! it, and everything is written in one transaction: an import either happens or doesn't.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::datasource::{catalog, DbConnectionConfig, DbKind};
use crate::db::{migrations::table_exists, queries, scope_shares};

const BACKUP_FORMAT: &str = "dbflow-backup";
const BACKUP_VERSION: u32 = 1;
/// A backup is text a person can read; one bigger than this is something else.
const MAX_BACKUP_BYTES: u64 = 64 * 1024 * 1024;

/// What an import reads, whichever file it came from.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Source {
    workspaces: Vec<SourceWorkspace>,
    groups: Vec<SourceGroup>,
    connections: Vec<SourceConnection>,
    consoles: Vec<SourceConsole>,
    messaging: Vec<SourceMessaging>,
    /// `(row id, workspace id)`: the workspaces a shared connection or group reaches.
    shares: Vec<(String, String)>,
    history: Vec<SourceHistory>,
    /// This app's own preferences and snippets, in its own backups only.
    settings: BTreeMap<String, String>,
}

/// The preferences a backup carries: how the app looks and is used, and the snippets. Not the
/// assistant's (turning it on is a decision for each computer), nor what was open.
const PORTABLE_SETTINGS: [&str; 9] = [
    "app_language",
    "theme_preference",
    "code_theme_dark",
    "code_theme_light",
    "zoom",
    "keybindings",
    "db_run_mode",
    "db_results_layout",
    "db_snippets",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SourceWorkspace {
    id: String,
    name: String,
    #[serde(default)]
    color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SourceGroup {
    id: String,
    workspace_id: String,
    name: String,
    #[serde(default)]
    scope: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SourceConnection {
    id: String,
    workspace_id: String,
    name: String,
    #[serde(default)]
    group_name: String,
    kind: String,
    spec: Value,
    #[serde(default)]
    color: String,
    #[serde(default)]
    scope: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SourceConsole {
    connection_id: String,
    name: String,
    body: String,
    #[serde(default)]
    database_name: String,
    #[serde(default)]
    schema_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SourceMessaging {
    id: String,
    workspace_id: String,
    name: String,
    kind: String,
    spec: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SourceHistory {
    workspace_id: String,
    connection_id: String,
    connection_name: String,
    statement: String,
    database_name: String,
    duration_ms: i64,
    row_count: i64,
    error: String,
    ran_at: String,
}

#[derive(Serialize, Deserialize)]
struct Backup {
    format: String,
    version: u32,
    created_at: String,
    #[serde(flatten)]
    content: Source,
}

// ---------------------------------------------------------------------------
// Reading the source
// ---------------------------------------------------------------------------

/// Whether `path` is inside the live profile of CodeFlow. Reading it while that app writes is
/// exactly what asking for a copy avoids.
fn is_live_profile(path: &Path) -> bool {
    let real = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    [dirs::data_local_dir(), dirs::data_dir(), dirs::config_dir()]
        .into_iter()
        .flatten()
        .flat_map(|dir| [dir.join("CodeFlow"), dir.join("com.codeflow.app")])
        .map(|dir| dir.canonicalize().unwrap_or(dir))
        .any(|dir| real.starts_with(dir))
}

fn read(path: &str) -> Result<(Source, Vec<String>), String> {
    use std::io::Read;
    let file = Path::new(path);
    if is_live_profile(file) {
        return Err("That is CodeFlow's own file, in use. Close CodeFlow, copy `codeflow.db` somewhere else and choose the copy.".into());
    }
    let mut magic = [0u8; 16];
    let read = std::fs::File::open(file).and_then(|mut f| f.read(&mut magic)).map_err(|e| format!("{path}: {e}"))?;
    if read == 16 && &magic == b"SQLite format 3\0" {
        return read_sqlite(file);
    }
    let size = std::fs::metadata(file).map_err(|e| format!("{path}: {e}"))?.len();
    if size > MAX_BACKUP_BYTES {
        return Err("That file is neither a SQLite copy nor an DBFlow backup.".into());
    }
    let text = std::fs::read_to_string(file).map_err(|e| format!("{path}: {e}"))?;
    let head: Value = serde_json::from_str(&text)
        .map_err(|_| "That file is neither a SQLite copy nor an DBFlow backup.".to_string())?;
    if head.get("format").and_then(Value::as_str) != Some(BACKUP_FORMAT) {
        return Err("That file isn't an DBFlow backup.".into());
    }
    match head.get("version").and_then(Value::as_u64) {
        Some(version) if version <= u64::from(BACKUP_VERSION) => {}
        _ => return Err("That backup was made by a newer version of DBFlow. Update the app to read it.".into()),
    }
    let backup: Backup = serde_json::from_value(head).map_err(|e| format!("The backup is damaged: {e}"))?;
    let mut content = backup.content;
    content.settings.retain(|key, _| PORTABLE_SETTINGS.contains(&key.as_str()));
    Ok((content, Vec::new()))
}

fn read_sqlite(path: &Path) -> Result<(Source, Vec<String>), String> {
    let say = |e: rusqlite::Error| format!("The copy could not be read: {e}");
    let mut url = url::Url::from_file_path(std::path::absolute(path).map_err(|e| e.to_string())?)
        .map_err(|_| "That path can't be opened.".to_string())?;
    url.set_query(Some("mode=ro&immutable=1"));
    let conn = Connection::open_with_flags(
        url.as_str(),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(say)?;
    if !table_exists(&conn, "db_connections").map_err(say)? {
        return Err("That SQLite file has no saved connections: it isn't a copy of CodeFlow's `codeflow.db`.".into());
    }
    let mut warnings = Vec::new();
    let wal = path.with_file_name(format!("{}-wal", path.file_name().unwrap_or_default().to_string_lossy()));
    if std::fs::metadata(&wal).is_ok_and(|meta| meta.len() > 0) {
        warnings.push("wal-present".to_string());
    }
    // Older files lack some tables and columns; what is missing reads as empty.
    let rows = |table: &str, columns: &[(&str, &str)]| -> Result<Vec<Vec<String>>, String> {
        if !table_exists(&conn, table).map_err(say)? {
            return Ok(Vec::new());
        }
        let present: HashSet<String> = conn
            .prepare(&format!("SELECT name FROM pragma_table_info('{table}')"))
            .and_then(|mut s| s.query_map([], |r| r.get(0))?.collect())
            .map_err(say)?;
        let list: Vec<String> = columns
            .iter()
            .map(|(name, default)| {
                if present.contains(*name) {
                    format!("CAST(COALESCE({name}, '{default}') AS TEXT)")
                } else {
                    format!("'{default}'")
                }
            })
            .collect();
        let mut statement =
            conn.prepare(&format!("SELECT {} FROM {table} ORDER BY rowid", list.join(", "))).map_err(say)?;
        let found = statement
            .query_map([], |row| (0..columns.len()).map(|i| row.get::<_, String>(i)).collect())
            .and_then(|rows| rows.collect::<rusqlite::Result<Vec<Vec<String>>>>())
            .map_err(say)?;
        Ok(found)
    };
    let json = |text: &str| serde_json::from_str::<Value>(text).unwrap_or_else(|_| Value::Object(Default::default()));
    let mut source = Source::default();
    for r in rows("workspaces", &[("id", ""), ("name", ""), ("color", "")])? {
        source.workspaces.push(SourceWorkspace { id: r[0].clone(), name: r[1].clone(), color: r[2].clone() });
    }
    for r in rows("db_groups", &[("id", ""), ("workspace_id", ""), ("name", ""), ("scope", "workspace")])? {
        source.groups.push(SourceGroup {
            id: r[0].clone(),
            workspace_id: r[1].clone(),
            name: r[2].clone(),
            scope: r[3].clone(),
        });
    }
    for r in rows(
        "db_connections",
        &[
            ("id", ""),
            ("workspace_id", ""),
            ("name", ""),
            ("group_name", ""),
            ("kind", ""),
            ("spec", "{}"),
            ("color", ""),
            ("scope", "workspace"),
        ],
    )? {
        source.connections.push(SourceConnection {
            id: r[0].clone(),
            workspace_id: r[1].clone(),
            name: r[2].clone(),
            group_name: r[3].clone(),
            kind: r[4].clone(),
            spec: json(&r[5]),
            color: r[6].clone(),
            scope: r[7].clone(),
        });
    }
    for r in rows(
        "db_consoles",
        &[("connection_id", ""), ("name", ""), ("body", ""), ("database_name", ""), ("schema_name", "")],
    )? {
        source.consoles.push(SourceConsole {
            connection_id: r[0].clone(),
            name: r[1].clone(),
            body: r[2].clone(),
            database_name: r[3].clone(),
            schema_name: r[4].clone(),
        });
    }
    for r in
        rows("messaging_connections", &[("id", ""), ("workspace_id", ""), ("name", ""), ("kind", ""), ("spec", "{}")])?
    {
        source.messaging.push(SourceMessaging {
            id: r[0].clone(),
            workspace_id: r[1].clone(),
            name: r[2].clone(),
            kind: r[3].clone(),
            spec: json(&r[4]),
        });
    }
    for r in rows("scope_shares", &[("row_id", ""), ("workspace_id", "")])? {
        source.shares.push((r[0].clone(), r[1].clone()));
    }
    for r in rows(
        "db_query_history",
        &[
            ("workspace_id", ""),
            ("connection_id", ""),
            ("connection_name", ""),
            ("statement", ""),
            ("database_name", ""),
            ("duration_ms", "0"),
            ("row_count", "0"),
            ("error", ""),
            ("ran_at", ""),
        ],
    )? {
        source.history.push(SourceHistory {
            workspace_id: r[0].clone(),
            connection_id: r[1].clone(),
            connection_name: r[2].clone(),
            statement: r[3].clone(),
            database_name: r[4].clone(),
            duration_ms: r[5].parse().unwrap_or(0),
            row_count: r[6].parse().unwrap_or(0),
            error: r[7].clone(),
            ran_at: r[8].clone(),
        });
    }
    Ok((source, warnings))
}

// ---------------------------------------------------------------------------
// Making a connection safe to bring in
// ---------------------------------------------------------------------------

/// What was changed or left behind in one connection. The window writes the sentences; nothing here
/// carries a value, only which setting it was.
type Notes = Vec<String>;

/// Names that hold a credential when they are a connection option.
fn names_a_secret(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    [
        "password",
        "passwd",
        "pwd",
        "secret",
        "token",
        "apikey",
        "api_key",
        "accesskey",
        "privatekey",
        "private_key",
        "credential",
    ]
    .iter()
    .any(|word| key.contains(word))
}

/// Driver properties that name a class to load or a file to run rather than a server to reach.
fn names_code(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    key.contains("class")
        || key.contains("factory")
        || key.contains("plugin")
        || key.contains("interceptor")
        || key == "socketfactoryarg"
}

/// Turns a stored spec into one this app will keep: typed, without credentials, code or — unless
/// `keep_paths` — files of the machine it came from. Answers the password a URL was carrying.
fn sanitize(
    kind: DbKind,
    spec: &Value,
    keep_paths: bool,
) -> Result<(DbConnectionConfig, Option<String>, Notes), String> {
    let mut object = spec.as_object().cloned().unwrap_or_default();
    object.insert("id".into(), Value::String(String::new()));
    object.insert("kind".into(), serde_json::to_value(kind).map_err(|e| e.to_string())?);
    object.entry("host").or_insert_with(|| Value::String(String::new()));
    object.entry("ssl").or_insert_with(|| Value::String("prefer".into()));
    let mut config: DbConnectionConfig =
        serde_json::from_value(Value::Object(object)).map_err(|e| format!("its settings can't be read ({e})"))?;
    let mut notes = Notes::new();

    let mut password = (!config.password.is_empty()).then(|| std::mem::take(&mut config.password));
    if let Some((url, lifted)) = lift_url_secret(&config.url) {
        config.url = url;
        password = Some(lifted);
        notes.push("password-moved".into());
    }
    let mut drop_pairs = |pairs: &mut Vec<(String, String)>| {
        pairs.retain(|(key, value)| {
            let why = if value.is_empty() {
                None
            } else if names_code(key) {
                Some("code")
            } else if names_a_secret(key) {
                Some("secret")
            } else {
                None
            };
            if let Some(why) = why {
                notes.push(format!("option-dropped:{why}:{key}"));
            }
            why.is_none()
        });
    };
    drop_pairs(&mut config.options);
    drop_pairs(&mut config.url_values);
    if !config.startup_script.trim().is_empty() {
        config.startup_script.clear();
        notes.push("startup-script-dropped".into());
    }
    if !keep_paths {
        for (name, path) in [
            ("ssl_ca_file", &mut config.ssl_ca_file),
            ("ssl_cert_file", &mut config.ssl_cert_file),
            ("ssl_key_file", &mut config.ssl_key_file),
            ("ssh_key_file", &mut config.ssh_key_file),
        ] {
            if !path.is_empty() {
                path.clear();
                notes.push(format!("path-dropped:{name}"));
            }
        }
    }
    if !config.driver_id.is_empty() && catalog::driver(&config.driver_id).is_none() {
        // A driver the user added over there: its jars and classes don't come along.
        notes.push("custom-driver".into());
    }
    Ok((config, password, notes))
}

/// The password a connection URL carries, and the URL without it: `user:pass@`, `password=`/`pwd=`
/// in a query, among `;` pairs or as a Postgres keyword, and Oracle's `user/pass@`.
///
/// The window lifts them too when a connection is saved by hand (`lib/db/connectionSecrets.ts`);
/// this is for rows that never pass through a form.
fn lift_url_secret(url: &str) -> Option<(String, String)> {
    use std::sync::LazyLock;
    static URI: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"^((?:[A-Za-z][A-Za-z0-9+.\-]*:)+//)([^:/?#]*):([^?#]*)@([^@]*)$").expect("a valid pattern")
    });
    static ORACLE: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?i)^(jdbc:oracle:thin:)?([^/@\s:]+)/([^@/]+)@(.+)$").expect("a valid pattern")
    });
    static PAIR: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(
            r#"(?i)(^|[;&?\s])(?:password|pwd)\s*=\s*("(?:[^"]|"")*"|'(?:[^'\\]|\\.)*'|\{[^}]*\}|[^;&\s]*)"#,
        )
        .expect("a valid pattern")
    });

    let url = url.trim();
    let split = url.find(['?', '#']).unwrap_or(url.len());
    let (head, tail) = url.split_at(split);
    if let Some(found) = URI.captures(head).filter(|c| !c[3].is_empty()) {
        let user = &found[2];
        let password = percent_encoding::percent_decode_str(&found[3]).decode_utf8_lossy().into_owned();
        let at = if user.is_empty() { "" } else { "@" };
        return Some((format!("{}{user}{at}{}{tail}", &found[1], &found[4]), password));
    }
    if let Some(found) = ORACLE.captures(url).filter(|_| !url.contains("://")) {
        // With the driver's prefix the `@` stays: that is the form without credentials.
        let url =
            found.get(1).map_or_else(|| found[4].to_string(), |prefix| format!("{}@{}", prefix.as_str(), &found[4]));
        return Some((url, found[3].to_string()));
    }
    let found = PAIR.captures(url)?;
    let raw = &found[2];
    if raw.is_empty() {
        return None;
    }
    let whole = found.get(0)?;
    let lead = &found[1];
    let value = match raw.chars().next() {
        Some('"') => raw.trim_matches('"').replace("\"\"", "\""),
        Some('\'') => raw.trim_matches('\'').replace("\\'", "'"),
        Some('{') => raw[1..raw.len() - 1].to_string(),
        _ if lead == "?" || lead == "&" => percent_encoding::percent_decode_str(raw).decode_utf8_lossy().into_owned(),
        _ => raw.to_string(),
    };
    let rest = &url[whole.end()..];
    let joined = match lead {
        // The first of several parameters: the next one takes its `?`.
        "?" if rest.starts_with('&') => format!("{}?{}", &url[..whole.start()], &rest[1..]),
        "?" => format!("{}{rest}", &url[..whole.start()]),
        _ if whole.start() == 0 => rest.trim_start_matches([';', ' ']).to_string(),
        _ => format!("{}{rest}", &url[..whole.start()]),
    };
    Some((joined, value))
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct Preview {
    pub workspaces: Vec<PreviewWorkspace>,
    pub connections: Vec<PreviewConnection>,
    pub messaging: Vec<PreviewConnection>,
    pub history: usize,
    /// Preferences and snippets, in a backup of this app.
    pub settings: usize,
    /// `wal-present`: the copy has a write-ahead log beside it whose contents are not read.
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct PreviewWorkspace {
    pub id: String,
    pub name: String,
    /// The workspace of this app with the same name, which the rows would go into.
    pub existing: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PreviewConnection {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub group_name: String,
    pub kind: String,
    pub consoles: usize,
    /// Same name, group and engine as one already here.
    pub conflict: bool,
    pub notes: Notes,
    /// Why it can't be brought in, when it can't.
    pub problem: Option<String>,
}

fn kind_of(text: &str) -> Option<DbKind> {
    serde_json::from_value(Value::String(text.to_string())).ok()
}

fn workspace_named(conn: &Connection, name: &str) -> rusqlite::Result<Option<String>> {
    use rusqlite::OptionalExtension;
    conn.query_row("SELECT id FROM workspaces WHERE name = ?1 ORDER BY sort_order LIMIT 1", params![name], |r| r.get(0))
        .optional()
}

fn exists(conn: &Connection, workspace: &str, name: &str, group: &str, kind: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM db_connections WHERE workspace_id = ?1 AND name = ?2 AND group_name = ?3 AND kind = ?4)",
        params![workspace, name, group, kind],
        |r| r.get(0),
    )
}

fn messaging_exists(conn: &Connection, workspace: &str, name: &str, kind: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM messaging_connections WHERE workspace_id = ?1 AND name = ?2 AND kind = ?3)",
        params![workspace, name, kind],
        |r| r.get(0),
    )
}

pub fn preview(conn: &Connection, path: &str) -> Result<Preview, String> {
    let say = |e: rusqlite::Error| e.to_string();
    let (source, warnings) = read(path)?;
    let mut homes: HashMap<&str, Option<String>> = HashMap::new();
    let mut workspaces = Vec::new();
    for workspace in &source.workspaces {
        let existing = workspace_named(conn, &workspace.name).map_err(say)?;
        homes.insert(&workspace.id, existing.clone());
        workspaces.push(PreviewWorkspace { id: workspace.id.clone(), name: workspace.name.clone(), existing });
    }
    let mut connections = Vec::new();
    for connection in &source.connections {
        let (notes, problem) = match kind_of(&connection.kind) {
            None => (Vec::new(), Some(format!("unknown-engine:{}", connection.kind))),
            Some(kind) => match sanitize(kind, &connection.spec, false) {
                Ok((_, _, notes)) => (notes, None),
                Err(error) => (Vec::new(), Some(error)),
            },
        };
        let conflict = match homes.get(connection.workspace_id.as_str()) {
            Some(Some(home)) => {
                exists(conn, home, &connection.name, &connection.group_name, &connection.kind).map_err(say)?
            }
            _ => false,
        };
        connections.push(PreviewConnection {
            id: connection.id.clone(),
            workspace_id: connection.workspace_id.clone(),
            name: connection.name.clone(),
            group_name: connection.group_name.clone(),
            kind: connection.kind.clone(),
            consoles: source.consoles.iter().filter(|c| c.connection_id == connection.id).count(),
            conflict,
            notes,
            problem,
        });
    }
    let mut messaging = Vec::new();
    for broker in &source.messaging {
        let conflict = match homes.get(broker.workspace_id.as_str()) {
            Some(Some(home)) => messaging_exists(conn, home, &broker.name, &broker.kind).map_err(say)?,
            _ => false,
        };
        messaging.push(PreviewConnection {
            id: broker.id.clone(),
            workspace_id: broker.workspace_id.clone(),
            name: broker.name.clone(),
            group_name: String::new(),
            kind: broker.kind.clone(),
            consoles: 0,
            conflict,
            notes: Vec::new(),
            problem: crate::messaging::Kind::parse(&broker.kind)
                .is_none()
                .then(|| format!("unknown-engine:{}", broker.kind)),
        });
    }
    Ok(Preview {
        workspaces,
        connections,
        messaging,
        history: source.history.len(),
        settings: source.settings.len(),
        warnings,
    })
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OnConflict {
    /// Leave the one already here, and don't bring the other.
    Skip,
    /// Bring it under a name of its own.
    Copy,
}

#[derive(Debug, Deserialize)]
pub struct Request {
    pub path: String,
    /// The ids in the source to bring, as the preview listed them.
    pub connections: Vec<String>,
    pub messaging: Vec<String>,
    /// Everything into this workspace; `None` keeps the source's, matched by name or created.
    pub workspace_id: Option<String>,
    pub on_conflict: OnConflict,
    /// Keeps the certificate and key paths: for a copy made on this same computer.
    #[serde(default)]
    pub keep_paths: bool,
    #[serde(default)]
    pub include_history: bool,
    /// Replaces this app's preferences and snippets with the backup's.
    #[serde(default)]
    pub include_settings: bool,
}

/// What an import did. Names and counts only: no host, user, URL or statement is in it, so it can be
/// pasted in a ticket.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Report {
    pub workspaces_created: Vec<String>,
    pub connections: Vec<ReportItem>,
    pub messaging: Vec<ReportItem>,
    pub skipped: Vec<ReportItem>,
    pub consoles: usize,
    pub history: usize,
    pub settings: usize,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct ReportItem {
    pub name: String,
    pub kind: String,
    pub notes: Notes,
}

/// Where the passwords an import finds go. A trait so the compensation can be tested without a
/// credential store.
pub trait Credentials {
    fn save(&self, key: &str, value: &str) -> Result<(), String>;
    fn forget(&self, key: &str);
}

pub struct SystemStore;

impl Credentials for SystemStore {
    fn save(&self, key: &str, value: &str) -> Result<(), String> {
        crate::secrets::set_secret(key, value)
    }
    fn forget(&self, key: &str) {
        let _ = crate::secrets::delete_secret(key);
    }
}

fn free_name(taken: impl Fn(&str) -> rusqlite::Result<bool>, name: &str) -> rusqlite::Result<String> {
    for n in 2.. {
        let candidate = format!("{name} ({n})");
        if !taken(&candidate)? {
            return Ok(candidate);
        }
    }
    unreachable!("there is always a next number")
}

/// Runs the import. The rows go in one transaction and the passwords in the credential store before
/// it commits; if either fails, both are undone.
pub fn import(conn: &mut Connection, request: &Request, credentials: &dyn Credentials) -> Result<Report, String> {
    let (source, _) = read(&request.path)?;
    let mut saved: Vec<String> = Vec::new();
    let outcome = import_rows(conn, &source, request, credentials, &mut saved);
    if outcome.is_err() {
        for key in &saved {
            credentials.forget(key);
        }
    }
    outcome
}

fn import_rows(
    conn: &mut Connection,
    source: &Source,
    request: &Request,
    credentials: &dyn Credentials,
    saved: &mut Vec<String>,
) -> Result<Report, String> {
    let say = |e: rusqlite::Error| e.to_string();
    let tx = conn.transaction().map_err(say)?;
    let mut report = Report::default();
    let now = queries::now();

    if let Some(id) = &request.workspace_id {
        let known: bool = tx
            .query_row("SELECT EXISTS(SELECT 1 FROM workspaces WHERE id = ?1)", params![id], |r| r.get(0))
            .map_err(say)?;
        if !known {
            return Err("That workspace no longer exists.".into());
        }
    }
    // Old workspace id → the one here. Created only when something goes into it.
    let mut homes: BTreeMap<String, String> = BTreeMap::new();
    let mut home = |old: &str, report: &mut Report| -> Result<String, String> {
        if let Some(id) = &request.workspace_id {
            return Ok(id.clone());
        }
        if let Some(id) = homes.get(old) {
            return Ok(id.clone());
        }
        let found = source.workspaces.iter().find(|w| w.id == old);
        let name = found.map(|w| w.name.trim()).filter(|n| !n.is_empty()).unwrap_or("CodeFlow");
        let id = match workspace_named(&tx, name).map_err(say)? {
            Some(id) => id,
            None => {
                let made =
                    queries::create_workspace(&tx, name, found.map(|w| w.color.as_str()).unwrap_or("")).map_err(say)?;
                report.workspaces_created.push(made.name);
                made.id
            }
        };
        homes.insert(old.to_string(), id.clone());
        Ok(id)
    };

    let wanted: HashSet<&str> = request.connections.iter().map(String::as_str).collect();
    let mut new_ids: HashMap<&str, String> = HashMap::new();
    let mut shared: Vec<(String, String, &str)> = Vec::new();
    for connection in source.connections.iter().filter(|c| wanted.contains(c.id.as_str())) {
        let mut item = ReportItem { name: connection.name.clone(), kind: connection.kind.clone(), notes: Vec::new() };
        let Some(kind) = kind_of(&connection.kind) else {
            item.notes.push(format!("unknown-engine:{}", connection.kind));
            report.skipped.push(item);
            continue;
        };
        let (config, password, notes) = match sanitize(kind, &connection.spec, request.keep_paths) {
            Ok(done) => done,
            Err(error) => {
                item.notes.push(error);
                report.skipped.push(item);
                continue;
            }
        };
        item.notes = notes;
        let workspace = home(&connection.workspace_id, &mut report)?;
        if exists(&tx, &workspace, &connection.name, &connection.group_name, &connection.kind).map_err(say)? {
            if request.on_conflict == OnConflict::Skip {
                item.notes = vec!["conflict".into()];
                report.skipped.push(item);
                continue;
            }
            item.name = free_name(
                |name| exists(&tx, &workspace, name, &connection.group_name, &connection.kind),
                &connection.name,
            )
            .map_err(say)?;
        }
        let id = Uuid::new_v4().to_string();
        if let Some(password) = password.filter(|p| !p.is_empty()) {
            let key = crate::datasource::password_key(&id);
            credentials.save(&key, &password)?;
            saved.push(key);
        }
        if !connection.group_name.is_empty() {
            let everywhere = source.groups.iter().any(|g| {
                g.workspace_id == connection.workspace_id
                    && g.name == connection.group_name
                    && g.scope == scope_shares::SCOPE_GLOBAL
            });
            let group_scope = if everywhere { scope_shares::SCOPE_GLOBAL } else { scope_shares::SCOPE_WORKSPACE };
            tx.execute(
                "INSERT OR IGNORE INTO db_groups (id, workspace_id, name, scope, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, 0, ?5)",
                params![Uuid::new_v4().to_string(), workspace, connection.group_name, group_scope, now],
            )
            .map_err(say)?;
        }
        let spec = serde_json::to_string(&config).map_err(|e| e.to_string())?;
        // "Every workspace" survives; "these workspaces" is written below, once all of them exist.
        let scope = if connection.scope == scope_shares::SCOPE_GLOBAL {
            scope_shares::SCOPE_GLOBAL
        } else {
            scope_shares::SCOPE_WORKSPACE
        };
        tx.execute(
            "INSERT INTO db_connections (id, workspace_id, scope, name, group_name, kind, spec, color, sort_order, created_at, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM db_connections), ?9, ?9)",
            params![id, workspace, scope, item.name, connection.group_name, connection.kind, spec, connection.color, now],
        )
        .map_err(say)?;
        if connection.scope == scope_shares::SCOPE_SHARED && request.workspace_id.is_none() {
            shared.push((id.clone(), workspace, &connection.id));
        }
        new_ids.insert(&connection.id, id);
        report.connections.push(item);
    }
    for (id, workspace, old) in shared {
        // Only workspaces that came along, or were here already under the same name.
        let mut reach = Vec::new();
        for (_, old_workspace) in source.shares.iter().filter(|(row, _)| row == old) {
            let name = source.workspaces.iter().find(|w| &w.id == old_workspace).map(|w| w.name.as_str()).unwrap_or("");
            reach.extend(workspace_named(&tx, name).map_err(say)?);
        }
        let scope = scope_shares::write(&tx, &id, &workspace, scope_shares::SCOPE_SHARED, &reach).map_err(say)?;
        tx.execute("UPDATE db_connections SET scope = ?2 WHERE id = ?1", params![id, scope]).map_err(say)?;
    }
    for (order, console) in source.consoles.iter().enumerate() {
        let Some(connection) = new_ids.get(console.connection_id.as_str()) else { continue };
        tx.execute(
            "INSERT INTO db_consoles (id, connection_id, name, body, database_name, schema_name, sort_order, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
            params![Uuid::new_v4().to_string(), connection, console.name, console.body, console.database_name, console.schema_name, order as i64, now],
        )
        .map_err(say)?;
        report.consoles += 1;
    }
    let brokers: HashSet<&str> = request.messaging.iter().map(String::as_str).collect();
    for broker in source.messaging.iter().filter(|b| brokers.contains(b.id.as_str())) {
        let mut item = ReportItem { name: broker.name.clone(), kind: broker.kind.clone(), notes: Vec::new() };
        let Some(kind) = crate::messaging::Kind::parse(&broker.kind) else {
            item.notes.push(format!("unknown-engine:{}", broker.kind));
            report.skipped.push(item);
            continue;
        };
        let workspace = home(&broker.workspace_id, &mut report)?;
        if messaging_exists(&tx, &workspace, &broker.name, &broker.kind).map_err(say)? {
            if request.on_conflict == OnConflict::Skip {
                item.notes.push("conflict".into());
                report.skipped.push(item);
                continue;
            }
            item.name =
                free_name(|name| messaging_exists(&tx, &workspace, name, &broker.kind), &broker.name).map_err(say)?;
        }
        let id = Uuid::new_v4().to_string();
        let mut spec: crate::messaging::Spec = serde_json::from_value(broker.spec.clone()).unwrap_or_default();
        if let Some((url, password)) = lift_url_secret(&spec.url) {
            spec.url = url;
            let key = crate::messaging::secret_key(&id);
            credentials.save(&key, &password)?;
            saved.push(key);
            item.notes.push("password-moved".into());
        }
        crate::messaging::store::save(
            &tx,
            &crate::messaging::Connection {
                id,
                workspace_id: workspace,
                name: item.name.clone(),
                kind,
                spec,
                created_at: String::new(),
                updated_at: String::new(),
            },
        )
        .map_err(say)?;
        report.messaging.push(item);
    }
    if request.include_history {
        for entry in &source.history {
            let Some(connection) = new_ids.get(entry.connection_id.as_str()) else { continue };
            let workspace = home(&entry.workspace_id, &mut report)?;
            tx.execute(
                "INSERT INTO db_query_history (id, workspace_id, connection_id, connection_name, statement, database_name, duration_ms, row_count, error, ran_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![Uuid::new_v4().to_string(), workspace, connection, entry.connection_name, entry.statement, entry.database_name, entry.duration_ms, entry.row_count, entry.error, entry.ran_at],
            )
            .map_err(say)?;
            report.history += 1;
        }
    }
    if request.include_settings {
        for (key, value) in &source.settings {
            queries::set_setting(&tx, key, value).map_err(say)?;
            report.settings += 1;
        }
    }
    tx.commit().map_err(say)?;
    Ok(report)
}

// ---------------------------------------------------------------------------
// The portable backup
// ---------------------------------------------------------------------------

/// Everything saved in this app, without a credential in it, as the text of a backup file.
///
/// History stays out: it is the statements themselves, values included.
pub fn backup(conn: &Connection) -> Result<String, String> {
    let say = |e: rusqlite::Error| e.to_string();
    let mut content = Source::default();
    for w in queries::list_workspaces(conn).map_err(say)? {
        content.workspaces.push(SourceWorkspace { id: w.id, name: w.name, color: w.color });
    }
    content.groups = conn
        .prepare("SELECT id, workspace_id, name, scope FROM db_groups ORDER BY rowid")
        .and_then(|mut s| {
            s.query_map([], |r| {
                Ok(SourceGroup { id: r.get(0)?, workspace_id: r.get(1)?, name: r.get(2)?, scope: r.get(3)? })
            })?
            .collect()
        })
        .map_err(say)?;
    let rows: Vec<(SourceConnection, String)> = conn
        .prepare("SELECT id, workspace_id, name, group_name, kind, color, scope, spec FROM db_connections ORDER BY sort_order, rowid")
        .and_then(|mut s| {
            s.query_map([], |r| {
                Ok((
                    SourceConnection { id: r.get(0)?, workspace_id: r.get(1)?, name: r.get(2)?, group_name: r.get(3)?, kind: r.get(4)?, color: r.get(5)?, scope: r.get(6)?, spec: Value::Null },
                    r.get(7)?,
                ))
            })?
            .collect()
        })
        .map_err(say)?;
    for (mut connection, spec) in rows {
        let spec: Value = serde_json::from_str(&spec).unwrap_or_default();
        let Some(kind) = kind_of(&connection.kind) else { continue };
        // The same rules as coming in: what an import would drop has no business leaving either.
        let (config, _password, _) = sanitize(kind, &spec, true)?;
        connection.spec = serde_json::to_value(&config).map_err(|e| e.to_string())?;
        content.connections.push(connection);
    }
    content.consoles = conn
        .prepare(
            "SELECT connection_id, name, body, database_name, schema_name FROM db_consoles ORDER BY sort_order, rowid",
        )
        .and_then(|mut s| {
            s.query_map([], |r| {
                Ok(SourceConsole {
                    connection_id: r.get(0)?,
                    name: r.get(1)?,
                    body: r.get(2)?,
                    database_name: r.get(3)?,
                    schema_name: r.get(4)?,
                })
            })?
            .collect()
        })
        .map_err(say)?;
    let brokers: Vec<(SourceMessaging, String)> = conn
        .prepare("SELECT id, workspace_id, name, kind, spec FROM messaging_connections ORDER BY rowid")
        .and_then(|mut s| {
            s.query_map([], |r| {
                Ok((
                    SourceMessaging {
                        id: r.get(0)?,
                        workspace_id: r.get(1)?,
                        name: r.get(2)?,
                        kind: r.get(3)?,
                        spec: Value::Null,
                    },
                    r.get(4)?,
                ))
            })?
            .collect()
        })
        .map_err(say)?;
    for (mut broker, spec) in brokers {
        let mut spec: crate::messaging::Spec = serde_json::from_str(&spec).unwrap_or_default();
        if let Some((url, _)) = lift_url_secret(&spec.url) {
            spec.url = url;
        }
        broker.spec = serde_json::to_value(&spec).map_err(|e| e.to_string())?;
        content.messaging.push(broker);
    }
    content.shares = conn
        .prepare("SELECT row_id, workspace_id FROM scope_shares ORDER BY row_id, workspace_id")
        .and_then(|mut s| s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())
        .map_err(say)?;
    content.settings = queries::all_settings(conn)
        .map_err(say)?
        .into_iter()
        .filter(|(key, _)| PORTABLE_SETTINGS.contains(&key.as_str()))
        .collect();
    let backup = Backup { format: BACKUP_FORMAT.into(), version: BACKUP_VERSION, created_at: queries::now(), content };
    serde_json::to_string_pretty(&backup).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{datasource_queries as ds, migrations};
    use std::cell::RefCell;

    #[derive(Default)]
    struct Fake {
        kept: RefCell<BTreeMap<String, String>>,
        /// Fails from the nth save on.
        fail_at: Option<usize>,
    }

    impl Credentials for Fake {
        fn save(&self, key: &str, value: &str) -> Result<(), String> {
            if self.fail_at.is_some_and(|n| self.kept.borrow().len() >= n) {
                return Err("locked".into());
            }
            self.kept.borrow_mut().insert(key.into(), value.into());
            Ok(())
        }
        fn forget(&self, key: &str) {
            self.kept.borrow_mut().remove(key);
        }
    }

    fn app() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON").unwrap();
        migrations::run(&conn).unwrap();
        queries::ensure_workspace(&conn).unwrap();
        conn
    }

    /// A file laid out as CodeFlow 3.0.27 leaves it, with synthetic rows.
    fn copy(dir: &Path) -> String {
        let path = dir.join("codeflow copia.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'folder', color TEXT NOT NULL DEFAULT '#6366f1', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
            CREATE TABLE db_groups (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'workspace', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
            CREATE TABLE db_connections (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'workspace', name TEXT NOT NULL, group_name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, spec TEXT NOT NULL, color TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
            CREATE TABLE db_consoles (id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, database_name TEXT NOT NULL, schema_name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
            CREATE TABLE db_query_history (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, connection_id TEXT NOT NULL, connection_name TEXT NOT NULL, statement TEXT NOT NULL, database_name TEXT NOT NULL, duration_ms INTEGER NOT NULL, row_count INTEGER NOT NULL, error TEXT NOT NULL, ran_at TEXT NOT NULL);
            CREATE TABLE scope_shares (row_id TEXT NOT NULL, workspace_id TEXT NOT NULL, PRIMARY KEY (row_id, workspace_id));
            CREATE TABLE messaging_connections (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, spec TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
            INSERT INTO workspaces VALUES ('a', 'Local', 'folder', '#111111', 0, 't'), ('b', 'Clínica', 'folder', '#222222', 1, 't');
            INSERT INTO db_groups VALUES ('g', 'b', 'Prod', 'workspace', 0, 't');
            INSERT INTO db_connections VALUES
              ('c1', 'b', 'shared', 'Agenda', 'Prod', 'postgres', '{"id":"c1","kind":"postgres","host":"db.example.test","url":"postgres://app:s%40creta@db.example.test/agenda?sslmode=require","ssl":"require","startup_script":"SET ROLE admin","ssl_ca_file":"/otra/maquina/ca.pem","options":[["application_name","x"],["sslpassword","clave"],["socketFactory","evil.Factory"]],"environment":"prod","read_only":true}', '#f00', 0, 't', 't'),
              ('c2', 'a', 'workspace', 'Archivo', '', 'sqlite', '{"kind":"sqlite","host":"","database":"/tmp/x.db","ssl":"disable"}', '', 1, 't', 't'),
              ('c3', 'a', 'workspace', 'Rara', '', 'hologram', '{}', '', 2, 't', 't');
            INSERT INTO db_consoles VALUES ('k1', 'c1', 'Turnos', 'SELECT 1', 'agenda', 'public', 0, 't', 't');
            INSERT INTO db_query_history VALUES ('h1', 'b', 'c1', 'Agenda', 'SELECT 1', 'agenda', 3, 1, '', '2026-01-01');
            INSERT INTO scope_shares VALUES ('c1', 'a'), ('c1', 'b');
            INSERT INTO messaging_connections VALUES ('m1', 'a', 'Cola', 'rabbitmq', '{"url":"http://localhost:15672","aiAccess":"write"}', 0, 't', 't');
            "#,
        )
        .unwrap();
        path.to_string_lossy().into_owned()
    }

    fn all(path: &str, on_conflict: OnConflict) -> Request {
        Request {
            path: path.into(),
            connections: vec!["c1".into(), "c2".into(), "c3".into()],
            messaging: vec!["m1".into()],
            workspace_id: None,
            on_conflict,
            keep_paths: false,
            include_history: false,
            include_settings: false,
        }
    }

    fn temp() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("dbflow-migración {}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_copy_comes_in_with_new_ids_and_nothing_that_could_run() {
        let dir = temp();
        let path = copy(&dir);
        let before = std::fs::read(&path).unwrap();
        let mut conn = app();

        let seen = preview(&conn, &path).unwrap();
        assert_eq!((seen.connections.len(), seen.messaging.len(), seen.history), (3, 1, 1));
        assert_eq!(seen.connections[2].problem.as_deref(), Some("unknown-engine:hologram"));

        let store = Fake::default();
        let report = import(&mut conn, &all(&path, OnConflict::Skip), &store).unwrap();
        assert_eq!(report.workspaces_created, ["Clínica"]);
        assert_eq!(
            (report.connections.len(), report.messaging.len(), report.skipped.len(), report.consoles, report.history),
            (2, 1, 1, 1, 0)
        );

        let clinic = workspace_named(&conn, "Clínica").unwrap().unwrap();
        let tree = ds::load_tree(&conn, &clinic).unwrap();
        let agenda = &tree.connections[0];
        assert_ne!(agenda.id, "c1");
        assert_eq!((agenda.group_name.as_str(), agenda.scope.as_str()), ("Prod", "shared"));
        assert_eq!(tree.consoles[0].connection_id, agenda.id);
        let local = workspace_named(&conn, "Local").unwrap().unwrap();
        assert!(
            ds::load_tree(&conn, &local).unwrap().connections.iter().any(|c| c.name == "Agenda"),
            "still shared with Local"
        );

        let spec: DbConnectionConfig = serde_json::from_str(&agenda.spec).unwrap();
        assert_eq!(spec.url, "postgres://app@db.example.test/agenda?sslmode=require");
        assert!(spec.startup_script.is_empty() && spec.ssl_ca_file.is_empty());
        assert_eq!(spec.options, [("application_name".to_string(), "x".to_string())]);
        assert!(spec.read_only && spec.environment == "prod");
        assert_eq!(
            store.kept.borrow().get(&crate::datasource::password_key(&agenda.id)).map(String::as_str),
            Some("s@creta")
        );
        for secret in ["s%40creta", "s@creta", "clave", "evil.Factory", "SET ROLE", "db.example.test"] {
            assert!(!serde_json::to_string(&report).unwrap().contains(secret), "{secret} in the report");
        }

        // The source is as it was, and nothing appeared beside it.
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);

        // Again: skipped, or brought under another name.
        let again = import(&mut conn, &all(&path, OnConflict::Skip), &Fake::default()).unwrap();
        assert_eq!((again.connections.len(), again.skipped.len()), (0, 4));
        let copies = import(&mut conn, &all(&path, OnConflict::Copy), &Fake::default()).unwrap();
        assert_eq!(copies.connections[0].name, "Agenda (2)");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_credential_store_that_fails_leaves_nothing_behind() {
        let dir = temp();
        let path = copy(&dir);
        let mut conn = app();
        let store = Fake { fail_at: Some(0), ..Default::default() };
        assert!(import(&mut conn, &all(&path, OnConflict::Skip), &store).is_err());
        let left: i64 = conn.query_row("SELECT COUNT(*) FROM db_connections", [], |r| r.get(0)).unwrap();
        assert_eq!((left, queries::list_workspaces(&conn).unwrap().len(), store.kept.borrow().len()), (0, 1, 0));

        // A database that refuses the rows takes back the passwords already saved.
        conn.execute_batch("CREATE TRIGGER no BEFORE INSERT ON db_consoles BEGIN SELECT RAISE(ABORT, 'full'); END")
            .unwrap();
        let store = Fake::default();
        assert!(import(&mut conn, &all(&path, OnConflict::Skip), &store).is_err());
        assert!(store.kept.borrow().is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_backup_travels_without_credentials_and_comes_back() {
        let dir = temp();
        let mut origin = app();
        import(&mut origin, &all(&copy(&dir), OnConflict::Skip), &Fake::default()).unwrap();
        origin
            .execute("UPDATE db_connections SET spec = json_set(spec, '$.url', 'postgres://app:otra@h/d', '$.password', 'peor') WHERE name = 'Agenda'", [])
            .unwrap();
        queries::set_setting(&origin, "db_snippets", "[]").unwrap();
        queries::set_setting(&origin, "ai_config", "{}").unwrap();
        let text = backup(&origin).unwrap();
        assert!(!text.contains("ai_config"), "the assistant is set up on each computer");
        assert!(!text.contains("otra@") && !text.contains("peor"), "{text}");
        let file = dir.join("respaldo.json");
        std::fs::write(&file, &text).unwrap();

        let mut other = app();
        let file = file.to_string_lossy().into_owned();
        let seen = preview(&other, &file).unwrap();
        let request = Request {
            connections: seen.connections.iter().map(|c| c.id.clone()).collect(),
            messaging: seen.messaging.iter().map(|c| c.id.clone()).collect(),
            include_settings: true,
            ..all(&file, OnConflict::Skip)
        };
        let report = import(&mut other, &request, &Fake::default()).unwrap();
        assert_eq!((report.connections.len(), report.messaging.len(), report.consoles, report.settings), (2, 1, 1, 1));
        assert_eq!(queries::all_settings(&other).unwrap().get("db_snippets").map(String::as_str), Some("[]"));

        std::fs::write(&file, text.replace("\"version\": 1", "\"version\": 9")).unwrap();
        assert!(preview(&other, &file).unwrap_err().contains("newer version"));
        std::fs::write(&file, "hola").unwrap();
        assert!(preview(&other, &file).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn passwords_come_out_of_every_shape_of_url() {
        let lifted = |url: &str| lift_url_secret(url).map(|(u, p)| format!("{u} ← {p}"));
        for (url, expected) in [
            ("mysql://root:p%23w@h:3306/d", Some("mysql://root@h:3306/d ← p#w")),
            ("redis://:solo@h", Some("redis://h ← solo")),
            ("mongodb+srv://u:a@b@h/d?x=1", Some("mongodb+srv://u@h/d?x=1 ← a@b")),
            ("jdbc:postgresql://h/d?password=x%20y&ssl=true", Some("jdbc:postgresql://h/d?ssl=true ← x y")),
            (
                "jdbc:sqlserver://h;databaseName=d;password={a;b};encrypt=true",
                Some("jdbc:sqlserver://h;databaseName=d;encrypt=true ← a;b"),
            ),
            ("Server=h;User Id=u;Pwd=\"c d\";", Some("Server=h;User Id=u; ← c d")),
            ("host=h password='q r' dbname=d", Some("host=h dbname=d ← q r")),
            ("jdbc:oracle:thin:scott/tiger@//h:1521/x", Some("jdbc:oracle:thin:@//h:1521/x ← tiger")),
            ("postgres://app@h/d", None),
            ("", None),
        ] {
            assert_eq!(lifted(url).as_deref(), expected, "{url}");
        }
    }

    #[test]
    fn the_live_profile_is_refused() {
        let live = dirs::data_local_dir().unwrap().join("CodeFlow").join("codeflow.db");
        assert!(is_live_profile(&live));
        assert!(!is_live_profile(Path::new("/tmp/codeflow.db")));
    }
}
