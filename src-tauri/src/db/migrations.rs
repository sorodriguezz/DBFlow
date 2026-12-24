//! The schema, created whole and then moved forward by `user_version`.
//!
//! Table and column names match the ones CodeFlow uses for the same things, which keeps the batch
//! import (`crate::migration`) a copy with new ids rather than a translation.

use rusqlite::{params, Connection, OptionalExtension};

/// Bumped with every step added to [`run`].
pub const VERSION: i64 = 1;

pub fn run(conn: &Connection) -> rusqlite::Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version > VERSION {
        // A file written by a newer version. Its tables only ever gain columns, so reading it works;
        // marking it older would make the newer version run its steps twice.
        return Ok(());
    }
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspaces (
            id         TEXT PRIMARY KEY,
            name       TEXT NOT NULL,
            icon       TEXT NOT NULL DEFAULT 'folder',
            color      TEXT NOT NULL DEFAULT '#6366f1',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        -- A folder in the connection tree. A connection's `group_name` is what puts it in one; this
        -- row only lets a group exist while it is empty.
        CREATE TABLE IF NOT EXISTS db_groups (
            id           TEXT PRIMARY KEY,
            workspace_id TEXT NOT NULL DEFAULT '' REFERENCES workspaces(id) ON DELETE CASCADE,
            name         TEXT NOT NULL,
            scope        TEXT NOT NULL DEFAULT 'workspace',
            sort_order   INTEGER NOT NULL DEFAULT 0,
            created_at   TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_db_groups_name ON db_groups (workspace_id, name);

        -- No password column, by construction: credentials live in the OS credential store.
        CREATE TABLE IF NOT EXISTS db_connections (
            id           TEXT PRIMARY KEY,
            workspace_id TEXT NOT NULL DEFAULT '' REFERENCES workspaces(id) ON DELETE CASCADE,
            scope        TEXT NOT NULL DEFAULT 'workspace',
            name         TEXT NOT NULL,
            group_name   TEXT NOT NULL DEFAULT '',
            kind         TEXT NOT NULL,
            -- JSON: host, port, database, user, ssl, options, read_only, … One blob, so an engine or
            -- a driver option ships without a migration.
            spec         TEXT NOT NULL DEFAULT '{}',
            color        TEXT NOT NULL DEFAULT '',
            sort_order   INTEGER NOT NULL DEFAULT 0,
            created_at   TEXT NOT NULL,
            updated_at   TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS db_consoles (
            id            TEXT PRIMARY KEY,
            connection_id TEXT NOT NULL REFERENCES db_connections(id) ON DELETE CASCADE,
            name          TEXT NOT NULL,
            body          TEXT NOT NULL DEFAULT '',
            database_name TEXT NOT NULL DEFAULT '',
            schema_name   TEXT NOT NULL DEFAULT '',
            sort_order    INTEGER NOT NULL DEFAULT 0,
            created_at    TEXT NOT NULL,
            updated_at    TEXT NOT NULL
        );

        -- `connection_id` carries no foreign key: deleting a connection must not erase the record of
        -- what was run against it, and `connection_name` is what still names it then.
        CREATE TABLE IF NOT EXISTS db_query_history (
            id              TEXT PRIMARY KEY,
            workspace_id    TEXT NOT NULL DEFAULT '' REFERENCES workspaces(id) ON DELETE CASCADE,
            connection_id   TEXT NOT NULL DEFAULT '',
            connection_name TEXT NOT NULL DEFAULT '',
            statement       TEXT NOT NULL,
            database_name   TEXT NOT NULL DEFAULT '',
            duration_ms     INTEGER NOT NULL DEFAULT 0,
            row_count       INTEGER NOT NULL DEFAULT 0,
            error           TEXT NOT NULL DEFAULT '',
            ran_at          TEXT NOT NULL,
            source          TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_db_history_time ON db_query_history (workspace_id, ran_at DESC);",
    )?;
    crate::messaging::store::migrate(conn)?;
    super::scope_shares::migrate(conn)?;
    conn.pragma_update(None, "user_version", VERSION)
}

pub fn table_exists(conn: &Connection, table: &str) -> rusqlite::Result<bool> {
    Ok(conn
        .query_row("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1", params![table], |_| Ok(()))
        .optional()?
        .is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn running_it_twice_changes_nothing_and_a_newer_file_is_left_alone() {
        let conn = Connection::open_in_memory().unwrap();
        run(&conn).unwrap();
        run(&conn).unwrap();
        let version = |conn: &Connection| conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!(version(&conn), VERSION);
        conn.pragma_update(None, "user_version", VERSION + 5).unwrap();
        run(&conn).unwrap();
        assert_eq!(version(&conn), VERSION + 5);
    }
}
