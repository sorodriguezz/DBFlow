//! The commands as the window calls them, through Tauri's own IPC, on a profile in a temp folder.
//! What the interface checks before asking, the backend must check too: these ask without asking.

use serde_json::{json, Value};
use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::Manager;

use crate::commands::{app_cmd, db_cmd};

struct App {
    app: tauri::App<MockRuntime>,
    window: tauri::WebviewWindow<MockRuntime>,
    dir: std::path::PathBuf,
}

impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

impl App {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("dbflow ipc ñ {}", uuid::Uuid::new_v4()));
        let app = mock_builder()
            .manage(crate::datasource::DbRegistry::default())
            .invoke_handler(tauri::generate_handler![
                app_cmd::workspaces_list,
                app_cmd::workspace_create,
                app_cmd::workspace_update,
                app_cmd::workspace_delete,
                app_cmd::settings_all,
                app_cmd::settings_set,
                app_cmd::ai_settings_get,
                db_cmd::db_update_connection,
                db_cmd::db_delete_connection,
                db_cmd::db_duplicate_connection,
                db_cmd::db_reorder_connections,
                db_cmd::db_reorder_groups,
                db_cmd::db_create_group,
                db_cmd::db_rename_group,
                db_cmd::db_delete_group,
                db_cmd::db_set_connection_group,
                db_cmd::db_set_connection_scope,
                db_cmd::db_shares_of,
                db_cmd::db_move_connection_to_workspace,
                db_cmd::db_set_group_scope,
                db_cmd::db_move_group_to_workspace,
                db_cmd::db_set_password,
                db_cmd::db_has_password,
                db_cmd::db_create_console,
                db_cmd::db_update_console,
                db_cmd::db_delete_console,
                db_cmd::db_list_history,
                db_cmd::db_add_history,
                db_cmd::db_delete_history,
                db_cmd::db_clear_history,
                db_cmd::db_connect,
                db_cmd::db_connected,
                db_cmd::db_children,
                db_cmd::db_schema_catalog,
                db_cmd::db_explain,
                db_cmd::db_table_data,
                db_cmd::db_row_count,
                db_cmd::db_foreign_keys,
                db_cmd::db_schema_objects,
                db_cmd::db_schema_diagram,
                db_cmd::db_preview_edits,
                db_cmd::db_object_ddl,
                db_cmd::db_csv_inspect,
                db_cmd::db_statement_writes,
                db_cmd::db_ai_filter,
                db_cmd::db_create_connection,
                db_cmd::db_load_tree,
                db_cmd::db_execute,
                db_cmd::db_apply_edits,
                db_cmd::db_open_transactions,
                db_cmd::db_transaction_state,
                db_cmd::db_close_console_session,
                db_cmd::db_disconnect,
                db_cmd::db_cancel,
                db_cmd::db_ai_assist,
            ])
            .build(mock_context(noop_assets()))
            .unwrap();
        app.manage(crate::db::open(&dir).unwrap());
        let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
        App { app, window, dir }
    }

    fn call(&self, cmd: &str, args: Value) -> Result<Value, String> {
        let request = InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" }.parse().unwrap(),
            body: args.into(),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        match get_ipc_response(&self.window, request) {
            Ok(body) => Ok(body.deserialize::<Value>().unwrap()),
            Err(error) => Err(error.as_str().map(str::to_string).unwrap_or_else(|| error.to_string())),
        }
    }

    fn sqlite(&self, extra: Value) -> String {
        let file = self.dir.join(format!("{}.db", uuid::Uuid::new_v4()));
        rusqlite::Connection::open(&file)
            .unwrap()
            .execute_batch("PRAGMA journal_mode = WAL; CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
            .unwrap();
        let workspace = self.call("workspaces_list", json!({})).unwrap()[0]["id"].clone();
        let mut spec = json!({ "id": "", "kind": "sqlite", "host": "", "ssl": "disable", "database": file });
        spec.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        let row = self
            .call("db_create_connection", json!({ "workspaceId": workspace, "name": "Prueba", "groupName": "", "kind": "sqlite", "spec": spec.to_string(), "color": "" }))
            .unwrap();
        row["id"].as_str().unwrap().to_string()
    }

    fn execute(&self, connection: &str, sql: &str, session: Option<&str>, confirmed: bool) -> Result<Value, String> {
        self.call(
            "db_execute",
            json!({ "connectionId": connection, "sql": sql, "ctx": { "database": null, "schema": null, "max_rows": 100 }, "runId": uuid::Uuid::new_v4(), "lane": "console", "sessionId": session, "confirmed": confirmed }),
        )
    }
}

