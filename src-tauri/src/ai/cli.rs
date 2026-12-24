//! A command-line assistant the user already has, installed and signed in, as the engine.
//!
//! What it is asked about holds the names in somebody's database, so it is run as a reader and nothing
//! more: its tools off or read-only, in an empty folder of its own, with the question on stdin so that no
//! schema shows up in the process list. It uses that program's own account; this app never sees it.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::{Model, Provider};

/// Listing its models may take the program a call to its own service.
const LIST_LIMIT: Duration = Duration::from_secs(30);
/// The catalogue of one of them is over a megabyte.
const MAX_LIST: u64 = 16 * 1024 * 1024;

/// `agy` cannot be started without its tools, so every one of them is refused. A denial wins over
/// whatever the user has allowed for their own sessions.
const AGY_SETTINGS: &str = r#"{"permissions":{"deny":["command(*)","read_file(*)","write_file(*)","read_url(*)","execute_url(*)","download_url(*)","mcp(*)"]}}"#;

/// Claude Code's names for the latest of each kind. Never a list of ours with version numbers: it would
/// be wrong in a month.
const CLAUDE_MODELS: [(&str, &str); 4] =
    [("haiku", "Haiku"), ("sonnet", "Sonnet"), ("opus", "Opus"), ("fable", "Fable")];

/// The program and the `PATH` to run it with, or a sentence saying it isn't here.
async fn find(provider: Provider) -> Result<(PathBuf, String), String> {
    let name = provider.command().unwrap_or_default();
    let path = tokio::task::spawn_blocking(|| crate::tools::current_path(false)).await.map_err(|e| e.to_string())?;
    match crate::tools::which_in(&path, name) {
        Some(program) => Ok((program, path)),
        None => Err(format!(
            "The `{name}` command isn't on this computer. Install it, or choose another engine in Settings › AI."
        )),
    }
}

/// The program, to be run in that folder with nothing of a terminal around it.
fn prepared(program: &Path, path: &str, room: &Path) -> tokio::process::Command {
    let mut command = crate::proc::command(program);
    command
        .current_dir(room)
        .env("PATH", path)
        .env("NO_COLOR", "1")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    crate::proc::own_process_group(&mut command);
    command
}

/// Ends the program and whatever it started, however the wait for it ended.
pub(super) struct Leash(pub(super) Option<u32>);

impl Drop for Leash {
    fn drop(&mut self) {
        let Some(pid) = self.0 else { return };
        // SAFETY: a signal to the group made for the child, before the child is reaped.
        #[cfg(unix)]
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
        }
        #[cfg(windows)]
        let _ = crate::proc::std_command("taskkill")
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }
}

/// One question: a text answer and nothing else.
pub async fn ask(provider: Provider, model: &str, system: &str, input: &str) -> Result<String, String> {
    let (program, path) = find(provider).await?;
    run(provider, &program, &path, model.trim(), system, input).await
}

async fn run(
    provider: Provider,
    program: &Path,
    path: &str,
    model: &str,
    system: &str,
    input: &str,
) -> Result<String, String> {
    let name = provider.command().unwrap_or_default();
    // One that looks like a flag would be one.
    if model.starts_with('-') || model.chars().any(char::is_whitespace) {
        return Err(format!("`{model}` is not a model name."));
    }
    let room = EmptyFolder::new()?;
    let file = room.0.join("answer.txt");
    let mut command = prepared(program, path, &room.0);
    command.args(args(provider, system, model, &file)).stdin(Stdio::piped());
    let mut child = command.spawn().map_err(|e| format!("Couldn't start `{name}`: {e}"))?;
    let mut leash = Leash(child.id());
    let stdin = child.stdin.take();
    let write = async {
        if let Some(mut stdin) = stdin {
            // One that does not read to the end still gets to answer.
            let _ = stdin.write_all(question(provider, system, input).as_bytes()).await;
        }
    };
    let ((), output) = tokio::join!(write, child.wait_with_output());
    leash.0 = None;
    let output = output.map_err(|e| e.to_string())?;
    let said = String::from_utf8_lossy(&output.stdout);
    let answer = match provider {
        Provider::AgyCli => agy_answer(&said),
        // Codex prints its progress; its answer alone is in the file it was asked to write.
        _ => Ok(std::fs::read_to_string(&file).unwrap_or_else(|_| said.into_owned()).trim().to_string()),
    };
    match answer {
        Ok(text) if output.status.success() && !text.is_empty() => Ok(text),
        Ok(text) | Err(text) => Err(why(name, &output.stderr, &text)),
    }
}

