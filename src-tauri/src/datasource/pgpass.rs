//! PostgreSQL's password file: `~/.pgpass`, or `%APPDATA%\\postgresql\\pgpass.conf` on Windows — the
//! one `psql` and `pg_dump` read. One line per server, `host:port:database:user:password`, `*`
//! standing for anything, and the first line that matches wins.

use std::path::PathBuf;

use super::DbConnectionConfig;

fn path() -> Option<PathBuf> {
    if let Some(named) = std::env::var_os("PGPASSFILE").filter(|value| !value.is_empty()) {
        return Some(PathBuf::from(named));
    }
    if cfg!(windows) {
        std::env::var_os("APPDATA").map(|base| PathBuf::from(base).join("postgresql").join("pgpass.conf"))
    } else {
        std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".pgpass"))
    }
}

/// The password for a connection, or what is missing for there to be one.
pub fn password(config: &DbConnectionConfig, database: Option<&str>) -> Result<String, String> {
    let path = path().ok_or("The PostgreSQL password file can't be located: this account has no home folder.")?;
    let shown = path.display();
    let text = std::fs::read_to_string(&path)
        .map_err(|error| format!("The PostgreSQL password file {shown} can't be read: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // `psql` ignores such a file too, with a warning nobody would see here.
        if std::fs::metadata(&path).is_ok_and(|meta| meta.permissions().mode() & 0o077 != 0) {
            return Err(format!(
                "{shown} can be read by other users of this computer, so PostgreSQL's rules say not to use it. \
                 Run chmod 600 on it."
            ));
        }
    }
    let user = config.user.trim();
    let database = database.filter(|d| !d.is_empty()).unwrap_or(config.database.trim());
    // PostgreSQL's own default: the database named like the user.
    let database = if database.is_empty() { user } else { database };
    let (host, port) = (config.host.trim(), config.effective_port());
    find(&text, [host, &port.to_string(), database, user])
        .ok_or_else(|| format!("{shown} has no line for {host}:{port}, database {database}, user {user}."))
}

fn find(text: &str, wanted: [&str; 4]) -> Option<String> {
    text.lines().filter(|line| !line.starts_with('#')).find_map(|line| {
        let parts = split(line);
        let (password, key) = parts.split_last().filter(|(_, key)| key.len() == 4)?;
        key.iter().zip(wanted).all(|(part, wanted)| part == "*" || part == wanted).then(|| password.clone())
    })
}

/// The five parts of a line. A backslash keeps the `:` or `\` after it; the password is the rest.
fn split(line: &str) -> Vec<String> {
    let mut parts = vec![String::new()];
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        match c {
            ':' if parts.len() < 5 => parts.push(String::new()),
            '\\' => parts.last_mut().expect("never empty").extend(chars.next()),
            _ => parts.last_mut().expect("never empty").push(c),
        }
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_line_that_matches_wins() {
        let text = "# prod\ndb.prod:5432:shop:ana:one\ndb.prod:*:*:ana:two\\:2\n*:*:*:*:last\nnot a line";
        let find = |wanted| find(text, wanted);
        assert_eq!(find(["db.prod", "5432", "shop", "ana"]).as_deref(), Some("one"));
        assert_eq!(find(["db.prod", "6432", "shop", "ana"]).as_deref(), Some("two:2"));
        assert_eq!(find(["other", "5432", "shop", "leo"]).as_deref(), Some("last"));
        assert_eq!(super::find("a:1:b:c:d", ["x", "1", "b", "c"]), None);
    }
}
