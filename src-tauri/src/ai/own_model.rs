//! The app's own local models: small ones, run by llama.cpp's `llama-server`.
//!
//! None of it comes with the app. Both the program and the weights are downloaded when the user asks for
//! a model, from addresses pinned here, and only kept if their SHA-256 is the one written here. After that
//! nothing leaves the computer: the program listens on a loopback port of its own, behind a key made up at
//! each start, and it only runs while it is being asked something and for a few minutes after.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::io::AsyncBufReadExt;
use tokio_util::sync::CancellationToken;

use super::cli::Leash;
use crate::download::{fetch, FetchError};

/// What a model may read and write in one go, in tokens.
const CONTEXT: usize = 16_384;
/// How much of a schema fits in that beside the rest of a question, at some three characters a token.
pub const SCHEMA_CHARS: usize = 16_000;
/// How many earlier turns do.
pub const HISTORY_TURNS: usize = 4;
/// The longest answer. A small model that starts repeating itself would go on until its context is full.
pub const MAX_ANSWER: usize = 2_048;
/// With nobody asking, it gives its memory back.
const IDLE: Duration = Duration::from_secs(300);
/// The first start reads the whole model from the disk.
const START: Duration = Duration::from_secs(120);

/// What one is chosen for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Note {
    Recommended,
    /// Smaller, and it shows.
    Light,
    /// Trained on code above all.
    Code,
    Alternative,
}

struct Weights {
    id: &'static str,
    name: &'static str,
    note: Note,
    /// In use, with a question loaded, in MB.
    memory: u32,
    /// Repository, revision and file on Hugging Face. The revision, so that the file cannot change.
    at: (&'static str, &'static str, &'static str),
    size: u64,
    sha256: &'static str,
}

/// Small ones, all under a licence that lets anybody use them (Apache 2.0).
const WEIGHTS: [Weights; 4] = [
    Weights {
        id: "qwen3.5-4b",
        name: "Qwen3.5 4B",
        note: Note::Recommended,
        memory: 3_500,
        at: ("unsloth/Qwen3.5-4B-GGUF", "e87f176479d0855a907a41277aca2f8ee7a09523", "Qwen3.5-4B-Q4_K_M.gguf"),
        size: 2_740_937_888,
        sha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
    },
    Weights {
        id: "qwen3.5-2b",
        name: "Qwen3.5 2B",
        note: Note::Light,
        memory: 1_600,
        at: ("unsloth/Qwen3.5-2B-GGUF", "f6d5376be1edb4d416d56da11e5397a961aca8ae", "Qwen3.5-2B-Q4_K_M.gguf"),
        size: 1_280_835_840,
        sha256: "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
    },
    Weights {
        id: "qwen2.5-coder-1.5b",
        name: "Qwen2.5 Coder 1.5B",
        note: Note::Code,
        memory: 1_800,
        at: (
            "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF",
            "f86cb2c1fa58255f8052cc32aeede1b7482d4361",
            "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
        ),
        size: 1_117_320_768,
        sha256: "cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046",
    },
    Weights {
        id: "gemma-4-e2b",
        name: "Gemma 4 E2B",
        note: Note::Alternative,
        memory: 3_400,
        at: ("unsloth/gemma-4-E2B-it-GGUF", "0314792d7f1f7e229411f620751375812bb9faf2", "gemma-4-E2B-it-Q4_K_M.gguf"),
        size: 3_106_738_272,
        sha256: "740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8",
    },
];

fn weights(id: &str) -> Result<&'static Weights, String> {
    WEIGHTS.iter().find(|one| one.id == id).ok_or_else(|| format!("`{id}` is not a model this app offers."))
}

/// llama.cpp's build for this computer: its tag, its file, its size and its hash. Those with Vulkan use any
/// graphics card and do without one; Intel Macs stay on the last build made for them.
fn build() -> Option<(&'static str, &'static str, u64, &'static str)> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Some((
            "b13368",
            "macos-arm64.tar.gz",
            17_629_551,
            "615d610946ca893197d29d6fe4fced29db4a65aafc06c6883617902cdf8b066c",
        )),
        ("macos", "x86_64") => Some((
            "b13120",
            "macos-x64.tar.gz",
            12_838_584,
            "adeea46d14e075fd06914ab358469e04841064d0aba2440dbe222dd882a0c52c",
        )),
        ("windows", "x86_64") => Some((
            "b13368",
            "win-vulkan-x64.zip",
            30_696_248,
            "77549767d85ad0fa04d8c5823394baad7b24ee032e2f444b065c65d51e125a07",
        )),
        ("windows", "aarch64") => Some((
            "b13368",
            "win-vulkan-arm64.zip",
            18_888_251,
            "2ec662c8493b390b331fd7ac5162a7841f8c41555422f30767326817c0947400",
        )),
        ("linux", "x86_64") => Some((
            "b13368",
            "ubuntu-vulkan-x64.tar.gz",
            29_003_767,
            "cf3808175fe69d93f2b5283a9585638603cb61a7b4e6bb7e03fc2f8994ebddd5",
        )),
        ("linux", "aarch64") => Some((
            "b13368",
            "ubuntu-vulkan-arm64.tar.gz",
            24_392_530,
            "fc115b1915440b027e787cbeb323afca71c79f461ac3e264f0df744b0c4f31be",
        )),
        _ => None,
    }
}