/// The end of what it complained about: these programs do not agree on where they say it.
fn why(name: &str, stderr: &[u8], said: &str) -> String {
    let complaint = String::from_utf8_lossy(stderr);
    let text = if complaint.trim().is_empty() { said } else { complaint.as_ref() };
    let lines: Vec<&str> = text.lines().filter(|line| !line.trim().is_empty()).collect();
    format!("`{name}` failed: {}", lines[lines.len().saturating_sub(8)..].join("\n"))
}

fn question(provider: Provider, system: &str, input: &str) -> String {
    let whole = || format!("{system}\n\nAnswer with text only. Don't run commands or read files.\n\n{input}");
    match provider {
        // It takes the instructions as a flag; the other two have only the one text.
        Provider::ClaudeCli => input.to_string(),
        // One JSON message per line: the only way it reads what it is asked from stdin.
        Provider::AgyCli => {
            format!("{}\n", serde_json::json!({ "event": "user", "message": { "content": whole() } }))
        }
        _ => whole(),
    }
}

/// What it said last, among the events it answers in.
fn agy_answer(said: &str) -> Result<String, String> {
    let result = said
        .lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .rfind(|event| event["event"] == "result")
        .ok_or_else(|| "It ended without an answer.".to_string())?;
    let result = &result["result"];
    if result["status"] == "SUCCESS" {
        return Ok(result["response"].as_str().unwrap_or_default().trim().to_string());
    }
    let error = &result["error"];
    Err(error.as_str().or(error["message"].as_str()).or(result["status"].as_str()).unwrap_or("?").to_string())
}

/// What each command is started with: one answer, no saved session, none of the user's own servers
/// or extensions, and nothing it could change.
fn args(provider: Provider, system: &str, model: &str, answer: &Path) -> Vec<OsString> {
    let mut args: Vec<OsString> = match provider {
        Provider::ClaudeCli => vec![
            "-p".into(),
            "--output-format".into(),
            "text".into(),
            "--tools".into(),
            "".into(),
            "--strict-mcp-config".into(),
            "--disable-slash-commands".into(),
            "--no-session-persistence".into(),
            "--system-prompt".into(),
            system.into(),
        ],
        Provider::CodexCli => vec![
            "exec".into(),
            "--ephemeral".into(),
            "--ignore-user-config".into(),
            "--skip-git-repo-check".into(),
            "--sandbox".into(),
            "read-only".into(),
            "--color".into(),
            "never".into(),
            "--output-last-message".into(),
            answer.into(),
        ],
        _ => vec![
            "--input-format".into(),
            "stream-json".into(),
            "--output-format".into(),
            "stream-json".into(),
            "--disable-slash-commands".into(),
            "--sandbox".into(),
            // Without it, it leaves a server of its own running.
            "--no-server".into(),
            "--settings".into(),
            AGY_SETTINGS.into(),
        ],
    };
    if !model.is_empty() {
        args.extend(["--model".into(), model.into()]);
    }
    if provider == Provider::CodexCli {
        args.push("-".into());
    }
    args
}

