//! IPC for the app itself: workspaces, settings, the AI provider, SSH host keys and quitting.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::ai;
use crate::datasource::DbRegistry;
use crate::db::{models::Workspace, queries, Db};
use crate::{known_hosts, messaging, migration, secrets};

fn say(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[derive(Debug, Serialize)]
pub struct AppInfo {
    pub version: &'static str,
    /// `macos`, `windows` or `linux`.
    pub platform: &'static str,
    pub arch: &'static str,
    /// The folder with the app's file, the drivers and the runtimes.
    pub data_dir: String,
    /// Whether it can be replaced by a newer version from here.
    pub updates: bool,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("DBFLOW_VERSION"),
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        data_dir: crate::paths::state_dir().display().to_string(),
        updates: crate::updates::enabled(),
    }
}

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn workspaces_list(db: State<Db>) -> Result<Vec<Workspace>, String> {
    queries::list_workspaces(&*db.0.lock().map_err(say)?).map_err(say)
}

#[tauri::command]
pub fn workspace_create(db: State<Db>, name: String, color: String) -> Result<Workspace, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Give the workspace a name.".to_string());
    }
    queries::create_workspace(&*db.0.lock().map_err(say)?, name, &color).map_err(say)
}

#[tauri::command]
pub fn workspace_update(db: State<Db>, id: String, name: String, color: String) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Give the workspace a name.".to_string());
    }
    queries::update_workspace(&*db.0.lock().map_err(say)?, &id, name, &color).map_err(say)
}

