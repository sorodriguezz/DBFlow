//! What two consoles and the grid see of each other, cancelling, losing the connection and whole
//! exports — through the registry, against real engines.
//!
//! SQLite runs with every `cargo test`. The servers run when their variable holds a connection as
//! JSON (`{"kind":"postgres","host":"127.0.0.1","port":55432,…}`), against a **disposable**
//! database: each test creates and drops its own tables. See `docs/pruebas.md`.

use std::sync::Arc;
use std::time::Duration;

use super::export::{ExportFormat, ExportWriter};
use super::*;

fn config(spec: serde_json::Value) -> DbConnectionConfig {
    let mut base = serde_json::json!({ "id": "", "host": "", "ssl": "disable" });
    base.as_object_mut().unwrap().extend(spec.as_object().unwrap().clone());
    let mut config: DbConnectionConfig = serde_json::from_value(base).unwrap();
    config.id = format!("test-{}", uuid::Uuid::new_v4());
    config
}

struct File(std::path::PathBuf);

impl File {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("dbflow prueba ñ {}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        rusqlite::Connection::open(dir.join("datos.db")).unwrap().execute_batch("PRAGMA journal_mode = WAL").unwrap();
        File(dir)
    }
    fn config(&self) -> DbConnectionConfig {
        config(serde_json::json!({ "kind": "sqlite", "database": self.0.join("datos.db") }))
    }
}

impl Drop for File {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Oracle and IRIS are reached with the driver files the app downloads, so the tests fetch them too.
async fn with_driver(config: DbConnectionConfig) -> DbConnectionConfig {
    let id = match config.kind {
        DbKind::Oracle => "oracle",
        DbKind::Iris => "iris",
        _ => return config,
    };
    drivers::download(None, id).await.unwrap();
    config
}

fn from_env(name: &str) -> DbConnectionConfig {
    let text = std::env::var(name).unwrap_or_else(|_| panic!("{name} holds the connection to test against, as JSON"));
    let _ = crate::tls_provider().install_default();
    config(serde_json::from_str(&text).unwrap())
}

struct Bench {
    registry: DbRegistry,
    config: DbConnectionConfig,
    ctx: DbExecContext,
}

impl Bench {
    fn new(config: DbConnectionConfig) -> Self {
        let database = (config.kind != DbKind::Sqlite && !config.database.is_empty()).then(|| config.database.clone());
        Bench { registry: DbRegistry::default(), config, ctx: DbExecContext { database, schema: None, max_rows: 0 } }
    }

    /// Runs a statement as the console `own` — `None` for the shared one — or as the app.
    async fn run(&self, lane: DbLane, own: Option<&str>, sql: &str) -> DbExecuteResult {
        let slot = DbSlot::new(lane, own, self.config.kind);
        let session = self.registry.session_in(&self.config, self.ctx.database.as_deref(), slot).await.unwrap();
        let result = session.execute(sql, &self.ctx).await.unwrap_or_else(|e| panic!("{sql}: {e}"));
        for one in &result.results {
            assert_eq!(one.error, None, "{sql}");
        }
        result
    }