#[test]
fn a_first_launch_queries_a_file_with_nothing_else() {
    let app = App::new();
    assert_eq!(app.call("workspaces_list", json!({})).unwrap()[0]["name"], "Local");
    let id = app.sqlite(json!({}));
    app.execute(&id, "INSERT INTO t (v) VALUES ('hola')", None, false).unwrap();
    let run = app.execute(&id, "SELECT v FROM t", None, false).unwrap();
    assert_eq!(run["results"][0]["rows"], json!([["hola"]]));
    assert_eq!(app.call("ai_settings_get", json!({})).unwrap()["config"]["provider"], "off");
}

#[test]
fn production_and_read_only_hold_without_the_interface() {
    let app = App::new();
    let production = app.sqlite(json!({ "environment": "prod" }));
    let refused = app.execute(&production, "DELETE FROM t", None, false).unwrap_err();
    assert!(refused.starts_with("confirm-production:"), "{refused}");
    app.execute(&production, "SELECT 1", None, false).unwrap();
    app.execute(&production, "DELETE FROM t", None, true).unwrap();
    let edits =
        json!({ "connectionId": production, "node": { "kind": "table", "schema": "main", "name": "t" }, "edits": [] });
    assert!(app.call("db_apply_edits", edits).unwrap_err().starts_with("confirm-production:"));

    // Both at once: refused for being read-only, never for want of a confirmation.
    let both = app.sqlite(json!({ "environment": "prod", "read_only": true }));
    let run = app.execute(&both, "DELETE FROM t", None, false).unwrap();
    assert!(run["results"][0]["error"].as_str().unwrap_or_default().contains("read-only"), "{run}");
    let edits =
        json!({ "connectionId": both, "node": { "kind": "table", "schema": "main", "name": "t" }, "edits": [] });
    assert!(app.call("db_apply_edits", edits).unwrap_err().contains("read-only"));

    let read_only = app.sqlite(json!({ "read_only": true }));
    let run = app.execute(&read_only, "INSERT INTO t (v) VALUES ('x')", None, true);
    assert!(run.map_or(true, |r| r["results"][0]["error"].is_string()));
}

#[test]
fn transactions_are_told_apart_by_console_and_listed_until_settled() {
    let app = App::new();
    let id = app.sqlite(json!({}));
    let state = |session: Option<&str>| {
        app.call("db_transaction_state", json!({ "connectionId": id, "database": null, "sessionId": session })).unwrap()
    };
    assert_eq!(
        app.execute(&id, "BEGIN; INSERT INTO t (v) VALUES ('1')", Some("a1"), false).unwrap()["transaction"],
        "open"
    );
    assert_eq!((state(Some("a1")), state(None)), (json!("open"), json!("none")));
    let open = app.call("db_open_transactions", json!({ "connectionId": null })).unwrap();
    assert_eq!((open.as_array().unwrap().len(), &open[0]["session_id"]), (1, &json!("a1")));
    app.call("db_close_console_session", json!({ "connectionId": id, "sessionId": "a1" })).unwrap();
    assert_eq!(app.call("db_open_transactions", json!({ "connectionId": null })).unwrap(), json!([]));
    assert_eq!(
        app.execute(&id, "SELECT COUNT(*) FROM t", None, false).unwrap()["results"][0]["rows"][0][0],
        "0",
        "never committed"
    );
}

#[test]
fn a_cancelled_write_is_reported_as_unknown_and_a_read_is_not() {
    let app = App::new();
    let id = app.sqlite(json!({}));
    let endless = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n)";
    for (sql, unknown) in [
        (format!("{endless} SELECT COUNT(*) FROM n"), false),
        (format!("INSERT INTO t (v) {endless} SELECT i FROM n WHERE i < 0"), true),
    ] {
        let registry = app.app.state::<crate::datasource::DbRegistry>();
        let error = std::thread::scope(|scope| {
            scope.spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(400));
                registry.cancel("r");
            });
            app.call("db_execute", json!({ "connectionId": id, "sql": sql, "ctx": { "database": null, "schema": null, "max_rows": 0 }, "runId": "r", "lane": "console" }))
        });
        let error = match error {
            Ok(run) => run["results"][0]["error"].as_str().unwrap().to_string(),
            Err(error) => error,
        };
        assert_eq!(error.starts_with("outcome-unknown:"), unknown, "{error}");
    }
}

#[test]
fn the_assistant_is_off_until_configured_and_says_so() {
    let app = App::new();
    let id = app.sqlite(json!({}));
    let error = app
        .call(
            "db_ai_assist",
            json!({ "connectionId": id, "question": "¿qué hay?", "editorSql": "", "lastResults": [], "history": [] }),
        )
        .unwrap_err();
    assert!(error.starts_with("ai-off:"), "{error}");
}