const NO_BUILD: &str = "llama.cpp has no build for this computer.";

// ---------- on the disk ----------

fn home() -> PathBuf {
    crate::paths::state_dir().join("models")
}

fn file_of(one: &Weights) -> PathBuf {
    home().join(one.at.2)
}

fn engine_home() -> Option<PathBuf> {
    Some(home().join(format!("llama.cpp-{}", build()?.0)))
}

/// The program, wherever its archive keeps it: at the top in Windows', one folder down in the others.
fn program_in(folder: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
    let inside = std::fs::read_dir(folder).ok()?.flatten().map(|entry| entry.path().join(name));
    std::iter::once(folder.join(name)).chain(inside).find(|path| path.is_file())
}

/// A file only gets its name once it has been checked, so being there with its size is being whole.
fn installed(one: &Weights) -> bool {
    std::fs::metadata(file_of(one)).is_ok_and(|file| file.len() == one.size)
}

/// Whether a model can answer: it and the program that runs it are here.
pub fn ready(id: &str) -> bool {
    weights(id).is_ok_and(installed) && engine_home().is_some_and(|home| program_in(&home).is_some())
}

/// The ones that are here.
pub fn here() -> Vec<super::Model> {
    WEIGHTS
        .iter()
        .filter(|one| installed(one))
        .map(|one| super::Model { id: one.id.into(), name: one.name.into() })
        .collect()
}

// ---------- what the window is told ----------

