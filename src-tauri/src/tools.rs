//! Finding programs the user installed — `az`, `ssh`, `pg_dump`, `duckdb`. An app started from
//! Finder or a desktop launcher gets a bare `PATH`, so the login shell is asked for the real one,
//! the first time something needs it and never at startup.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const PATH_TTL: Duration = Duration::from_secs(10 * 60);
#[cfg(not(windows))]
const SHELL_TIMEOUT: Duration = Duration::from_secs(8);
#[cfg(not(windows))]
const OPEN: &str = "__AIDB_PATH_OPEN__";
#[cfg(not(windows))]
const CLOSE: &str = "__AIDB_PATH_CLOSE__";

static PATH_CACHE: Mutex<Option<(Instant, String)>> = Mutex::new(None);

/// The `PATH` children of the initializer run with. `refresh` re-asks the shell even when a recent
/// answer is cached — what an install finishing, or the panel's refresh button, wants.
///
/// Blocking (it can run a login shell), so async callers go through `spawn_blocking`.
pub fn current_path(refresh: bool) -> String {
    if !refresh {
        if let Ok(cache) = PATH_CACHE.lock() {
            if let Some((at, path)) = cache.as_ref() {
                if at.elapsed() < PATH_TTL {
                    return path.clone();
                }
            }
        }
    }
    let shell = fresh_path().unwrap_or_else(|| std::env::var("PATH").unwrap_or_default());
    let path = with_install_dirs(&shell);
    if let Ok(mut cache) = PATH_CACHE.lock() {
        *cache = Some((Instant::now(), path.clone()));
    }
    path
}

/// Where the vendors' own installers put their programs — which is not always somewhere the shell's
/// `PATH` names yet. rustup, Bun, uv, dotnet-install and php.new each write to a folder in the home
/// directory and *then* add a line to a profile, and a profile is only read by the next shell; the
/// dotnet script does not touch one at all. Appended after everything the shell said, only for the
/// folders that exist, so they can find a tool and never outrank the one the user's terminal finds.
fn with_install_dirs(path: &str) -> String {
    let separator = if cfg!(windows) { ';' } else { ':' };
    let mut entries: Vec<String> = path.split(separator).filter(|e| !e.is_empty()).map(str::to_string).collect();
    let mut extra: Vec<PathBuf> = Vec::new();
    if let Some(home) = dirs::home_dir() {
        for relative in [
            ".local/bin",
            ".cargo/bin",
            ".bun/bin",
            ".dotnet",
            ".config/herd-lite/bin",
            ".volta/bin",
            ".deno/bin",
            "go/bin",
            ".local/share/fnm",
        ] {
            extra.push(home.join(relative));
        }
    }
    #[cfg(unix)]
    for fixed in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/local/go/bin", "/home/linuxbrew/.linuxbrew/bin"] {
        extra.push(PathBuf::from(fixed));
    }
    for dir in extra {
        let text = dir.to_string_lossy().into_owned();
        if dir.is_dir() && !entries.iter().any(|entry| entry == &text) {
            entries.push(text);
        }
    }
    entries.join(&separator.to_string())
}

/// `name` resolved against `path`, the way a shell would: the first directory holding an executable
/// by that name. On Windows the `PATHEXT` extensions are tried too, since `npm` is `npm.cmd` there.
pub fn which_in(path: &str, name: &str) -> Option<PathBuf> {
    let separator = if cfg!(windows) { ';' } else { ':' };
    #[cfg(windows)]
    let extensions: Vec<String> = std::env::var("PATHEXT")
        .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
        .split(';')
        .filter(|ext| !ext.is_empty())
        .map(|ext| ext.to_ascii_lowercase())
        .collect();
    for dir in path.split(separator).filter(|dir| !dir.trim().is_empty()) {
        let base = Path::new(dir).join(name);
        #[cfg(windows)]
        {
            for ext in &extensions {
                let candidate = base.with_extension(ext.trim_start_matches('.'));
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        #[cfg(not(windows))]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = std::fs::metadata(&base) {
                if meta.is_file() && meta.permissions().mode() & 0o111 != 0 {
                    return Some(base);
                }
            }
        }
    }
    None
}

/// `program` on the user's `PATH`, or itself when it is a path to a file.
pub fn find(program: &str) -> Option<PathBuf> {
    let path = Path::new(program);
    if path.is_absolute() {
        return path.is_file().then(|| path.to_path_buf());
    }
    which_in(&current_path(false), program)
}