#[test]
fn the_library_of_connections_keeps_what_it_is_told() {
    let app = App::new();
    let ok = |cmd: &str, args: Value| app.call(cmd, args).unwrap_or_else(|e| panic!("{cmd}: {e}"));
    let home = ok("workspaces_list", json!({}))[0]["id"].clone();
    let other = ok("workspace_create", json!({ "name": "Otro ñ", "color": "" }))["id"].clone();
    ok("workspace_update", json!({ "id": other, "name": "Otro 2", "color": "" }));
    let tree = |workspace: &Value| ok("db_load_tree", json!({ "workspaceId": workspace }));

    let id = app.sqlite(json!({}));
    let copy = ok("db_duplicate_connection", json!({ "id": id }));
    assert_ne!(copy["id"], json!(id));
    let mut renamed = copy.clone();
    renamed["name"] = json!("Copia");
    ok("db_update_connection", json!({ "connection": renamed, "keepSession": null }));
    ok("db_reorder_connections", json!({ "ids": [copy["id"], id] }));
    assert_eq!(tree(&home)["connections"][0]["name"], "Copia");

    let group = ok("db_create_group", json!({ "workspaceId": home, "name": "Ventas" }))["id"].clone();
    let second = ok("db_create_group", json!({ "workspaceId": home, "name": "Zeta" }))["id"].clone();
    ok("db_reorder_groups", json!({ "ids": [second, group] }));
    assert_eq!(tree(&home)["groups"][0]["name"], "Zeta");
    ok("db_set_connection_group", json!({ "id": id, "groupName": "Ventas" }));
    ok("db_rename_group", json!({ "workspaceId": home, "from": "Ventas", "to": "Compras" }));
    let in_group = tree(&home)["connections"]
        .as_array()
        .unwrap()
        .iter()
        .any(|c| c["id"] == json!(id) && c["group_name"] == "Compras");
    assert!(in_group, "renaming a group carries its connections");

    ok("db_set_connection_scope", json!({ "id": copy["id"], "global": true, "workspaces": [other] }));
    assert!(ok("db_shares_of", json!({ "rowIds": [copy["id"]] })).as_array().unwrap().contains(&other));
    assert_eq!(tree(&other)["connections"][0]["id"], copy["id"]);
    ok("db_set_group_scope", json!({ "workspaceId": home, "name": "Zeta", "global": true, "workspaces": null }));
    assert!(tree(&other)["groups"].as_array().unwrap().iter().any(|g| g["name"] == "Zeta"));
    ok("db_move_group_to_workspace", json!({ "from": home, "name": "Compras", "to": other }));
    assert!(tree(&other)["connections"].as_array().unwrap().iter().any(|c| c["id"] == json!(id)));
    ok("db_move_connection_to_workspace", json!({ "id": id, "workspaceId": home }));
    assert!(tree(&home)["connections"].as_array().unwrap().iter().any(|c| c["id"] == json!(id)));

    let mut console = ok(
        "db_create_console",
        json!({ "connectionId": id, "name": "Uno", "body": "", "databaseName": "", "schemaName": "" }),
    );
    console["body"] = json!("SELECT 'ñ'");
    ok("db_update_console", json!({ "console": console }));
    assert_eq!(tree(&home)["consoles"][0]["body"], "SELECT 'ñ'");
    ok("db_delete_console", json!({ "id": console["id"] }));
    assert_eq!(tree(&home)["consoles"], json!([]));

    let entry = json!({ "id": "", "workspace_id": home, "connection_id": id, "connection_name": "Prueba", "statement": "SELECT 1", "database_name": "", "duration_ms": 1, "row_count": 1, "error": "", "ran_at": "" });
    let history = || ok("db_list_history", json!({ "workspaceId": home, "limit": 10 })).as_array().unwrap().len();
    let first = ok("db_add_history", json!({ "entry": entry }));
    ok("db_add_history", json!({ "entry": entry }));
    ok("db_delete_history", json!({ "id": first["id"] }));
    assert_eq!(history(), 1);
    ok("db_clear_history", json!({ "workspaceId": home }));
    assert_eq!(history(), 0);

    ok("settings_set", json!({ "key": "prueba", "value": "ñ" }));
    assert_eq!(ok("settings_all", json!({}))["prueba"], "ñ");

    // For this session only: the system's credential store is never touched.
    ok("db_set_password", json!({ "connectionId": id, "password": "ficticia", "sessionOnly": true }));
    assert_eq!(ok("db_has_password", json!({ "connectionId": id })), json!(true));

    ok("db_delete_connection", json!({ "id": id }));
    ok("db_delete_group", json!({ "workspaceId": home, "name": "Zeta" }));
    assert!(!tree(&home)["connections"].as_array().unwrap().iter().any(|c| c["id"] == json!(id)));
    ok("workspace_delete", json!({ "id": other }));
    assert_eq!(ok("workspaces_list", json!({})).as_array().unwrap().len(), 1);
}