    async fn count(&self, lane: DbLane, own: Option<&str>, table: &str) -> i64 {
        let result = self.run(lane, own, &format!("SELECT COUNT(*) FROM {table}")).await;
        result.results[0].rows[0][0].as_deref().unwrap().parse().unwrap()
    }
}

/// Two consoles that share a session are inside one transaction; an isolated one and the grid are
/// not. `isolated_reads`: whether a reader gets past an uncommitted write (a locking engine makes
/// it wait instead, which is the same isolation told differently).
async fn consoles_and_grid(bench: Bench, begin: &str, create: &str, isolated_reads: bool) {
    let table = format!("aidb_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    bench.run(DbLane::Work, None, &create.replace("{t}", &table)).await;
    bench.run(DbLane::Console, None, begin).await;
    bench.run(DbLane::Console, None, &format!("INSERT INTO {table} (id) VALUES (1)")).await;

    assert_eq!(bench.count(DbLane::Console, None, &table).await, 1, "a second console on the shared session sees it");
    if isolated_reads {
        assert_eq!(bench.count(DbLane::Work, None, &table).await, 0, "the grid does not");
        assert_eq!(bench.count(DbLane::Console, Some("propia"), &table).await, 0, "nor does an isolated console");
    }
    bench.run(DbLane::Console, None, "ROLLBACK").await;
    assert_eq!(bench.count(DbLane::Console, Some("propia"), &table).await, 0);

    // And the isolated console's own transaction is nobody else's to commit.
    bench.run(DbLane::Console, Some("propia"), begin).await;
    bench.run(DbLane::Console, Some("propia"), &format!("INSERT INTO {table} (id) VALUES (2)")).await;
    bench.registry.close_own(&bench.config.id, "propia");
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(bench.count(DbLane::Console, None, &table).await, 0, "closing it rolled it back");

    bench.run(DbLane::Work, None, &format!("DROP TABLE {table}")).await;
    bench.registry.close_all().await;
}

/// A long statement is stopped, soon, and the next one on that console works.
async fn cancel(bench: Bench, slow: &'static str) {
    let slot = DbSlot::new(DbLane::Console, None, bench.config.kind);
    let key = DbRegistry::session_key_in(
        &bench.config.id,
        keyed_database(&bench.config, bench.ctx.database.as_deref()),
        slot,
    );
    let bench = Arc::new(bench);
    let session = bench.registry.session_in(&bench.config, bench.ctx.database.as_deref(), slot).await.unwrap();
    let running = {
        let bench = bench.clone();
        tokio::spawn(async move {
            bench.registry.run("lenta", &session, &key, session.execute(slow, &bench.ctx)).await.map(|_| ())
        })
    };
    tokio::time::sleep(Duration::from_millis(700)).await;
    let asked = std::time::Instant::now();
    bench.registry.cancel("lenta");
    let outcome = running.await.unwrap();
    assert_eq!(outcome.unwrap_err(), CANCELLED);
    assert!(asked.elapsed() < Duration::from_secs(5), "{:?}", asked.elapsed());
    let after = bench.run(DbLane::Console, None, "SELECT 1").await;
    assert_eq!(after.results[0].rows[0][0].as_deref(), Some("1"));
    bench.registry.close_all().await;
}

/// The statement's connection is killed from the outside while it writes: the session says it is
/// dead, the write is one nobody can vouch for, and nothing was sent twice.
async fn cut_during_a_write(bench: Bench, create: &str, who: &str, slow_write: &str, kill: &str) {
    let table = format!("aidb_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    bench.run(DbLane::Work, None, &create.replace("{t}", &table)).await;
    let me = bench.run(DbLane::Console, None, who).await.results[0].rows[0][0].clone().unwrap();
    let slot = DbSlot::new(DbLane::Console, None, bench.config.kind);
    let session = bench.registry.session_in(&bench.config, bench.ctx.database.as_deref(), slot).await.unwrap();
    let write = slow_write.replace("{t}", &table);
    let killer = async {
        tokio::time::sleep(Duration::from_millis(700)).await;
        let work = bench.registry.session(&bench.config, bench.ctx.database.as_deref()).await.unwrap();
        let _ = work.execute(&kill.replace("{id}", &me), &bench.ctx).await;
    };
    let (outcome, ()) = tokio::join!(session.execute(&write, &bench.ctx), killer);
    let error = match outcome {
        Ok(result) => result.results.into_iter().find_map(|r| r.error).expect("the write can't have been answered"),
        Err(error) => error,
    };
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(!session.is_alive() || connection_lost(&error), "not seen as a lost connection: {error}");
    assert!(outcome_unknown(bench.config.kind, &write));
    drop(session);
    // A new session is dialled by itself, and the row is there at most once.
    assert!(bench.count(DbLane::Console, None, &table).await <= 1);
    bench.run(DbLane::Work, None, &format!("DROP TABLE {table}")).await;
    bench.registry.close_all().await;
}

/// The values a grid gets wrong first, out through the statement and through both export formats.
async fn values_survive(bench: Bench, select: &str) {
    let expected: Vec<Option<&str>> = vec![
        None,
        Some(""),
        Some("NULL"),
        Some("0"),
        Some("9223372036854775807"),
        Some("12345678901234567890.123456789"),
        Some("ñandú 日本 🐘"),
    ];
    let result = bench.run(DbLane::Console, None, select).await;
    assert_eq!(result.results[0].rows[0].iter().map(|v| v.as_deref()).collect::<Vec<_>>(), expected);
    let session =
        bench.registry.session_in(&bench.config, bench.ctx.database.as_deref(), DbLane::Console).await.unwrap();
    for format in [ExportFormat::Csv, ExportFormat::Json] {
        let mut bytes = Vec::new();
        let mut writer = ExportWriter::new(&mut bytes, format, Box::new(|_| {}));
        session.export_statement(select, &bench.ctx, &mut writer).await.unwrap();
        assert_eq!(writer.finish().unwrap(), 1);
        let text = String::from_utf8(bytes).unwrap();
        match format {
            // NULL is an empty field and the empty string a quoted one.
            ExportFormat::Csv => assert!(text.contains("\n,\"\","), "{text}"),
            ExportFormat::Json => assert!(text.contains("null") && text.contains("\"\""), "{text}"),
        }
        assert!(
            text.contains("9223372036854775807")
                && text.contains("12345678901234567890.123456789")
                && text.contains("ñandú 日本 🐘"),
            "{text}"
        );
    }
    drop(session);
    bench.registry.close_all().await;
}

/// A row read by the grid and written back as it was read is the same row to the server: dates with
/// their fraction, exact decimals and bytes that aren't text.
async fn a_row_written_back_is_the_same(bench: Bench, columns: &str, values: &str, schema: Option<&str>) {
    let table = format!("ida_{}", &uuid::Uuid::new_v4().simple().to_string()[..8]);
    bench.run(DbLane::Work, None, &format!("CREATE TABLE {table} (id INTEGER PRIMARY KEY, {columns})")).await;
    bench.run(DbLane::Work, None, &format!("INSERT INTO {table} VALUES (1, {values})")).await;
    let session = bench.registry.session(&bench.config, bench.ctx.database.as_deref()).await.unwrap();
    let node = DbNodeRef {
        kind: DbNodeKind::Table,
        database: bench.ctx.database.clone(),
        schema: schema.map(Into::into),
        name: Some(table.clone()),
    };
    let info = session.children(&DbNodeRef { kind: DbNodeKind::ColumnFolder, ..node.clone() }).await.unwrap();
    let request =
        serde_json::from_value(serde_json::json!({ "node": node, "offset": 0, "limit": 1, "filter": "" })).unwrap();
    let row = session.table_data(&request).await.unwrap().rows.remove(0);
    let mut values: Vec<DbCell> = info
        .iter()
        .zip(row)
        .map(|(c, value)| DbCell {
            column: c.name.clone(),
            value,
            type_name: c.column.as_ref().unwrap().data_type.clone(),
        })
        .collect();
    values[0].value = Some("2".into());
    let edit = DbRowEdit { kind: DbRowEditKind::Insert, values, keys: vec![], document: None };
    let done = session.apply_edits(&node, &[edit]).await.unwrap();
    assert_eq!((done.applied, done.error), (1, None), "{:?}", done.statements);
    let same = info[1..].iter().map(|c| format!("a.{0} = b.{0}", c.name)).collect::<Vec<_>>().join(" AND ");
    let equal = format!("SELECT COUNT(*) FROM {table} a JOIN {table} b ON a.id = 1 AND b.id = 2 WHERE {same}");
    let result = bench.run(DbLane::Work, None, &equal).await;
    assert_eq!(result.results[0].rows[0][0].as_deref(), Some("1"), "{:?}", done.statements);
    bench.run(DbLane::Work, None, &format!("DROP TABLE {table}")).await;
    drop(session);
    bench.registry.close_all().await;
}

#[tokio::test]
async fn sqlite_row_written_back() {
    let file = File::new();
    let columns = "f DATE, h TIMESTAMP, n NUMERIC, b BLOB";
    let values = "'2026-02-28', '2026-02-28 23:59:59.123456', 12345.6789, x'00FF0A27'";
    a_row_written_back_is_the_same(Bench::new(file.config()), columns, values, Some("main")).await;
}

const SQLITE_VALUES: &str = "SELECT NULL AS a, '' AS b, 'NULL' AS c, 0 AS d, 9223372036854775807 AS e, '12345678901234567890.123456789' AS f, 'ñandú 日本 🐘' AS g";

#[tokio::test]
async fn sqlite_consoles_and_grid() {
    let file = File::new();
    consoles_and_grid(Bench::new(file.config()), "BEGIN", "CREATE TABLE {t} (id INTEGER)", true).await;
}

#[tokio::test]
async fn sqlite_cancel() {
    let file = File::new();
    cancel(
        Bench::new(file.config()),
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT COUNT(*) FROM n",
    )
    .await;
}

#[tokio::test]
async fn sqlite_values() {
    let file = File::new();
    values_survive(Bench::new(file.config()), SQLITE_VALUES).await;
}

/// A connection marked read-only refuses writes in the engine itself, whoever asks.
#[tokio::test]
async fn sqlite_read_only() {
    let file = File::new();
    let bench = Bench::new(DbConnectionConfig { read_only: true, ..file.config() });
    for lane in [DbLane::Work, DbLane::Console, DbLane::Ai] {
        let session = bench.registry.session_in(&bench.config, None, lane).await.unwrap();
        let result = session.execute("CREATE TABLE x (a)", &bench.ctx).await;
        assert!(result.map_or(true, |r| r.results[0].error.is_some()));
    }
    // The assistant's session is read-only even where the connection isn't.
    let writable = file.config();
    let refused = bench
        .registry
        .read_for_ai(&writable, None, |s| async move {
            s.execute("CREATE TABLE y (a)", &DbExecContext { database: None, schema: None, max_rows: 0 }).await
        })
        .await;
    assert!(refused.map_or(true, |r| r.results[0].error.is_some()));
}

/// Rows of a whole table reach the file in batches, and a cancelled export stops the reader.
#[tokio::test]
async fn sqlite_whole_export() {
    let file = File::new();
    let bench = Bench::new(file.config());
    let rows = 120_000;
    bench.run(DbLane::Work, None, &format!("CREATE TABLE big AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {rows}) SELECT i AS id, 'fila ' || i AS nombre FROM n")).await;
    let request: DbTableDataRequest = serde_json::from_value(serde_json::json!({
        "node": { "kind": "table", "schema": "main", "name": "big" }, "filter": "", "sort": [], "offset": 0, "limit": 100
    })).unwrap();
    let session = bench.registry.session(&bench.config, None).await.unwrap();
    let mut bytes = Vec::new();
    let mut writer = ExportWriter::new(&mut bytes, ExportFormat::Csv, Box::new(|_| {}));
    session.export_table(&request, &mut writer).await.unwrap();
    assert_eq!(writer.finish().unwrap(), rows);
    assert_eq!(bytes.iter().filter(|b| **b == b'\n').count() as u64, rows + 1);

    struct Full;
    impl export::RowSink for Full {
        fn columns(&mut self, _: &[DbColumn]) -> Result<(), String> {
            Ok(())
        }
        fn row(&mut self, _: &[Option<String>]) -> Result<(), String> {
            Err("disk full".into())
        }
    }
    let failed = tokio::time::timeout(Duration::from_secs(5), session.export_table(&request, &mut Full))
        .await
        .expect("the reader stops with the writer");
    assert_eq!(failed.unwrap_err(), "disk full");
}

/// The figures in `docs/pruebas.md`: a million rows to a file, how much memory that takes, and how
/// long a cancelled query and a cancelled export take to let go. Run it with `--release --nocapture`.
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread")]
#[ignore = "a measurement, not a check: run it in release"]
async fn sqlite_million_rows_measured() {
    fn peak_mib() -> f64 {
        let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
        unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut usage) };
        usage.ru_maxrss as f64 / if cfg!(target_os = "macos") { 1048576.0 } else { 1024.0 }
    }
    const ROWS: u64 = 1_000_000;
    let file = File::new();
    let bench = Bench::new(file.config());
    bench.run(DbLane::Work, None, &format!("CREATE TABLE big AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {ROWS}) SELECT i AS id, 'fila ñ ' || i AS nombre, i * 1.5 AS monto, '2026-01-01' AS fecha FROM n")).await;
    let request: DbTableDataRequest = serde_json::from_value(serde_json::json!({
        "node": { "kind": "table", "schema": "main", "name": "big" }, "filter": "", "sort": [], "offset": 0, "limit": 100
    }))
    .unwrap();
    let session = bench.registry.session(&bench.config, None).await.unwrap();
    for format in [ExportFormat::Csv, ExportFormat::Json] {
        let path = std::env::temp_dir().join(format!("aidb-{}", uuid::Uuid::new_v4().simple()));
        let before = peak_mib();
        let started = std::time::Instant::now();
        let first = std::sync::Arc::new(std::sync::Mutex::new(None));
        let seen = first.clone();
        let out = std::io::BufWriter::new(std::fs::File::create(&path).unwrap());
        let mut writer = ExportWriter::new(
            out,
            format,
            Box::new(move |_| {
                seen.lock().unwrap().get_or_insert(started.elapsed());
            }),
        );
        session.export_table(&request, &mut writer).await.unwrap();
        assert_eq!(writer.finish().unwrap(), ROWS);
        let took = started.elapsed();
        let size = std::fs::metadata(&path).unwrap().len() as f64 / 1048576.0;
        println!(
            "{format:?}: {ROWS} rows, {size:.1} MiB in {took:.2?}; first 2000 rows at {:.2?}; peak memory {before:.1} -> {:.1} MiB",
            first.lock().unwrap().unwrap(),
            peak_mib()
        );
        std::fs::remove_file(path).unwrap();
    }

    let endless = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT COUNT(*) FROM n";
    let run = session.execute(endless, &bench.ctx);
    let work = bench.registry.run("medida", &session, "medida", run);
    let stop = async {
        tokio::time::sleep(Duration::from_millis(500)).await;
        let asked = std::time::Instant::now();
        bench.registry.cancel("medida");
        asked
    };
    let (outcome, asked) = tokio::join!(async { (work.await.is_err(), std::time::Instant::now()) }, stop);
    println!("cancelled: {} in {:.2?}", outcome.0, outcome.1 - asked);
}

macro_rules! server {
    ($name:ident, $var:literal, $body:expr) => {
        #[tokio::test]
        #[ignore = concat!("needs a disposable server in ", $var)]
        async fn $name() {
            let run: fn(Bench) -> std::pin::Pin<Box<dyn Future<Output = ()>>> = $body;
            run(Bench::new(with_driver(from_env($var)).await)).await;
        }
    };
}

const PG_VALUES: &str = "SELECT NULL AS a, '' AS b, 'NULL' AS c, 0 AS d, 9223372036854775807::bigint AS e, 12345678901234567890.123456789::numeric AS f, 'ñandú 日本 🐘' AS g";
const PG_SLOW: &str = "SELECT pg_sleep(60)";
server!(postgres_consoles_and_grid, "DBFLOW_TEST_POSTGRES", |b| Box::pin(consoles_and_grid(
    b,
    "BEGIN",
    "CREATE TABLE {t} (id INTEGER)",
    true
)));
server!(postgres_cancel, "DBFLOW_TEST_POSTGRES", |b| Box::pin(cancel(b, PG_SLOW)));
server!(postgres_values, "DBFLOW_TEST_POSTGRES", |b| Box::pin(values_survive(b, PG_VALUES)));
server!(postgres_row_written_back, "DBFLOW_TEST_POSTGRES", |b| {
    Box::pin(a_row_written_back_is_the_same(
    b,
    "f DATE, h TIMESTAMPTZ, s TIMESTAMP, n NUMERIC(30,10), b BYTEA",
    "'2026-02-28', '2026-02-28 23:59:59.123456-03', '2026-02-28 23:59:59.123456', 12345678901234567890.0123456789, '\\x00FF0A27'",
    Some("public")
))
});
server!(postgres_cut, "DBFLOW_TEST_POSTGRES", |b| Box::pin(cut_during_a_write(
    b,
    "CREATE TABLE {t} (id INTEGER)",
    "SELECT pg_backend_pid()",
    "INSERT INTO {t} SELECT 1 FROM pg_sleep(5)",
    "SELECT pg_terminate_backend({id})"
)));

const MYSQL_VALUES: &str = "SELECT NULL AS a, '' AS b, 'NULL' AS c, 0 AS d, 9223372036854775807 AS e, CAST('12345678901234567890.123456789' AS DECIMAL(38,9)) AS f, 'ñandú 日本 🐘' AS g";
server!(mysql_consoles_and_grid, "DBFLOW_TEST_MYSQL_JSON", |b| Box::pin(consoles_and_grid(
    b,
    "START TRANSACTION",
    "CREATE TABLE {t} (id INTEGER)",
    true
)));
server!(mysql_cancel, "DBFLOW_TEST_MYSQL_JSON", |b| Box::pin(cancel(b, "SELECT SLEEP(60)")));
server!(mysql_values, "DBFLOW_TEST_MYSQL_JSON", |b| Box::pin(values_survive(b, MYSQL_VALUES)));
server!(mysql_row_written_back, "DBFLOW_TEST_MYSQL_JSON", |b| Box::pin(a_row_written_back_is_the_same(
    b,
    "f DATE, h DATETIME(6), n DECIMAL(30,10), b VARBINARY(20)",
    "'2026-02-28', '2026-02-28 23:59:59.123456', 12345678901234567890.0123456789, x'00FF0A27'",
    None
)));
server!(mysql_cut, "DBFLOW_TEST_MYSQL_JSON", |b| Box::pin(cut_during_a_write(
    b,
    "CREATE TABLE {t} (id INTEGER)",
    "SELECT CONNECTION_ID()",
    "INSERT INTO {t} SELECT SLEEP(5)",
    "KILL {id}"
)));

const MSSQL_VALUES: &str = "SELECT NULL AS a, '' AS b, 'NULL' AS c, 0 AS d, CAST(9223372036854775807 AS BIGINT) AS e, CAST('12345678901234567890.123456789' AS DECIMAL(38,9)) AS f, N'ñandú 日本 🐘' AS g";
server!(mssql_consoles_and_grid, "DBFLOW_TEST_MSSQL", |b| Box::pin(consoles_and_grid(
    b,
    "BEGIN TRANSACTION",
    "CREATE TABLE {t} (id INTEGER)",
    false
)));
server!(mssql_cancel, "DBFLOW_TEST_MSSQL", |b| Box::pin(cancel(b, "WAITFOR DELAY '00:01:00'")));
server!(mssql_values, "DBFLOW_TEST_MSSQL", |b| Box::pin(values_survive(b, MSSQL_VALUES)));
server!(mssql_row_written_back, "DBFLOW_TEST_MSSQL", |b| Box::pin(a_row_written_back_is_the_same(
    b,
    "f DATE, h DATETIMEOFFSET(7), n DECIMAL(30,10), b VARBINARY(20)",
    "'2026-02-28', '2026-02-28 23:59:59.1234567 -03:00', 12345678901234567890.0123456789, 0x00FF0A27",
    Some("dbo")
)));
server!(mssql_cut, "DBFLOW_TEST_MSSQL", |b| Box::pin(cut_during_a_write(
    b,
    "CREATE TABLE {t} (id INTEGER)",
    "SELECT @@SPID",
    "WAITFOR DELAY '00:00:05'; INSERT INTO {t} VALUES (1)",
    "KILL {id}"
)));

/// A driver of the JDBC catalogue, downloaded and run in the bridge. H2 keeps its database in
/// memory, so it needs a Java runtime and nothing else.
#[tokio::test]
#[ignore = "downloads a Java runtime and H2's driver into DBFLOW_HOME"]
async fn jdbc_h2_through_the_bridge() {
    assert!(std::env::var_os(crate::paths::HOME_VAR).is_some(), "set DBFLOW_HOME to a throwaway folder");
    drivers::download(None, "h2").await.unwrap();
    // The installed app's own folder when it is given: the JAR that shipped, not the one just built.
    let resources = std::env::var_os("DBFLOW_TEST_RESOURCES")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"));
    assert!(resources.join("jdbc/dbflow-jdbc-bridge.jar").is_file(), "no bridge in {}", resources.display());
    crate::paths::set_resource_dir(&resources);
    let config = config(
        serde_json::json!({ "kind": "jdbc", "driver_id": "h2", "url": "jdbc:h2:mem:aidb;DB_CLOSE_DELAY=-1", "user": "sa" }),
    );
    consoles_and_grid(Bench::new(config.clone()), "BEGIN", "CREATE TABLE {t} (id INTEGER)", true).await;
}

/// What the explorer, the grid, the editor and the CSV import do to one engine, end to end.
struct Dialect {
    schema: fn(&DbConnectionConfig) -> Option<String>,
    parent: &'static str,
    child: &'static str,
    text: &'static str,
    /// Whether the engine tells `''` from NULL. Oracle doesn't.
    empty_text: bool,
}

async fn journey(bench: Bench, d: Dialect) {
    let tag = uuid::Uuid::new_v4().simple().to_string()[..8].to_string();
    let (parent, child) = (format!("cli_{tag}"), format!("ped_{tag}"));
    let fill = |sql: &str| sql.replace("{p}", &parent).replace("{c}", &child);
    bench.run(DbLane::Work, None, &fill(d.parent)).await;
    bench.run(DbLane::Work, None, &fill(d.child)).await;
    let session = bench.registry.session(&bench.config, bench.ctx.database.as_deref()).await.unwrap();
    let schema = (d.schema)(&bench.config);
    let node = |kind, name: Option<&str>| DbNodeRef {
        kind,
        database: bench.ctx.database.clone(),
        schema: schema.clone(),
        name: name.map(Into::into),
    };

    // Names come back in the engine's own case, and that is the name everything else is asked by.
    let tables = session.children(&node(DbNodeKind::TableFolder, None)).await.unwrap();
    let find = |name: &str| {
        tables
            .iter()
            .find(|n| n.name.eq_ignore_ascii_case(name))
            .unwrap_or_else(|| panic!("{name} is not in the tree"))
            .name
            .clone()
    };
    let (parent, child) = (find(&parent), find(&child));
    let (clients, orders) = (node(DbNodeKind::Table, Some(&parent)), node(DbNodeKind::Table, Some(&child)));
    let columns = session.children(&DbNodeRef { kind: DbNodeKind::ColumnFolder, ..clients.clone() }).await.unwrap();
    assert_eq!(columns.len(), 3);
    assert!(columns[0].column.as_ref().unwrap().primary_key);
    let (id, name, note) = (&columns[0].name, &columns[1].name, &columns[2].name);
    let keys = session.foreign_keys(&orders).await.unwrap();
    assert!(keys[0].ref_table.eq_ignore_ascii_case(&parent), "{keys:?}");
    let diagram = session.schema_diagram(&node(DbNodeKind::Schema, None), &DiagramFilter::default()).await.unwrap();
    assert!(diagram.edges.iter().any(|e| e.from_table == child), "the diagram draws the key");
    let ddl = session.object_ddl(&clients).await.unwrap();
    assert!(ddl.to_lowercase().contains(&parent.to_lowercase()), "{ddl}");

    // Staged edits: the preview is what runs; NULL, '' and the text NULL stay three things.
    let cell = |column: &str, value: Option<&str>, type_name: &str| DbCell {
        column: column.into(),
        value: value.map(Into::into),
        type_name: type_name.into(),
    };
    let hostile = "O'Brien \\ \"x\"; DROP TABLE y -- ñ 日本";
    let insert = |key: &str, a: &str, b: Option<&str>| DbRowEdit {
        kind: DbRowEditKind::Insert,
        values: vec![cell(id, Some(key), "int"), cell(name, Some(a), d.text), cell(note, b, d.text)],
        keys: vec![],
        document: None,
    };
    let edits = [insert("1", hostile, None), insert("2", "NULL", Some("")), insert("3", "tres", Some("NULL"))];
    let preview = session.edit_statements(&clients, &edits).await.unwrap();
    let done = session.apply_edits(&clients, &edits).await.unwrap();
    assert_eq!((done.applied, done.error.as_deref()), (3, None), "{:?}", done.statements);
    assert_eq!(done.statements, preview);
    let request = |filter: &str, desc: bool| -> DbTableDataRequest {
        serde_json::from_value(serde_json::json!({ "node": clients, "offset": 0, "limit": 2, "filter": filter, "sort": [{ "column": id, "descending": desc }] })).unwrap()
    };
    let page = session.table_data(&request("", false)).await.unwrap();
    let empty = d.empty_text.then_some("");
    let row = |r: &Vec<Option<String>>| r.iter().take(3).map(|v| v.as_deref().map(str::to_string)).collect::<Vec<_>>();
    assert_eq!(row(&page.rows[0]), vec![Some("1".into()), Some(hostile.into()), None]);
    assert_eq!(row(&page.rows[1]), vec![Some("2".into()), Some("NULL".into()), empty.map(Into::into)]);
    let last = session.table_data(&request(&format!("{id} > 1"), true)).await.unwrap();
    assert_eq!(last.rows[0][0].as_deref(), Some("3"));
    assert_eq!(session.row_count(&clients, &format!("{id} > 1"), &DbQueryOptions::default()).await.unwrap(), 2);

    // A change to a row that is no longer there takes the whole batch back with it.
    let update = |key: &str, value: &str| DbRowEdit {
        kind: DbRowEditKind::Update,
        values: vec![cell(name, Some(value), d.text)],
        keys: vec![cell(id, Some(key), "int")],
        document: None,
    };
    let refused = session.apply_edits(&clients, &[update("3", "cambiada"), update("99", "nadie")]).await;
    assert!(refused.as_ref().map_or(true, |r| r.error.is_some()), "{refused:?}");
    let same = session.table_data(&request(&format!("{id} = 3"), false)).await.unwrap();
    assert_eq!(same.rows[0][1].as_deref(), Some("tres"), "the batch was rolled back");

    // CSV: one bad row and nothing goes in; skipping errors, the good ones stay.
    let file = File::new();
    let csv = file.0.join("importar ñ.csv");
    std::fs::write(&csv, "id,nombre,nota\n10,diez,\n11,\"once, con coma\",\"\"\n10,repetida,\n12,doce,ñ\n").unwrap();
    let mut import: csv_import::ImportRequest = serde_json::from_value(serde_json::json!({
        "node": clients, "path": csv, "delimiter": ",", "has_header": true, "mapping": [id, name, note], "types": ["int", d.text, d.text]
    })).unwrap();
    let dialect = session.dialect().unwrap();
    let count = |filter: String| {
        let (session, clients) = (&session, &clients);
        async move { session.row_count(clients, &filter, &DbQueryOptions::default()).await.unwrap() }
    };
    let failed = csv_import::run(&session, dialect, &import, &mut |_| {}).await.unwrap();
    assert!(!failed.committed && failed.failures[0].line == 4, "{failed:?}");
    assert_eq!(count(format!("{id} >= 10")).await, 0);
    import.skip_errors = true;
    let kept = csv_import::run(&session, dialect, &import, &mut |_| {}).await.unwrap();
    assert!(kept.committed && kept.inserted == 3, "{kept:?}");
    assert_eq!(count(format!("{id} >= 10")).await, 3);

    let delete = DbRowEdit {
        kind: DbRowEditKind::Delete,
        values: vec![],
        keys: vec![cell(id, Some("10"), "int")],
        document: None,
    };
    assert_eq!(session.apply_edits(&clients, &[delete]).await.unwrap().applied, 1);

    // Read-only: the same connection, marked, writes nothing by any route.
    let locked = Bench {
        config: DbConnectionConfig { read_only: true, id: format!("ro-{tag}"), ..bench.config.clone() },
        registry: DbRegistry::default(),
        ctx: bench.ctx.clone(),
    };
    let guarded = locked.registry.session(&locked.config, locked.ctx.database.as_deref()).await.unwrap();
    for sql in [format!("DELETE FROM {child}"), format!("DROP TABLE {child}")] {
        let answer = guarded.execute(&sql, &locked.ctx).await;
        assert!(
            answer.map_or(true, |r| r.results.iter().any(|one| one.error.is_some())),
            "{sql} ran on a read-only connection"
        );
    }
    assert!(guarded.apply_edits(&clients, &[update("1", "no")]).await.map_or(true, |r| r.error.is_some()));
    drop(guarded);
    locked.registry.close_all().await;

    // The row that was edited stays where it was on the page.
    let first = |page: DbStatementResult| page.rows[0][0].clone();
    let before = first(session.table_data(&request("", false)).await.unwrap()).unwrap();
    assert_eq!(session.apply_edits(&clients, &[update(&before, "movida")]).await.unwrap().applied, 1);
    assert_eq!(first(session.table_data(&unsorted(&clients)).await.unwrap()), Some(before), "the edited row moved");

    // The definition shown is one the server takes back.
    let (parent_ddl, child_ddl) =
        (session.object_ddl(&clients).await.unwrap(), session.object_ddl(&orders).await.unwrap());
    let drop_both = [format!("DROP TABLE {child}"), format!("DROP TABLE {parent}")];
    for sql in drop_both.iter().chain([&parent_ddl, &child_ddl]).chain(&drop_both) {
        bench.run(DbLane::Work, None, sql).await;
    }
    drop(session);
    bench.registry.close_all().await;
}

fn unsorted(node: &DbNodeRef) -> DbTableDataRequest {
    serde_json::from_value(serde_json::json!({ "node": node, "offset": 0, "limit": 10, "filter": "" })).unwrap()
}

/// What a Postgres table can have that the journey's don't: columns the server fills, a key in another
/// order than the columns, partitions, a constraint with its own index.
async fn postgres_definitions(bench: Bench) {
    let schema = format!("def_{}", &uuid::Uuid::new_v4().simple().to_string()[..8]);
    let sql = "CREATE SCHEMA {s};
        CREATE TABLE {s}.a (b INT, id BIGINT GENERATED ALWAYS AS IDENTITY, n INT GENERATED BY DEFAULT AS IDENTITY,
          t TEXT NOT NULL DEFAULT 'x', doble INT GENERATED ALWAYS AS (b * 2) STORED, CHECK (b > 0), UNIQUE (t), PRIMARY KEY (id, b));
        CREATE INDEX a_t ON {s}.a (lower(t));
        CREATE TABLE {s}.p (id INT, cuando DATE, PRIMARY KEY (cuando, id)) PARTITION BY RANGE (cuando);
        CREATE MATERIALIZED VIEW {s}.m AS SELECT t FROM {s}.a;
        CREATE UNIQUE INDEX m_t ON {s}.m (t);
        CREATE PROCEDURE {s}.nada() LANGUAGE sql AS 'SELECT 1';"
        .replace("{s}", &schema);
    bench.run(DbLane::Work, None, &sql).await;
    let session = bench.registry.session(&bench.config, bench.ctx.database.as_deref()).await.unwrap();
    let node = |kind, name: &str| DbNodeRef {
        kind,
        database: bench.ctx.database.clone(),
        schema: Some(schema.clone()),
        name: Some(name.into()),
    };
    let named = [(DbNodeKind::Table, "a"), (DbNodeKind::Table, "p"), (DbNodeKind::View, "m")];
    let mut definitions = Vec::new();
    for (kind, name) in named {
        definitions.push(session.object_ddl(&node(kind, name)).await.unwrap());
    }
    // The tree says how many rows each table has: nothing in an empty one, and in a partitioned one
    // what its partitions hold.
    bench
        .run(
            DbLane::Work,
            None,
            &format!(
                "CREATE TABLE {schema}.p_1 PARTITION OF {schema}.p FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
                 CREATE TABLE {schema}.p_2 PARTITION OF {schema}.p DEFAULT;
                 INSERT INTO {schema}.p SELECT n, '2026-05-01' FROM generate_series(1, 30) n; ANALYZE {schema}.p;"
            ),
        )
        .await;
    let tables = session.children(&node(DbNodeKind::TableFolder, "")).await.unwrap();
    let said: Vec<_> = tables.iter().map(|t| (t.name.as_str(), t.detail.as_str())).collect();
    assert_eq!(said, [("a", "~0 rows"), ("p", "~30 rows"), ("p_1", "~30 rows"), ("p_2", "~0 rows")]);
    let routines = session.children(&node(DbNodeKind::RoutineFolder, "")).await.unwrap();
    assert_eq!(routines[0].detail, "", "a procedure gives nothing back");
    let keys = session.children(&node(DbNodeKind::KeyFolder, "a")).await.unwrap();
    assert_eq!(keys.len(), 3, "{keys:?}");
    let wrong = DbTableDataRequest { filter: "inexistente = 1".into(), ..unsorted(&node(DbNodeKind::Table, "a")) };
    assert_eq!(session.table_data(&wrong).await.unwrap_err(), "column \"inexistente\" does not exist");

    bench.run(DbLane::Work, None, &format!("DROP SCHEMA {schema} CASCADE; CREATE SCHEMA {schema}")).await;
    for ddl in &definitions {
        bench.run(DbLane::Work, None, ddl).await;
    }
    for ((kind, name), before) in named.into_iter().zip(&definitions) {
        assert_eq!(&session.object_ddl(&node(kind, name)).await.unwrap(), before);
    }
    bench.run(DbLane::Work, None, &format!("DROP SCHEMA {schema} CASCADE")).await;
    drop(session);
    bench.registry.close_all().await;
}
server!(postgres_definitions_run_back, "DBFLOW_TEST_POSTGRES", |b| Box::pin(postgres_definitions(b)));

const PARENT: &str = "CREATE TABLE {p} (id INT NOT NULL PRIMARY KEY, nombre VARCHAR(80) NOT NULL, nota VARCHAR(80))";
const CHILD: &str =
    "CREATE TABLE {c} (id INT NOT NULL PRIMARY KEY, cliente INT, FOREIGN KEY (cliente) REFERENCES {p}(id))";

fn dialect(schema: fn(&DbConnectionConfig) -> Option<String>) -> Dialect {
    Dialect { schema, parent: PARENT, child: CHILD, text: "varchar(80)", empty_text: true }
}

#[tokio::test]
async fn sqlite_journey() {
    let file = File::new();
    journey(Bench::new(file.config()), dialect(|_| Some("main".into()))).await;
}
server!(postgres_journey, "DBFLOW_TEST_POSTGRES", |b| Box::pin(journey(b, dialect(|_| Some("public".into())))));
server!(mysql_journey, "DBFLOW_TEST_MYSQL_JSON", |b| Box::pin(journey(b, dialect(|c| Some(c.database.clone())))));
server!(mariadb_journey, "DBFLOW_TEST_MARIADB", |b| Box::pin(journey(b, dialect(|c| Some(c.database.clone())))));
server!(mariadb_consoles_and_grid, "DBFLOW_TEST_MARIADB", |b| Box::pin(consoles_and_grid(
    b,
    "START TRANSACTION",
    "CREATE TABLE {t} (id INTEGER)",
    true
)));
server!(mariadb_cancel, "DBFLOW_TEST_MARIADB", |b| Box::pin(cancel(b, "SELECT BENCHMARK(100000000000, MD5('a'))")));
server!(mariadb_values, "DBFLOW_TEST_MARIADB", |b| Box::pin(values_survive(b, MYSQL_VALUES)));
server!(mssql_journey, "DBFLOW_TEST_MSSQL", |b| Box::pin(journey(
    b,
    Dialect {
        parent: "CREATE TABLE {p} (id INT NOT NULL PRIMARY KEY, nombre NVARCHAR(80) NOT NULL, nota NVARCHAR(80))",
        text: "nvarchar(80)",
        ..dialect(|_| Some("dbo".into()))
    }
)));
server!(oracle_journey, "DBFLOW_TEST_ORACLE_JSON", |b| {
    Box::pin(journey(b, Dialect {
    parent: "CREATE TABLE {p} (id NUMBER(10) NOT NULL PRIMARY KEY, nombre VARCHAR2(80 CHAR) NOT NULL, nota VARCHAR2(80 CHAR))",
    child: "CREATE TABLE {c} (id NUMBER(10) NOT NULL PRIMARY KEY, cliente NUMBER(10) REFERENCES {p}(id))",
    text: "VARCHAR2",
    empty_text: false,
    ..dialect(|c| Some(c.user.to_uppercase()))
}))
});
server!(iris_journey, "DBFLOW_TEST_IRIS", |b| Box::pin(journey(b, dialect(|_| Some("SQLUser".into())))));
server!(iris_consoles_and_grid, "DBFLOW_TEST_IRIS", |b| Box::pin(consoles_and_grid(
    b,
    "START TRANSACTION",
    "CREATE TABLE {t} (id INTEGER)",
    false
)));

/// A dump with the engine's own tools, restored into another disposable database (`…_copia`).
async fn backup_and_restore(bench: Bench, create_copy: &str) {
    let table = format!("aidb_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    bench.run(DbLane::Work, None, &format!("CREATE TABLE {table} (id INTEGER, nombre VARCHAR(40))")).await;
    bench.run(DbLane::Work, None, &format!("INSERT INTO {table} VALUES (1, 'ñandú'), (2, NULL)")).await;
    let copy = format!("{}_copia_{}", bench.config.database, &table[5..]);
    bench.run(DbLane::Work, None, &create_copy.replace("{d}", &copy)).await;
    let file = File::new();
    let lines = std::sync::Mutex::new(Vec::new());
    let log = |line: String| lines.lock().unwrap().push(line);
    for (name, format) in [("a.sql", backup::PgFormat::Plain), ("b.dump", backup::PgFormat::Custom)] {
        if name == "b.dump" && bench.config.kind != DbKind::Postgres {
            continue;
        }
        let path = file.0.join(name).to_string_lossy().into_owned();
        backup::backup(&bench.config, bench.ctx.database.as_deref(), &path, format, "copia", &log).await.unwrap();
        let target = DbConnectionConfig { database: copy.clone(), ..bench.config.clone() };
        backup::restore(&target, Some(&copy), &path, "vuelta", &log).await.unwrap();
        let other = Bench::new(DbConnectionConfig { id: format!("copia-{name}"), ..target });
        assert_eq!(other.count(DbLane::Work, None, &table).await, 2);
        other.registry.close_all().await;
        // Whole, not just the table: whatever else the database held was copied too.
        bench.run(DbLane::Work, None, &format!("DROP DATABASE {copy}")).await;
        bench.run(DbLane::Work, None, &create_copy.replace("{d}", &copy)).await;
    }
    assert!(
        !lines.lock().unwrap().iter().any(|line| line.contains(&bench.config.password)),
        "the password reached the log"
    );
    bench.run(DbLane::Work, None, &format!("DROP TABLE {table}")).await;
    bench.run(DbLane::Work, None, &format!("DROP DATABASE {copy}")).await;
    bench.registry.close_all().await;
}
server!(postgres_backup, "DBFLOW_TEST_POSTGRES", |b| Box::pin(backup_and_restore(b, "CREATE DATABASE {d}")));
server!(mysql_backup, "DBFLOW_TEST_MYSQL_JSON", |b| Box::pin(backup_and_restore(b, "CREATE DATABASE {d}")));

/// MongoDB: a shell statement, the tree, the grid, a replaced document and a cancelled read.
async fn mongo(bench: Bench) {
    let name = format!("aidb_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    bench.run(DbLane::Work, None, &format!("db.{name}.insertMany([{{ _id: 1, n: NumberLong('9223372036854775807'), t: 'ñ', vacio: '', nulo: null }}, {{ _id: 2, n: 5, dentro: {{ a: [1, 2] }} }}])")).await;
    let session = bench.registry.session(&bench.config, bench.ctx.database.as_deref()).await.unwrap();
    let node = DbNodeRef {
        kind: DbNodeKind::Collection,
        database: bench.ctx.database.clone(),
        schema: None,
        name: Some(name.clone()),
    };
    let folder = DbNodeRef { kind: DbNodeKind::Database, name: None, ..node.clone() };
    let mut found = session.children(&folder).await.unwrap();
    if !found.iter().any(|n| n.name == name) {
        found = session.children(&DbNodeRef { kind: DbNodeKind::TableFolder, ..folder.clone() }).await.unwrap();
    }
    assert!(found.iter().any(|n| n.name == name), "{found:?}");
    let request: DbTableDataRequest = serde_json::from_value(
        serde_json::json!({ "node": node, "offset": 0, "limit": 10, "filter": "{ _id: 1 }", "sort": [] }),
    )
    .unwrap();
    let page = session.table_data(&request).await.unwrap();
    assert_eq!(page.rows.len(), 1);
    assert!(format!("{:?}", page.rows[0]).contains("9223372036854775807"), "{:?}", page.rows);
    let edit = DbRowEdit {
        kind: DbRowEditKind::Update,
        values: vec![],
        keys: vec![DbCell { column: "_id".into(), value: Some("2".into()), type_name: "int".into() }],
        document: Some("{ _id: 2, n: 6 }".into()),
    };
    let done = session.apply_edits(&node, &[edit]).await.unwrap();
    assert_eq!((done.applied, done.error), (1, None));
    let back = bench.run(DbLane::Console, None, &format!("db.{name}.find({{ dentro: {{ $exists: true }} }})")).await;
    assert!(back.results[0].rows.is_empty(), "the document was replaced, not merged");
    let locked = DbConnectionConfig { read_only: true, id: "ro".into(), ..bench.config.clone() };
    let guarded = bench.registry.session(&locked, bench.ctx.database.as_deref()).await.unwrap();
    for text in [format!("db.{name}.deleteMany({{}})"), format!("db.{name}.aggregate([{{ $out: 'otra' }}])")] {
        assert!(
            guarded.execute(&text, &bench.ctx).await.map_or(true, |r| r.results.iter().any(|one| one.error.is_some())),
            "{text}"
        );
    }
    drop(guarded);
    bench.run(DbLane::Work, None, &format!("db.{name}.drop()")).await;
    drop(session);
    bench.registry.close_all().await;
}
server!(mongodb_journey, "DBFLOW_TEST_MONGODB", |b| Box::pin(mongo(b)));

/// Redis: commands, a key as rows, one element edited, and a read-only connection.
async fn redis(bench: Bench) {
    let key = format!("aidb:{}", uuid::Uuid::new_v4().simple());
    bench.run(DbLane::Work, None, &format!("HSET {key} uno 1 dos \"ñ con espacio\"\nEXPIRE {key} 600")).await;
    let read = bench.run(DbLane::Console, None, &format!("HGETALL {key}")).await;
    assert!(format!("{:?}", read.results[0]).contains("ñ con espacio"), "{:?}", read.results[0]);
    let locked = DbConnectionConfig { read_only: true, id: "ro".into(), ..bench.config.clone() };
    let guarded = bench.registry.session(&locked, bench.ctx.database.as_deref()).await.unwrap();
    for text in
        [format!("DEL {key}"), "FLUSHALL".to_string(), format!("EVAL \"return redis.call('DEL', KEYS[1])\" 1 {key}")]
    {
        assert!(
            guarded.execute(&text, &bench.ctx).await.map_or(true, |r| r.results.iter().any(|one| one.error.is_some())),
            "{text}"
        );
    }
    drop(guarded);
    let left = bench.run(DbLane::Console, None, &format!("EXISTS {key}")).await;
    assert_eq!(left.results[0].rows[0].last().unwrap().as_deref(), Some("1"));
    bench.run(DbLane::Work, None, &format!("DEL {key}")).await;
    bench.registry.close_all().await;
}
server!(redis_journey, "DBFLOW_TEST_REDIS", |b| Box::pin(redis(b)));
