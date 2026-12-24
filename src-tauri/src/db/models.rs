//! The rows of the app's own file, as the window sees them.

use serde::{Deserialize, Serialize};

fn scope_workspace() -> String {
    "workspace".to_string()
}

/// A separate shelf of connections, consoles and history.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Workspace {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub sort_order: i64,
    pub created_at: String,
}

/// A saved database connection.
///
/// `spec` is the JSON the driver layer deserializes into a `datasource::DbConnectionConfig`, minus
/// the password — that lives in the OS keychain, so this row can be read by anything that can read
/// the config file without leaking a credential.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbConnectionRow {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    /// Free text. Empty is "ungrouped", which the UI shows as a bucket of its own at the top.
    pub group_name: String,
    pub kind: String,
    pub spec: String,
    pub color: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    /// `"workspace"`, `"global"` or `"shared"` — see [`super::scope_shares`].
    #[serde(default = "scope_workspace")]
    pub scope: String,
}

/// A saved SQL (or Mongo) console, bound to one connection.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbConsole {
    pub id: String,
    pub connection_id: String,
    pub name: String,
    pub body: String,
    pub database_name: String,
    pub schema_name: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// One statement that ran. `error` is empty on success.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbQueryHistoryEntry {
    pub id: String,
    pub workspace_id: String,
    pub connection_id: String,
    pub connection_name: String,
    pub statement: String,
    pub database_name: String,
    pub duration_ms: i64,
    pub row_count: i64,
    pub error: String,
    pub ran_at: String,
    /// `""` the user ran it, `ai` a chat or agent did (`db_read`/`db_write`).
    #[serde(default)]
    pub source: String,
}

/// A folder in the connection tree.
///
/// Carries no members: a connection's `group_name` is still what puts it in a group. This row
/// exists so a group can exist while empty — see the table's comment in `migrations` for why that
/// is the one thing the string alone cannot express.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbGroupRow {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub sort_order: i64,
    pub created_at: String,
    /// `"workspace"`, `"global"` or `"shared"` — see [`super::scope_shares`].
    #[serde(default = "scope_workspace")]
    pub scope: String,
}

/// Everything the database workspace needs on load, in one round trip.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbWorkspaceTree {
    pub connections: Vec<DbConnectionRow>,
    pub groups: Vec<DbGroupRow>,
    pub consoles: Vec<DbConsole>,
}