#[cfg(not(windows))]
pub fn fresh_path() -> Option<String> {
    let shell = std::env::var_os("SHELL").map(PathBuf::from)?;
    let rx = probe(&shell)?;
    let imported = collect(&rx, SHELL_TIMEOUT)?;
    let merged = merge(&imported, std::env::var("PATH").ok().as_deref());
    (!merged.is_empty() && !merged.contains('\0')).then_some(merged)
}

/// Windows keeps `PATH` in the registry, where an installer writes it — and a running process keeps
/// the copy it was started with, so a runtime installed by winget a minute ago is invisible to it.
/// Asking PowerShell for the machine and user values reads what the next console would get; the
/// process's own entries follow, for anything a launcher injected.
#[cfg(windows)]
pub fn fresh_path() -> Option<String> {
    let output = crate::proc::std_command("powershell.exe")
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + \
             [Environment]::GetEnvironmentVariable('Path','User')",
        ])
        .stdin(std::process::Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let registry = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let current = std::env::var("PATH").unwrap_or_default();
    let mut seen = std::collections::HashSet::new();
    let merged: Vec<&str> = registry
        .split(';')
        .chain(current.split(';'))
        .filter(|entry| !entry.trim().is_empty() && seen.insert(entry.to_ascii_lowercase()))
        .collect();
    (!merged.is_empty()).then(|| merged.join(";"))
}

/// Starts the shell and hands back the channel its output will arrive on.
///
/// Split from the waiting half ([`collect`]) so that the deadline is the *caller's* and can change
/// hands: the cold path waits [`COLD_TIMEOUT`] on the main thread and, if that runs out, passes this
/// same receiver to a background thread to go on waiting. One shell invocation, two deadlines —
/// rather than abandoning the first and paying for a second.
#[cfg(not(target_os = "windows"))]
fn probe(shell: &std::path::Path) -> Option<std::sync::mpsc::Receiver<Option<std::process::Output>>> {
    let name = shell.file_name()?.to_string_lossy().into_owned();
    let mut command = crate::proc::std_command(shell);
    for arg in login_args(&name) {
        command.arg(arg);
    }
    command.arg(script(&name));
    // No stdin at all. An interactive shell that decides to read from it — a profile prompting for
    // something, a `read` left in a startup file — blocks forever against a terminal that isn't
    // there; against `/dev/null` it gets EOF and moves on.
    command.stdin(std::process::Stdio::null());
    command.stdout(std::process::Stdio::piped());
    command.stderr(std::process::Stdio::null());

    // Read on a thread so the wait can be given a deadline. `output()` has none of its own, and a
    // startup file that hangs would hang the app's launch behind it with no way out.
    //
    // Once every deadline has passed the thread and its child are abandoned rather than killed: the
    // handle lives on the other side of the channel, and a shell that is merely slow will finish and
    // exit on its own moments later. The cost of being wrong is one short-lived orphaned process,
    // once, against plumbing a kill through a second channel to reclaim it.
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(command.output().ok());
    });
    Some(rx)
}

/// Waits out `timeout` for the shell started by [`probe`] and returns what was between the markers.
///
/// A receiver whose sender is already gone answers instantly with `Disconnected` rather than
/// sitting out the deadline, which is what makes it safe to call this a second time on a channel
/// that has already delivered — the "the shell answered, but with nothing usable" case.
#[cfg(not(target_os = "windows"))]
fn collect(rx: &std::sync::mpsc::Receiver<Option<std::process::Output>>, timeout: Duration) -> Option<String> {
    let output = rx.recv_timeout(timeout).ok()??;
    if !output.status.success() {
        return None;
    }
    extract(&String::from_utf8_lossy(&output.stdout))
}

/// Login *and* interactive, because the two halves of a `PATH` live in different files and no one
/// flag gets both: Homebrew's `shellenv` and asdf go in `~/.zprofile` (login only), while nvm and
/// pnpm's own installer append to `~/.zshrc` (interactive only). Asking for one of the two reliably
/// returns half the answer, which is worse than none — it looks like it worked.
///
/// By shell name rather than for anything `$SHELL` happens to point at, for the same reason
/// [`crate::shell_profiles`] spells its login flag out by name: an unrecognised shell is left to
/// the default `PATH` rather than handed flags it may read as something else entirely.
#[cfg(not(target_os = "windows"))]
fn login_args(shell_name: &str) -> &'static [&'static str] {
    match shell_name {
        "zsh" | "bash" | "fish" | "sh" | "dash" | "ksh" => &["-l", "-i", "-c"],
        _ => &["-c"],
    }
}