#[test]
fn the_explorer_reads_edits_and_describes_a_table() {
    let app = App::new();
    let id = app.sqlite(json!({}));
    let ok = |cmd: &str, args: Value| app.call(cmd, args).unwrap_or_else(|e| panic!("{cmd}: {e}"));
    ok("db_connect", json!({ "connectionId": id, "config": null, "database": null }));
    assert_eq!(ok("db_connected", json!({})), json!([id]));
    app.execute(&id, "CREATE TABLE hija (id INTEGER PRIMARY KEY, t_id INTEGER REFERENCES t(id)); INSERT INTO t (v) VALUES ('a'), ('b')", None, false)
        .unwrap();

    let node = |name: &str| json!({ "kind": "table", "database": null, "schema": "main", "name": name });
    let root = json!({ "kind": "root", "database": null, "schema": null, "name": null });
    let schema = json!({ "kind": "schema", "database": null, "schema": "main", "name": "main" });
    assert!(!ok("db_children", json!({ "connectionId": id, "node": root })).as_array().unwrap().is_empty());
    assert!(!ok("db_schema_catalog", json!({ "connectionId": id })).as_array().unwrap().is_empty());
    let page = ok(
        "db_table_data",
        json!({ "connectionId": id, "request": { "node": node("t"), "offset": 0, "limit": 1 }, "runId": "p" }),
    );
    assert_eq!(page["rows"], json!([["1", "a"]]));
    assert_eq!(
        ok(
            "db_row_count",
            json!({ "connectionId": id, "node": node("t"), "filter": "v = 'b'", "options": null, "runId": "c" })
        ),
        json!(1)
    );
    assert_eq!(ok("db_foreign_keys", json!({ "connectionId": id, "node": node("hija") }))[0]["ref_table"], "t");
    assert_eq!(
        ok("db_schema_objects", json!({ "connectionId": id, "node": schema, "runId": "o" })).as_array().unwrap().len(),
        2
    );
    assert_eq!(
        ok("db_schema_diagram", json!({ "connectionId": id, "node": schema, "runId": "d" }))["edges"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert!(ok("db_object_ddl", json!({ "connectionId": id, "node": node("t") }))
        .as_str()
        .unwrap()
        .contains("CREATE TABLE"));
    let ctx = json!({ "database": null, "schema": null, "max_rows": 10 });
    assert!(!ok("db_explain", json!({ "connectionId": id, "sql": "SELECT * FROM t", "ctx": ctx, "runId": "e" }))
        .as_str()
        .unwrap()
        .is_empty());

    let edits = json!([{ "kind": "update", "values": [{ "column": "v", "value": "c'c" }], "keys": [{ "column": "id", "value": "1" }] }]);
    let sql = ok("db_preview_edits", json!({ "connectionId": id, "node": node("t"), "edits": edits }));
    assert!(sql[0].as_str().unwrap().contains("'c''c'"), "{sql}");
    assert_eq!(
        ok("db_apply_edits", json!({ "connectionId": id, "node": node("t"), "edits": edits, "confirmed": false }))
            ["applied"],
        1
    );
    assert_eq!(
        app.execute(&id, "SELECT v FROM t WHERE id = 1", None, false).unwrap()["results"][0]["rows"],
        json!([["c'c"]])
    );

    for (sql, writes) in [("SELECT 1", false), ("DELETE FROM t", true)] {
        assert_eq!(ok("db_statement_writes", json!({ "connectionId": id, "sql": sql })), json!(writes));
    }
    let csv = app.dir.join("ñ datos.csv");
    std::fs::write(&csv, "id;v\n7;siete\n").unwrap();
    assert_eq!(
        ok("db_csv_inspect", json!({ "path": csv, "delimiter": null, "tableColumns": ["id", "v"] }))["delimiter"],
        ";"
    );
    let filter =
        json!({ "connectionId": id, "node": node("t"), "columns": [], "currentFilter": "", "request": "los de hoy" });
    assert!(app.call("db_ai_filter", filter).unwrap_err().starts_with("ai-off:"));
    ok("db_disconnect", json!({ "connectionId": id }));
    assert_eq!(ok("db_connected", json!({})), json!([]));
}
