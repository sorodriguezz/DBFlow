//! Workspaces and settings.

use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use super::models::Workspace;

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn map_workspace(row: &rusqlite::Row) -> rusqlite::Result<Workspace> {
    Ok(Workspace {
        id: row.get(0)?,
        name: row.get(1)?,
        icon: row.get(2)?,
        color: row.get(3)?,
        sort_order: row.get(4)?,
        created_at: row.get(5)?,
    })
}

pub fn list_workspaces(conn: &Connection) -> rusqlite::Result<Vec<Workspace>> {
    conn.prepare(
        "SELECT id, name, icon, color, sort_order, created_at FROM workspaces ORDER BY sort_order, created_at",
    )?
    .query_map([], map_workspace)?
    .collect()
}

pub fn create_workspace(conn: &Connection, name: &str, color: &str) -> rusqlite::Result<Workspace> {
    let next: i64 = conn.query_row("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM workspaces", [], |row| row.get(0))?;
    let workspace = Workspace {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        icon: "database".to_string(),
        color: if color.is_empty() { "#0d9488".to_string() } else { color.to_string() },
        sort_order: next,
        created_at: now(),
    };
    conn.execute(
        "INSERT INTO workspaces (id, name, icon, color, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            workspace.id,
            workspace.name,
            workspace.icon,
            workspace.color,
            workspace.sort_order,
            workspace.created_at
        ],
    )?;
    Ok(workspace)
}

/// The workspace a first launch lands in, so a connection can be created right away.
pub fn ensure_workspace(conn: &Connection) -> rusqlite::Result<()> {
    if list_workspaces(conn)?.is_empty() {
        create_workspace(conn, "Local", "")?;
    }
    Ok(())
}

pub fn update_workspace(conn: &Connection, id: &str, name: &str, color: &str) -> rusqlite::Result<()> {
    conn.execute("UPDATE workspaces SET name = ?2, color = ?3 WHERE id = ?1", params![id, name, color])?;
    Ok(())
}

/// Deletes a workspace, answering with the ids of the database and messaging connections that went
/// with it — the caller closes their sessions and deletes their credentials.
///
/// A row shared with other workspaces moves to one of them; a global one moves to the first that is
/// left. The last workspace is never deleted.
pub fn delete_workspace(conn: &mut Connection, id: &str) -> Result<(Vec<String>, Vec<String>), String> {
    let say = |e: rusqlite::Error| e.to_string();
    let tx = conn.transaction().map_err(say)?;
    let heir: Option<String> = tx
        .query_row(
            "SELECT id FROM workspaces WHERE id != ?1 ORDER BY sort_order, created_at LIMIT 1",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(say)?;
    let Some(heir) = heir else { return Err("The last workspace can't be deleted.".to_string()) };
    super::scope_shares::rehome_shared_rows(&tx, id).map_err(say)?;
    for table in ["db_connections", "db_groups"] {
        tx.execute(
            &format!("UPDATE OR IGNORE {table} SET workspace_id = ?2 WHERE workspace_id = ?1 AND scope = 'global'"),
            params![id, heir],
        )
        .map_err(say)?;
    }
    let ids = |table: &str| -> rusqlite::Result<Vec<String>> {
        tx.prepare(&format!("SELECT id FROM {table} WHERE workspace_id = ?1"))?
            .query_map(params![id], |row| row.get(0))?
            .collect()
    };
    let gone = (ids("db_connections").map_err(say)?, ids("messaging_connections").map_err(say)?);
    tx.execute("DELETE FROM workspaces WHERE id = ?1", params![id]).map_err(say)?;
    super::scope_shares::sweep_orphans(&tx).map_err(say)?;
    tx.commit().map_err(say)?;
    Ok(gone)
}

pub fn get_setting(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT value FROM app_settings WHERE key = ?1", params![key], |row| row.get(0)).optional()
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn all_settings(conn: &Connection) -> rusqlite::Result<std::collections::BTreeMap<String, String>> {
    conn.prepare("SELECT key, value FROM app_settings")?.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?.collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{datasource_queries as ds, migrations};

    #[test]
    fn deleting_a_workspace_keeps_what_others_share_and_never_the_last_one() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON").unwrap();
        migrations::run(&conn).unwrap();
        ensure_workspace(&conn).unwrap();
        ensure_workspace(&conn).unwrap();
        let first = list_workspaces(&conn).unwrap();
        assert_eq!(first.len(), 1);
        assert!(delete_workspace(&mut conn, &first[0].id).is_err());

        let second = create_workspace(&conn, "Otro", "").unwrap();
        let own = ds::create_connection(&conn, &second.id, "Propia", "", "sqlite", "{}", "").unwrap();
        let global = ds::create_connection(&conn, &second.id, "Global", "", "sqlite", "{}", "").unwrap();
        ds::set_connection_scope(&conn, &global.id, true).unwrap();
        assert_eq!(delete_workspace(&mut conn, &second.id).unwrap(), (vec![own.id], vec![]));
        let left = ds::load_tree(&conn, &first[0].id).unwrap().connections;
        assert_eq!(left.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["Global"]);
    }
}