/// Deletes a workspace with its connections, their sessions and their saved passwords. What it
/// shared with other workspaces stays with them.
#[tauri::command(async)]
pub fn workspace_delete(db: State<Db>, registry: State<DbRegistry>, id: String) -> Result<(), String> {
    let (databases, brokers) = {
        let mut conn = db.0.lock().map_err(say)?;
        queries::delete_workspace(&mut conn, &id)?
    };
    for connection in &databases {
        registry.disconnect(connection);
        let _ = secrets::delete_secret(&crate::datasource::password_key(connection));
    }
    for connection in &brokers {
        let _ = secrets::delete_secret(&messaging::secret_key(connection));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/// The interface's own settings — theme, language, zoom, the last session. Never a secret.
#[tauri::command]
pub fn settings_all(db: State<Db>) -> Result<BTreeMap<String, String>, String> {
    queries::all_settings(&*db.0.lock().map_err(say)?).map_err(say)
}

#[tauri::command]
pub fn settings_set(db: State<Db>, key: String, value: String) -> Result<(), String> {
    queries::set_setting(&*db.0.lock().map_err(say)?, &key, &value).map_err(say)
}

// ---------------------------------------------------------------------------
// The AI provider
// ---------------------------------------------------------------------------

fn ai_config(db: &State<Db>) -> Result<ai::Config, String> {
    let stored = queries::get_setting(&*db.0.lock().map_err(say)?, ai::SETTING).map_err(say)?;
    Ok(stored.and_then(|text| ai::Config::parse(&text)).unwrap_or_default())
}

/// `anthropic`, `claude_cli`, … — how a provider is spelled in its key's name.
fn provider_name(provider: ai::Provider) -> String {
    serde_json::to_value(provider).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default()
}

/// The engine the user configured, or an `ai-off:` error saying what is missing.
pub(crate) fn ai_engine(db: &State<Db>) -> Result<ai::Engine, String> {
    let config = ai_config(db)?;
    let key = ai_key(config.provider)?;
    ai::Engine::new(config, key)
}

fn ai_key(provider: ai::Provider) -> Result<Option<String>, String> {
    if !provider.takes_key() {
        return Ok(None);
    }
    secrets::get_secret(&ai::key_name(&provider_name(provider)))
}

#[derive(Debug, Serialize)]
pub struct AiSettings {
    pub config: ai::Config,
    /// Whether the provider has a key saved. The key itself never comes back.
    pub has_key: bool,
}

#[tauri::command(async)]
pub fn ai_settings_get(db: State<Db>) -> Result<AiSettings, String> {
    let config = ai_config(&db)?;
    let has_key = match config.provider {
        // Nothing asks the credential store while the assistant is off.
        provider if !provider.takes_key() => false,
        _ => secrets::get_secret(&ai::key_name(&provider_name(config.provider)))?.is_some_and(|key| !key.is_empty()),
    };
    Ok(AiSettings { config, has_key })
}

#[tauri::command]
pub async fn ai_settings_set(db: State<'_, Db>, config: ai::Config) -> Result<(), String> {
    let text = serde_json::to_string(&config).map_err(say)?;
    queries::set_setting(&*db.0.lock().map_err(say)?, ai::SETTING, &text).map_err(say)?;
    // One of the app's own that stops being the one who answers gives its memory back.
    ai::own_model::keep_only((config.provider == ai::Provider::Own).then_some(config.model.as_str())).await;
    Ok(())
}

/// The models this app can download and run, which are here, and the download in flight.
#[tauri::command(async)]
pub fn ai_own_models() -> ai::own_model::Status {
    ai::own_model::status()
}

/// Downloads one, telling how it goes on `ai:own-model`.
#[tauri::command]
pub async fn ai_own_bring(app: AppHandle, id: String) -> Result<(), String> {
    ai::own_model::bring(&id, |progress| {
        let _ = app.emit("ai:own-model", progress);
    })
    .await
}

#[tauri::command]
pub fn ai_own_stop() {
    ai::own_model::stop_bringing();
}

#[tauri::command]
pub async fn ai_own_remove(id: String) -> Result<(), String> {
    ai::own_model::remove(&id).await
}

/// Saves (or, empty, deletes) a provider's key in the credential store.
#[tauri::command(async)]
pub fn ai_set_key(provider: ai::Provider, key: String, session_only: Option<bool>) -> Result<(), String> {
    let name = ai::key_name(&provider_name(provider));
    let key = key.trim();
    if session_only.unwrap_or(false) {
        secrets::set_session_secret(&name, key);
        Ok(())
    } else if key.is_empty() {
        secrets::delete_secret(&name)
    } else {
        secrets::set_secret(&name, key)
    }
}

/// The engines on this computer: local model servers that answer, and assistants installed.
#[tauri::command]
pub async fn ai_detect() -> Vec<ai::Found> {
    ai::detect().await
}

/// The models the saved engine can be asked for: what its program, its server or its API says.
#[tauri::command]
pub async fn ai_models(db: State<'_, Db>) -> Result<Vec<ai::Model>, String> {
    let config = ai_config(&db)?;
    let key = ai_key(config.provider)?;
    ai::models(&config, key).await
}

/// Asks the configured model for one word: whether it answers, before a question depends on it.
/// Nothing about any database is sent.
#[tauri::command]
pub async fn ai_test(db: State<'_, Db>, run_id: Option<String>) -> Result<String, String> {
    let engine = ai_engine(&db)?;
    ai::cancellable(run_id, engine.ask("Reply with one short word.", "Say OK.")).await
}

#[tauri::command]
pub fn ai_cancel(run_id: String) {
    ai::cancel(&run_id);
}

// ---------------------------------------------------------------------------
// Bringing connections in, and taking them out
// ---------------------------------------------------------------------------

/// What a copy of CodeFlow's file, or a backup, holds. Writes nothing.
#[tauri::command(async)]
pub fn import_preview(db: State<Db>, path: String) -> Result<migration::Preview, String> {
    migration::preview(&*db.0.lock().map_err(say)?, &path)
}

#[tauri::command(async)]
pub fn import_run(db: State<Db>, request: migration::Request) -> Result<migration::Report, String> {
    migration::import(&mut *db.0.lock().map_err(say)?, &request, &migration::SystemStore)
}

/// Writes every saved connection, console and workspace — no password, no history — where the user
/// picks. `None` when the dialog was dismissed.
#[tauri::command]
pub async fn backup_export(app: AppHandle, db: State<'_, Db>, default_name: String) -> Result<Option<String>, String> {
    let text = migration::backup(&*db.0.lock().map_err(say)?)?;
    save_where_asked(&app, &default_name, text.as_bytes()).await
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/// Asks where to save and writes there. `None` when the dialog was dismissed.
async fn save_where_asked(app: &AppHandle, default_name: &str, bytes: &[u8]) -> Result<Option<String>, String> {
    let Some(path) = super::ask_where(app, default_name).await else { return Ok(None) };
    std::fs::write(&path, bytes).map_err(|e| format!("{path}: {e}"))?;
    Ok(Some(path))
}

#[tauri::command]
pub async fn save_text_file(app: AppHandle, default_name: String, contents: String) -> Result<Option<String>, String> {
    save_where_asked(&app, &default_name, contents.as_bytes()).await
}

/// The same for bytes: a picture of a diagram, a file out of a cell.
#[tauri::command]
pub async fn save_binary_file(app: AppHandle, default_name: String, base64: String) -> Result<Option<String>, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(say)?;
    save_where_asked(&app, &default_name, &bytes).await
}

/// Shows a file in Finder, the Explorer or the file manager. Shows it — never opens it.
#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(&path).map_err(say)
}

// ---------------------------------------------------------------------------
// SSH host keys
// ---------------------------------------------------------------------------

/// The keys a server offers, for the user to compare before trusting one. Nothing is written.
#[tauri::command]
pub async fn ssh_scan_host_key(host: String, port: u16, user: String) -> Result<known_hosts::HostKeyScan, String> {
    known_hosts::scan(&host, port, &user).await
}

/// Adds the key the user checked to `known_hosts`.
#[tauri::command]
pub async fn ssh_trust_host_key(
    host: String,
    port: u16,
    user: String,
    key_type: String,
    key: String,
) -> Result<String, String> {
    known_hosts::trust(&host, port, &user, &key_type, &key).await
}

// ---------------------------------------------------------------------------
// Quitting
// ---------------------------------------------------------------------------

/// Whether the window is there to answer "may I close?". Until it is, closing just closes: a
/// frontend that failed to load must not leave a window nobody can shut.
static READY: AtomicBool = AtomicBool::new(false);
static QUITTING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn app_ready() {
    READY.store(true, Ordering::SeqCst);
}

static SHOWN: AtomicBool = AtomicBool::new(false);

/// Shows the window the first time its interface has something to show: before that it is a white
/// rectangle, and on a busy Mac the system can hold an empty window back for seconds.
#[tauri::command]
pub fn app_drawn(app: AppHandle) {
    if !SHOWN.swap(true, Ordering::SeqCst) {
        crate::show_main_window(&app);
    }
}

/// A frontend that never draws must not leave an app with no window.
pub fn show_even_if_not_drawn(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        app_drawn(app);
    });
}

/// Asks the window whether the app can close — it knows about pending edits, the registry about
/// open transactions. `true` when the question was asked and the close has to wait.
pub fn ask_before_closing(app: &AppHandle) -> bool {
    if QUITTING.load(Ordering::SeqCst) || !READY.load(Ordering::SeqCst) {
        return false;
    }
    app.emit("app:close-requested", ()).is_ok()
}

/// The window's answer: close now. Whatever transaction is still open is rolled back by its server
/// when the session goes — never committed.
#[tauri::command]
pub fn app_quit(app: AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}