#[derive(Debug, Clone, Serialize)]
pub struct Offered {
    id: &'static str,
    name: &'static str,
    note: Note,
    /// What downloading it takes now: the program too, while it is not here.
    bytes: u64,
    memory: u32,
    installed: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    id: &'static str,
    done: u64,
    total: u64,
    /// All here, being checked.
    checking: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Status {
    /// Empty where llama.cpp has no build.
    models: Vec<Offered>,
    download: Option<Progress>,
}

struct Download {
    progress: Progress,
    cancel: CancellationToken,
}

static DOWNLOAD: Mutex<Option<Download>> = Mutex::new(None);

fn downloading() -> MutexGuard<'static, Option<Download>> {
    DOWNLOAD.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// What the program adds to a download: nothing once it is here.
fn engine_bytes() -> u64 {
    match (engine_home(), build()) {
        (Some(home), Some((_, _, size, _))) if program_in(&home).is_none() => size,
        _ => 0,
    }
}

pub fn status() -> Status {
    let engine = engine_bytes();
    let offered = |one: &Weights| Offered {
        id: one.id,
        name: one.name,
        note: one.note,
        bytes: one.size + engine,
        memory: one.memory,
        installed: installed(one),
    };
    let models = if build().is_some() { WEIGHTS.iter().map(offered).collect() } else { Vec::new() };
    Status { models, download: downloading().as_ref().map(|one| one.progress.clone()) }
}

// ---------- downloading ----------

/// Brings a model, and the program that runs it if it is not here. `tell` hears how it goes. Stopped, what
/// has come so far stays, to go on from there.
pub async fn bring(id: &str, tell: impl Fn(Progress) + Send + Sync) -> Result<(), String> {
    let one = weights(id)?;
    let (tag, file, engine_size, engine_sha) = build().ok_or(NO_BUILD)?;
    let engine_home = engine_home().ok_or(NO_BUILD)?;
    let cancel = CancellationToken::new();
    let before = engine_bytes();
    let total = one.size + before;
    {
        let mut slot = downloading();
        if slot.is_some() {
            return Err("Another model is being downloaded.".into());
        }
        *slot = Some(Download {
            progress: Progress { id: one.id, done: 0, total, checking: false },
            cancel: cancel.clone(),
        });
    }
    struct Over;
    impl Drop for Over {
        fn drop(&mut self) {
            *downloading() = None;
        }
    }
    let _over = Over;
    let say = |done: u64, checking: bool| {
        let progress = Progress { id: one.id, done, total, checking };
        if let Some(slot) = downloading().as_mut() {
            slot.progress = progress.clone();
        }
        tell(progress);
    };
    say(0, false);
    let failed = |error: FetchError| match error {
        FetchError::Cancelled => super::CANCELLED.to_string(),
        FetchError::Failed(why) => why,
    };

    if before > 0 {
        let url = format!("https://github.com/ggml-org/llama.cpp/releases/download/{tag}/llama-{tag}-bin-{file}");
        let archive = home().join(format!("llama-{tag}-{file}"));
        fetch(&url, engine_size, engine_sha, &archive, &cancel, |done, _| say(done, false)).await.map_err(failed)?;
        tokio::task::spawn_blocking(move || unpack(&archive, &engine_home)).await.map_err(|e| e.to_string())??;
    }
    let (repo, revision, file) = one.at;
    let url = format!("https://huggingface.co/{repo}/resolve/{revision}/{file}");
    fetch(&url, one.size, one.sha256, &file_of(one), &cancel, |done, _| say(before + done, done == one.size))
        .await
        .map_err(failed)
}

pub fn stop_bringing() {
    if let Some(one) = downloading().as_ref() {
        one.cancel.cancel();
    }
}

fn unpack(archive: &Path, to: &Path) -> Result<(), String> {
    let fail = |e: String| format!("llama.cpp could not be unpacked: {e}");
    let half = PathBuf::from(format!("{}.half", to.display()));
    let _ = std::fs::remove_dir_all(&half);
    std::fs::create_dir_all(&half).map_err(|e| fail(e.to_string()))?;
    crate::datasource::drivers::extract(archive, &half).map_err(fail)?;
    if program_in(&half).is_none() {
        return Err(fail("the program is not in it".into()));
    }
    // The builds of earlier versions of the app, which nothing runs any more.
    for entry in std::fs::read_dir(home()).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with("llama.cpp-") && entry.path() != half {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
    std::fs::rename(&half, to).map_err(|e| fail(e.to_string()))?;
    let _ = std::fs::remove_file(archive);
    Ok(())
}

/// Deletes a model, and with the last one everything else.
pub async fn remove(id: &str) -> Result<(), String> {
    let one = weights(id)?;
    if downloading().as_ref().is_some_and(|slot| slot.progress.id == one.id) {
        return Err("Another model is being downloaded.".into());
    }
    let mut running = RUNNING.lock().await;
    if running.as_ref().is_some_and(|now| now.id == one.id) {
        end(running.take()).await;
    }
    let file = file_of(one);
    let _ = std::fs::remove_file(format!("{}.part", file.display()));
    if file.exists() {
        std::fs::remove_file(&file).map_err(|e| format!("Couldn't delete {}: {e}", file.display()))?;
    }
    if !WEIGHTS.iter().any(installed) && downloading().is_none() {
        // What a stopped download left goes too: there is nothing but the app's own in there.
        let _ = std::fs::remove_dir_all(home());
    }
    Ok(())
}

// ---------- running ----------

struct Running {
    id: &'static str,
    port: u16,
    key: String,
    usage: Arc<Usage>,
    /// Kept open: the program ends when it closes, even if the app ends without saying so.
    _stdin: Option<tokio::process::ChildStdin>,
    // Before the child: the signal goes to its group, and the group is only its own until it is reaped.
    _leash: Leash,
    child: tokio::process::Child,
}

#[derive(Default)]
struct Usage {
    asking: AtomicUsize,
    /// Seconds since the app's first question.
    last: AtomicU64,
}

static RUNNING: tokio::sync::Mutex<Option<Running>> = tokio::sync::Mutex::const_new(None);

fn clock() -> u64 {
    static FIRST: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    FIRST.get_or_init(Instant::now).elapsed().as_secs()
}

/// Ends one and waits for it to be gone, so that its memory and its files are free.
async fn end(running: Option<Running>) {
    let Some(Running { mut child, _leash, _stdin, .. }) = running else { return };
    drop(_leash);
    let _ = tokio::time::timeout(Duration::from_secs(5), child.wait()).await;
}

/// Where to ask, for as long as it is held.
pub struct Turn {
    pub base_url: String,
    pub key: String,
    usage: Arc<Usage>,
}

impl Turn {
    fn of(running: &Running) -> Turn {
        running.usage.asking.fetch_add(1, Ordering::SeqCst);
        Turn {
            base_url: format!("http://127.0.0.1:{}/v1", running.port),
            key: running.key.clone(),
            usage: running.usage.clone(),
        }
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.usage.last.store(clock(), Ordering::SeqCst);
        self.usage.asking.fetch_sub(1, Ordering::SeqCst);
    }
}

/// The model, started if it was not. Another one that was running makes room for it.
pub async fn turn(id: &str) -> Result<Turn, String> {
    let one = weights(id)?;
    let mut running = RUNNING.lock().await;
    if let Some(now) = running.as_mut() {
        if now.id == one.id && matches!(now.child.try_wait(), Ok(None)) {
            return Ok(Turn::of(now));
        }
        end(running.take()).await;
    }
    let program = engine_home().and_then(|home| program_in(&home));
    let (Some(program), true) = (program, installed(one)) else {
        return Err(format!("ai-off:{} is not on this computer. Download it again in Settings › AI.", one.name));
    };
    let started = start(one, &program).await?;
    let turn = Turn::of(&started);
    *running = Some(started);
    drop(running);
    tokio::spawn(retire());
    Ok(turn)
}

/// Lets go of the one running once nobody has asked for a while. One of these per start: it ends with it.
async fn retire() {
    loop {
        tokio::time::sleep(Duration::from_secs(20)).await;
        let mut running = RUNNING.lock().await;
        let Some(now) = running.as_ref() else { return };
        let idle = clock().saturating_sub(now.usage.last.load(Ordering::SeqCst));
        if now.usage.asking.load(Ordering::SeqCst) == 0 && idle >= IDLE.as_secs() {
            return end(running.take()).await;
        }
    }
}

/// Somebody else answers from now on, or nobody: its memory is given back without waiting. In the middle of
/// an answer it is left to finish, and goes when its time comes.
pub async fn keep_only(id: Option<&str>) {
    let mut running = RUNNING.lock().await;
    let unwanted =
        running.as_ref().is_some_and(|now| Some(now.id) != id && now.usage.asking.load(Ordering::SeqCst) == 0);
    if unwanted {
        end(running.take()).await;
    }
}

/// With the app.
pub async fn stop() {
    stop_bringing();
    // One that is still starting holds the lock; letting go of the runtime ends it.
    if let Ok(mut running) = tokio::time::timeout(Duration::from_secs(1), RUNNING.lock()).await {
        end(running.take()).await;
    }
}

/// Runs what it is given and ends it when its own input closes.
#[cfg(unix)]
const WATCH: &str = r#""$@" </dev/null & child=$!; exec 1>&- 2>&-; read -r _; kill "$child"; wait"#;

async fn start(one: &'static Weights, program: &Path) -> Result<Running, String> {
    let port = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .and_then(|listener| listener.local_addr())
        .map_err(|e| e.to_string())?
        .port();
    let key = uuid::Uuid::new_v4().simple().to_string();
    #[cfg(unix)]
    let mut command = {
        let mut command = crate::proc::command("/bin/sh");
        command.args(["-c", WATCH, "sh"]).arg(program);
        command
    };
    #[cfg(not(unix))]
    let mut command = crate::proc::command(program);
    crate::proc::own_process_group(&mut command);
    command
        .arg("--model")
        .arg(file_of(one))
        .args(["--host", "127.0.0.1", "--port", &port.to_string(), "--ctx-size", &CONTEXT.to_string()])
        // One question at a time, straight to the answer, with nothing kept of the ones before.
        .args(["--parallel", "1", "--reasoning", "off", "--cache-ram", "0"])
        // Only its answers: no page, nothing to look into, nothing fetched.
        .args(["--no-webui", "--no-slots", "--offline"])
        // Not among its arguments, where every program could read it.
        .env("LLAMA_API_KEY", &key)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = command.spawn().map_err(|e| format!("The model could not start: {e}"))?;
    let leash = Leash(child.id());
    let stderr = child.stderr.take().ok_or("no stderr")?;
    let said = Arc::new(Mutex::new(Vec::<String>::new()));
    let hears = said.clone();
    // Read to the end, or it would stop on a full pipe. It ends when the program does.
    let mut ended = tokio::spawn(async move {
        let mut lines = tokio::io::BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let mut said = hears.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if said.len() == 40 {
                said.remove(0);
            }
            said.push(line);
        }
    });
    let client =
        reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(2)).build().map_err(|e| e.to_string())?;
    let up = async {
        loop {
            let health = client.get(format!("http://127.0.0.1:{port}/health")).send().await;
            if health.is_ok_and(|answer| answer.status().is_success()) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    };
    tokio::select! {
        () = up => {}
        _ = &mut ended => {
            let said = said.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let why = said.iter().rev().find(|line| line.to_lowercase().contains("error")).or(said.last());
            return Err(format!("The model could not start: {}", why.map_or("it ended", |line| line.trim())));
        }
        () = tokio::time::sleep(START) => return Err("The model could not start: it took too long.".into()),
    }
    let usage = Arc::new(Usage::default());
    usage.last.store(clock(), Ordering::SeqCst);
    Ok(Running { id: one.id, port, key, usage, _stdin: child.stdin.take(), _leash: leash, child })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_is_pinned() {
        for one in &WEIGHTS {
            assert_eq!((one.sha256.len(), one.at.1.len()), (64, 40), "{}", one.id);
            assert!(one.at.2.ends_with(".gguf") && one.size > 0);
        }
        assert_eq!(WEIGHTS.iter().filter(|one| one.note == Note::Recommended).count(), 1);
        let (tag, _, size, sha256) = build().unwrap();
        assert!(tag.starts_with('b') && size > 0 && sha256.len() == 64);
        assert!(weights("another").is_err());
    }

    /// The app may end without a word. What it started must not stay behind with gigabytes of memory.
    #[cfg(unix)]
    #[tokio::test]
    async fn ends_with_whoever_started_it() {
        let folder = std::env::temp_dir().join(format!("dbflow-model-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&folder).unwrap();
        let pid_file = folder.join("pid");
        let mut command = crate::proc::command("/bin/sh");
        crate::proc::own_process_group(&mut command);
        let mut child = command
            .args(["-c", WATCH, "sh", "/bin/sh", "-c", "echo $$ > \"$0\"; exec sleep 60"])
            .arg(&pid_file)
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        let alive = |pid: i32| unsafe { libc::kill(pid, 0) } == 0; // SAFETY: signal 0 only asks.
        let mut pid = 0;
        for _ in 0..100 {
            pid = std::fs::read_to_string(&pid_file).ok().and_then(|text| text.trim().parse().ok()).unwrap_or(0);
            if pid != 0 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(pid != 0 && alive(pid));
        drop(child.stdin.take());
        tokio::time::timeout(Duration::from_secs(5), child.wait()).await.unwrap().unwrap();
        assert!(!alive(pid));
        std::fs::remove_dir_all(folder).unwrap();
    }

    /// Downloads what is missing into `DBFLOW_HOME` and asks each model in `DBFLOW_TEST_MODELS`.
    #[tokio::test]
    #[ignore = "downloads gigabytes"]
    async fn a_downloaded_model_writes_sql() {
        let _ = crate::tls_provider().install_default();
        for id in std::env::var("DBFLOW_TEST_MODELS").unwrap().split(',') {
            bring(id, |_| {}).await.unwrap();
            assert!(ready(id));
            let config =
                super::super::Config { provider: super::super::Provider::Own, model: id.into(), ..Default::default() };
            let engine = super::super::Engine::new(config, None).unwrap();
            let schema = "TABLA customers\n  id integer PK\n  name text\n  country text\n\nTABLA orders\n  id integer PK\n  customer_id integer → customers.id\n  total numeric\n  created_at timestamp\n";
            for question in
                ["¿Cuáles son los 5 clientes con mayor total de pedidos en 2026?", "Países sin ningún pedido"]
            {
                let asked = Instant::now();
                let answer = super::super::db_assistant(
                    &engine,
                    "sql",
                    super::super::DbAssistantContext {
                        dialect: "PostgreSQL 17",
                        scope: "base «shop»",
                        schema,
                        editor: "",
                        outcome: "",
                        history: &[],
                        question,
                    },
                )
                .await
                .unwrap();
                let memory = {
                    let running = RUNNING.lock().await;
                    let group = running.as_ref().unwrap().child.id().unwrap();
                    let out = std::process::Command::new("ps").args(["-axo", "pgid=,rss=,comm="]).output().unwrap();
                    String::from_utf8_lossy(&out.stdout)
                        .lines()
                        .filter(|line| line.trim().starts_with(&format!("{group} ")))
                        .map(str::to_string)
                        .collect::<Vec<_>>()
                };
                println!(
                    "== {id} · {question} · {:?}\n{}\n{memory:?}",
                    asked.elapsed(),
                    answer.query.unwrap_or(answer.answer)
                );
            }
        }
        stop().await;
        assert!(RUNNING.lock().await.is_none());
    }
}
