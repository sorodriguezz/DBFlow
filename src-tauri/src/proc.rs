//! Every child process this app launches is built here.
//!
//! `windows_subsystem = "windows"` (see `main.rs`) only keeps *DBFlow itself* from owning a
//! console — it says nothing about the processes DBFlow spawns. Windows hands each console
//! binary we launch (`java`, `ssh`, `pg_dump`, `duckdb`, `taskkill`, …) a fresh `conhost` window,
//! so a plain `Command::new("java")` flashes a black window on screen on every connect. `CREATE_NO_WINDOW` suppresses it: the child still gets a console — piped stdout
//! and stderr keep working exactly as before — that console just never becomes visible.
//!
//! Going through [`command`] / [`std_command`] instead of `Command::new` is what keeps this
//! fixed: a spawn site added later can't reintroduce the flash by forgetting the flag.

use std::ffi::OsStr;

/// `CREATE_NO_WINDOW` from the Win32 process-creation flags (winbase.h).
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// An async [`tokio::process::Command`] that won't flash a console window on Windows.
pub fn command(program: impl AsRef<OsStr>) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(program);
    hide_console(&mut cmd);
    cmd
}

/// The blocking [`std::process::Command`] counterpart of [`command`].
pub fn std_command(program: impl AsRef<OsStr>) -> std::process::Command {
    let mut cmd = std::process::Command::new(program);
    hide_console_std(&mut cmd);
    cmd
}

/// Applies the no-window flag to a command that was built elsewhere.
pub fn hide_console(cmd: &mut tokio::process::Command) -> &mut tokio::process::Command {
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

/// [`hide_console`] for the blocking `Command`.
pub fn hide_console_std(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Puts the child in a **process group of its own**, so it can later be stopped along with
/// everything it starts.
///
/// Unix only, and it is half of a pair — the other half is [`kill_tree`], which
/// signals the group. Without this the two are useless to each other: a child that inherits
/// DBFlow's own process group cannot be signalled as a group, because doing so would signal
/// DBFlow.
///
/// `Child::kill` reaches only the one process it holds a handle to; what that process started is
/// reparented to init and carries on.
///
/// Windows needs nothing here: `taskkill /T` walks the process tree from a pid on its own, and
/// `CREATE_NEW_PROCESS_GROUP` there would change Ctrl-C handling rather than help.
pub fn own_process_group(cmd: &mut tokio::process::Command) -> &mut tokio::process::Command {
    // `0` means "a new group whose id is the child's own pid" — which is what makes the pid the
    // caller already has double as the group to signal.
    #[cfg(unix)]
    cmd.process_group(0);
    cmd
}

/// Adds `extra` Windows creation flags **on top of** `CREATE_NO_WINDOW`.
///
/// `creation_flags` *replaces* the whole flag word rather than OR-ing into it — std stores it
/// verbatim (`self.flags = flags;`) and tokio forwards it unchanged — so a second call anywhere
/// wins outright and takes the no-window flag with it. A future site wanting, say,
/// `CREATE_NEW_PROCESS_GROUP` for Ctrl-Break handling would write `cmd.creation_flags(GROUP)` after
/// `command()` and silently un-hide every child it starts: no compile error, no failing test, and a
/// symptom only visible on Windows. That is exactly the drift this module exists to stop, which is
/// why the test below makes a bare `creation_flags(` outside this file a build failure.
// Unused today, and it has to exist anyway: it is the escape hatch the test below tells you to
// use, and an error message pointing at a function nobody wrote is worse than a dead one.
#[allow(dead_code)]
pub fn with_flags(cmd: &mut tokio::process::Command, extra: u32) -> &mut tokio::process::Command {
    // `extra` is meaningful only on Windows; naming it here keeps the signature identical on every
    // platform so a call site needs no `cfg` of its own.
    let _ = extra;
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW | extra);
    cmd
}

/// How long a process gets between being asked to end and being made to.
#[cfg(unix)]
const TERM_GRACE: std::time::Duration = std::time::Duration::from_millis(1500);

/// Stops a process **and everything it started**: its process group on Unix (see
/// [`own_process_group`], which must have been used to start it), `taskkill /T` on Windows.
///
/// SIGTERM first, so `pg_dump` and the like can close their connection; SIGKILL after
/// [`TERM_GRACE`].
pub async fn kill_tree(child: &mut tokio::process::Child) {
    #[cfg(target_os = "windows")]
    if let Some(pid) = child.id() {
        let killed = crate::proc::command("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .await;
        if matches!(killed, Ok(status) if status.success()) {
            return;
        }
    }

    #[cfg(unix)]
    if let Some(pid) = child.id() {
        // The pid *is* the group id — see `proc::own_process_group`. A negative pid is how every
        // Unix names a process group.
        let group = -(pid as i32);
        // Read before anything is signalled: once the root is gone its descendants belong to init,
        // and nothing links them to this run any more. See `stray_groups`.
        let strays = stray_groups(pid);
        // SAFETY: `kill` is async-signal-safe and takes only integers. A group that has already
        // exited answers `ESRCH`, which is why the result is discarded rather than checked: this is
        // "make sure it is gone", not "report whether it was there".
        unsafe { libc::kill(group, libc::SIGTERM) };
        signal_groups(&strays, libc::SIGTERM);
        // Given a chance to leave cleanly, and no more than that.
        if tokio::time::timeout(TERM_GRACE, child.wait()).await.is_ok() {
            // The root is gone, but a descendant that ignored SIGTERM would still be running: the
            // group signal below is what closes that off, and it costs nothing when the group is
            // already empty.
            unsafe { libc::kill(group, libc::SIGKILL) };
            signal_groups(&strays, libc::SIGKILL);
            return;
        }
        unsafe { libc::kill(group, libc::SIGKILL) };
        signal_groups(&strays, libc::SIGKILL);
    }

    let _ = child.kill().await;
}

/// The process groups below `root` that its own group signal cannot reach: a child that leads a
/// group of its own. Read while the tree is still a tree — once the root is gone, its descendants
/// belong to init.
#[cfg(unix)]
fn stray_groups(root: u32) -> Vec<i32> {
    let Ok(out) = std::process::Command::new("ps").args(["-A", "-o", "pid=,ppid=,pgid="]).output() else {
        return Vec::new();
    };
    // SAFETY: `getpgrp` takes nothing and cannot fail.
    let own = unsafe { libc::getpgrp() };
    groups_below(&String::from_utf8_lossy(&out.stdout), root as i32, own)
}

/// [`stray_groups`] on a `pid ppid pgid` table. Only a group **led by** one of `root`'s descendants
/// counts — a descendant that joined some other group was put there by someone, and signalling that
/// group would reach processes that are not this run's. Neither `root`'s group nor `own` (the
/// app's) is ever returned.
#[cfg(any(unix, test))]
fn groups_below(table: &str, root: i32, own: i32) -> Vec<i32> {
    let rows: Vec<(i32, i32, i32)> = table
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace().map(str::parse::<i32>);
            match (fields.next(), fields.next(), fields.next()) {
                (Some(Ok(pid)), Some(Ok(ppid)), Some(Ok(pgid))) => Some((pid, ppid, pgid)),
                _ => None,
            }
        })
        .collect();
    let mut below = std::collections::HashSet::new();
    let mut queue = std::collections::VecDeque::from([root]);
    while let Some(parent) = queue.pop_front() {
        for &(pid, ppid, _) in &rows {
            if ppid == parent && pid != root && below.insert(pid) {
                queue.push_back(pid);
            }
        }
    }
    let mut groups: Vec<i32> = rows
        .iter()
        .filter(|&&(pid, _, pgid)| below.contains(&pid) && pgid == pid && pgid != root && pgid != own && pgid > 1)
        .map(|&(_, _, pgid)| pgid)
        .collect();
    groups.sort_unstable();
    groups.dedup();
    groups
}