/// The models the program can be asked for, the first ones first.
pub async fn models(provider: Provider) -> Result<Vec<Model>, String> {
    if provider == Provider::ClaudeCli {
        return Ok(CLAUDE_MODELS.iter().map(|(id, name)| Model { id: (*id).into(), name: (*name).into() }).collect());
    }
    let (program, path) = find(provider).await?;
    list(provider, &program, &path).await
}

async fn list(provider: Provider, program: &Path, path: &str) -> Result<Vec<Model>, String> {
    let name = provider.command().unwrap_or_default();
    let (args, read): (&[&str], fn(&str) -> Vec<Model>) = match provider {
        Provider::CodexCli => (&["debug", "models"], codex_models),
        _ => (&["models"], agy_models),
    };
    let room = EmptyFolder::new()?;
    let mut child = prepared(program, path, &room.0)
        .args(args)
        .stdin(Stdio::null())
        .spawn()
        .map_err(|e| format!("Couldn't start `{name}`: {e}"))?;
    let mut leash = Leash(child.id());
    let mut stdout = child.stdout.take().ok_or("no stdout")?.take(MAX_LIST);
    let mut stderr = child.stderr.take().ok_or("no stderr")?;
    let talk = async {
        let (mut said, mut complaint) = (Vec::new(), Vec::new());
        let (read_all, _) = tokio::join!(stdout.read_to_end(&mut said), stderr.read_to_end(&mut complaint));
        read_all.map_err(|e| e.to_string())?;
        // Over the limit it would wait for ever to be read: dropped, it is told nobody listens.
        drop(stdout);
        let status = child.wait().await.map_err(|e| e.to_string())?;
        leash.0 = None;
        let said = String::from_utf8_lossy(&said);
        if !status.success() {
            return Err(why(name, &complaint, &said));
        }
        Some(read(&said))
            .filter(|models| !models.is_empty())
            .ok_or_else(|| format!("`{name}` did not say which models it has."))
    };
    tokio::time::timeout(LIST_LIMIT, talk)
        .await
        .unwrap_or_else(|_| Err(format!("`{name}` did not answer within {} seconds.", LIST_LIMIT.as_secs())))
}

/// Its catalogue, in JSON, with the ones it does not offer marked as such.
fn codex_models(said: &str) -> Vec<Model> {
    #[derive(serde::Deserialize)]
    struct Catalogue {
        models: Vec<Entry>,
    }
    #[derive(serde::Deserialize)]
    struct Entry {
        slug: String,
        #[serde(default)]
        display_name: String,
        #[serde(default)]
        visibility: String,
        #[serde(default)]
        priority: i64,
    }
    let Ok(mut all) = serde_json::from_str::<Catalogue>(said) else { return Vec::new() };
    all.models.retain(|model| model.visibility == "list");
    all.models.sort_by_key(|model| model.priority);
    all.models
        .into_iter()
        .map(|model| Model {
            name: if model.display_name.is_empty() { model.slug.clone() } else { model.display_name },
            id: model.slug,
        })
        .collect()
}

/// One per line: what it is asked for by, a gap, and its name.
fn agy_models(said: &str) -> Vec<Model> {
    said.lines()
        .map(str::trim)
        .filter_map(|line| {
            let (id, name) = line.split_once(char::is_whitespace)?;
            let named = |c: char| c.is_ascii_alphanumeric() || "-._/:".contains(c);
            // A heading, or a notice, is a sentence: one space between its words.
            let apart = name.starts_with(char::is_whitespace) || line.contains('\t') || id.contains('-');
            (apart && id.chars().all(named)).then(|| Model { id: id.into(), name: name.trim().into() })
        })
        .collect()
}

/// A folder of its own for one run, gone when the run ends however it ends.
struct EmptyFolder(PathBuf);

