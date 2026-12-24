//! DBFlow's own SQLite file: workspaces, connections, consoles, history and settings.
//!
//! No secret is ever in it — see [`crate::secrets`].

pub mod datasource_queries;
pub mod migrations;
pub mod models;
pub mod queries;
pub mod scope_shares;

use std::path::Path;
use std::sync::Mutex;

use rusqlite::Connection;

pub struct Db(pub Mutex<Connection>);

pub const FILE_NAME: &str = "dbflow.db";

/// Opens the app's file, creating the folder and the schema when they are missing.
pub fn open(dir: &Path) -> Result<Db, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let path = dir.join(FILE_NAME);
    let conn = Connection::open(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    // Hosts, users and statements are in here: the owner's to read, nobody else's.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
        .map_err(|e| e.to_string())?;
    migrations::run(&conn).map_err(|e| e.to_string())?;
    queries::ensure_workspace(&conn).map_err(|e| e.to_string())?;
    Ok(Db(Mutex::new(conn)))
}