#[cfg(unix)]
fn signal_groups(groups: &[i32], signal: libc::c_int) {
    for group in groups {
        // SAFETY: as in `kill_tree`; a group that has already gone answers `ESRCH`.
        unsafe { libc::kill(-group, signal) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The tree `ps` showed for a Claude Code run with a background shell (2.1.312): the CLI leads
    /// group 100, its shell leads a group of its own, and the shell's children are in the shell's.
    #[test]
    fn a_background_shells_own_group_is_found_below_the_run() {
        let table = "\
              1     0     1
             50     1    50
            100    50   100
            101   100   100
            200   100   200
            201   200   200
            202   201   200
            300   100    50
            400     1   400
        ";
        // 50 is the app's group: a descendant moved into it is not ours to signal.
        assert_eq!(groups_below(table, 100, 50), vec![200]);
        assert!(groups_below(table, 400, 50).is_empty(), "a run with no children has no strays");
        assert!(groups_below("garbage\n\n", 100, 50).is_empty());
    }
    /// `creation_flags` may only be called here.
    ///
    /// Not a style rule. It replaces the flag word, so one call anywhere else removes
    /// `CREATE_NO_WINDOW` from every child that site starts — and the failure is invisible on the
    /// machines most of this is written on.
    #[test]
    fn creation_flags_is_only_called_in_this_module() {
        fn walk(dir: &std::path::Path, hits: &mut Vec<String>) {
            let Ok(entries) = std::fs::read_dir(dir) else { return };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, hits);
                } else if path.extension().is_some_and(|e| e == "rs")
                    && path.file_name().is_some_and(|n| n != "proc.rs")
                {
                    let Ok(text) = std::fs::read_to_string(&path) else { continue };
                    for (n, line) in text.lines().enumerate() {
                        if line.contains("creation_flags(") {
                            hits.push(format!("{}:{}", path.display(), n + 1));
                        }
                    }
                }
            }
        }

        let mut hits = Vec::new();
        walk(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src").as_path(), &mut hits);
        assert!(
            hits.is_empty(),
            "`creation_flags` replaces the flag word rather than OR-ing into it, so calling it \
             outside `proc.rs` drops CREATE_NO_WINDOW and flashes a console window on Windows. \
             Use `proc::with_flags`, which ORs. Found at: {hits:?}",
        );
    }
}