impl EmptyFolder {
    fn new() -> Result<Self, String> {
        let dir = std::env::temp_dir().join(format!("dbflow-ai-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(Self(dir))
    }
}

impl Drop for EmptyFolder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The commands run read-only, keep nothing, and never get the question as an argument.
    #[test]
    fn they_are_started_without_tools_to_change_anything() {
        let args = |provider| {
            args(provider, "SYSTEM", "m1", Path::new("/x/answer.txt"))
                .iter()
                .map(|a| a.to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join(" ")
        };
        let claude = args(Provider::ClaudeCli);
        assert!(claude.contains("--strict-mcp-config") && claude.contains("--no-session-persistence"), "{claude}");
        assert!(claude.contains("--tools  --") && claude.ends_with("--model m1"), "{claude}");
        let codex = args(Provider::CodexCli);
        assert!(codex.contains("--sandbox read-only") && codex.contains("--ephemeral"), "{codex}");
        assert!(codex.ends_with("--model m1 -") && !codex.contains("SYSTEM"), "{codex}");
        let agy = args(Provider::AgyCli);
        assert!(agy.contains("--no-server") && agy.contains("write_file(*)") && agy.contains("mcp(*)"), "{agy}");
        assert!(agy.ends_with("--model m1") && !agy.contains("SYSTEM"), "{agy}");
    }

    #[test]
    fn the_answer_is_told_from_the_events_around_it() {
        let ok = "{\"event\":\"init\"}\nnot json\n{\"event\":\"result\",\"result\":{\"status\":\"SUCCESS\",\"response\":\" SELECT 1 \"}}\n";
        assert_eq!(agy_answer(ok).unwrap(), "SELECT 1");
        let bad = r#"{"event":"result","result":{"status":"ERROR","error":{"message":"quota"}}}"#;
        assert_eq!(agy_answer(bad).unwrap_err(), "quota");
        assert!(agy_answer("").is_err());
    }

    #[test]
    fn the_models_each_one_lists() {
        let ids = |models: Vec<Model>| models.into_iter().map(|m| format!("{}={}", m.id, m.name)).collect::<Vec<_>>();
        let codex = r#"{"models":[{"slug":"b","display_name":"Two","visibility":"list","priority":2},{"slug":"x","visibility":"hide"},{"slug":"a","visibility":"list","priority":1}]}"#;
        assert_eq!(ids(codex_models(codex)), ["a=a", "b=Two"]);
        assert!(codex_models("not signed in").is_empty());
        let agy = "Fetching available models...\n\nneon-high\tNeon (High)\npro   Neon Pro\n";
        assert_eq!(ids(agy_models(agy)), ["neon-high=Neon (High)", "pro=Neon Pro"]);
    }

    /// Stand-ins for the programs: what they are given, and what is said when they fail.
    #[cfg(unix)]
    #[tokio::test]
    async fn the_question_goes_on_stdin_and_a_failure_is_explained() {
        use std::os::unix::fs::PermissionsExt;
        let room = EmptyFolder::new().unwrap();
        let stand_in = |name: &str, script: &str| {
            let program = room.0.join(name);
            std::fs::write(&program, format!("#!/bin/sh\n{script}\n")).unwrap();
            std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
            program
        };
        let path = "/usr/bin:/bin";
        let claude = stand_in("claude", r#"echo "files:$(ls -A | wc -l | tr -d ' ')"; cat"#);
        let answer = run(Provider::ClaudeCli, &claude, path, "opus", "S", "¿Qué? $(id) `id`").await.unwrap();
        assert_eq!(answer, "files:0\n¿Qué? $(id) `id`");
        assert!(run(Provider::ClaudeCli, &claude, path, "--x", "S", "q").await.unwrap_err().contains("model name"));

        let codex = stand_in("codex", "echo 'Run codex login' >&2; exit 3");
        let error = run(Provider::CodexCli, &codex, path, "", "S", "q").await.unwrap_err();
        assert_eq!(error, "`codex` failed: Run codex login");
        assert_eq!(list(Provider::CodexCli, &codex, path).await.unwrap_err(), "`codex` failed: Run codex login");
    }
}