/// fish keeps `$PATH` as a *list*, so `"$PATH"` there is the entries joined by spaces rather than
/// by colons — a string that names one directory with spaces in it. It has to be joined explicitly.
#[cfg(not(target_os = "windows"))]
fn script(shell_name: &str) -> String {
    if shell_name == "fish" {
        format!("printf '{OPEN}%s{CLOSE}' (string join : $PATH)")
    } else {
        // The markers are inside the format string rather than interpolated as arguments, so the
        // shell never has to quote them and `$PATH` is the only thing it expands.
        format!("printf '{OPEN}%s{CLOSE}' \"$PATH\"")
    }
}

/// The value between the markers, or `None` if the shell never printed them.
#[cfg(not(target_os = "windows"))]
fn extract(output: &str) -> Option<String> {
    let start = output.find(OPEN)? + OPEN.len();
    let end = output[start..].find(CLOSE)? + start;
    let value = output[start..end].trim();
    (!value.is_empty()).then(|| value.to_string())
}

/// The imported `PATH` first, then anything the process already had that it doesn't mention.
///
/// Additive rather than a replacement, so this can only ever widen the search. The login shell's
/// answer is the better one and goes first — it is the order the user's own terminal resolves in,
/// which is what makes "it works in my terminal" and "it works in DBFlow" agree about *which*
/// `node` — but a launcher that injected something of its own into our environment keeps it, at
/// lower precedence, instead of having it silently dropped.
#[cfg(not(target_os = "windows"))]
fn merge(imported: &str, current: Option<&str>) -> String {
    let mut seen = std::collections::HashSet::new();
    let mut entries: Vec<&str> = Vec::new();
    for entry in imported.split(':').chain(current.unwrap_or("").split(':')) {
        if entry.is_empty() || !seen.insert(entry) {
            continue;
        }
        entries.push(entry);
    }
    entries.join(":")
}

#[cfg(all(test, not(target_os = "windows")))]
mod tests {
    use super::*;

    /// The whole reason the markers exist: a profile that prints a banner, and a shell that adds a
    /// newline of its own after the value.
    #[test]
    fn the_value_is_found_among_whatever_else_the_shell_printed() {
        let noisy = format!("Welcome to zsh!\ndirenv: loading .envrc\n{OPEN}/opt/homebrew/bin:/usr/bin{CLOSE}\n");
        assert_eq!(extract(&noisy).as_deref(), Some("/opt/homebrew/bin:/usr/bin"));
    }

    /// A shell that failed before reaching the `printf`, or one whose output was truncated —
    /// answered with `None` rather than with a fragment that would become a directory name.
    #[test]
    fn output_without_both_markers_is_not_a_path() {
        assert_eq!(extract("command not found: nvm"), None);
        assert_eq!(extract(&format!("{OPEN}/usr/bin")), None);
        assert_eq!(extract(&format!("{OPEN}   {CLOSE}")), None);
    }

    /// The case this whole module is for: the launchd `PATH` on the left, a developer's real one on
    /// the right. Nothing is lost, nothing is duplicated, and the shell's entries win the order.
    #[test]
    fn the_imported_path_leads_and_nothing_is_dropped() {
        let merged = merge(
            "/opt/homebrew/bin:/Users/x/.nvm/versions/node/v22.3.0/bin:/usr/bin:/bin",
            Some("/usr/bin:/bin:/usr/sbin:/sbin"),
        );
        assert_eq!(merged, "/opt/homebrew/bin:/Users/x/.nvm/versions/node/v22.3.0/bin:/usr/bin:/bin:/usr/sbin:/sbin",);
    }

    /// Empty segments are what a trailing or doubled colon leaves behind, and each one means "the
    /// current directory" to every program that resolves a `PATH` — which is not something to
    /// inherit from a stray keystroke in a profile, let alone to hand to a subprocess.
    #[test]
    fn empty_segments_are_dropped() {
        assert_eq!(merge("/usr/bin::/bin:", Some(":/usr/bin:")), "/usr/bin:/bin");
    }

    /// With nothing to merge against — a process launched with no `PATH` at all — the import stands
    /// on its own rather than coming back empty.
    #[test]
    fn a_missing_current_path_leaves_the_import_intact() {
        assert_eq!(merge("/opt/homebrew/bin:/usr/bin", None), "/opt/homebrew/bin:/usr/bin");
    }
}
