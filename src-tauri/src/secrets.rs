//! Credentials, in the OS-native store.
//!
//! Three calls — [`get_secret`], [`set_secret`], [`delete_secret`] — over a key built by one of the
//! functions at the bottom of this file, one item per credential. On macOS they go through Apple's
//! `security`, so that an update of an app without an Apple certificate is not a stranger to its own
//! passwords (see `keychain`); elsewhere through `keyring`. **Once releases carry a Developer ID**,
//! macOS can use `keyring` too, with items only the app may read: the certificate is what stays the
//! same between updates.
//!
//! **What the session cache buys.** Values read or written stay in memory for the life of the
//! process, so nothing goes back to the OS store twice. A missing entry is cached as `None` too —
//! "is a token saved?" is asked as often as "what is it?" — but a read that *errors* is deliberately
//! not cached, so the next attempt asks again rather than inheriting a false miss. The trade is that
//! tokens are resident in the process rather than only for the length of a request.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, OnceLock};

use keyring::Entry;

/// The tests write to a real OS credential store, so they get a service of their own; so does a
/// profile opened through `DBFLOW_HOME` (see `paths::credential_service`).
fn service() -> &'static str {
    static SERVICE: OnceLock<String> = OnceLock::new();
    SERVICE.get_or_init(|| {
        if cfg!(test) {
            format!("{}.test", crate::paths::IDENTIFIER)
        } else {
            crate::paths::credential_service()
        }
    })
}

fn entry(key: &str) -> Result<Entry, String> {
    Entry::new(service(), key).map_err(|e| e.to_string())
}

/// What every error of the credential store starts with, so the window can tell "your keychain is
/// locked" from "the server refused you" and offer a password for this session only.
pub const STORE_ERROR: &str = "credential-store:";

fn store_error(error: impl std::fmt::Display) -> String {
    format!("{STORE_ERROR}{error}")
}

/// Secrets the user chose not to save, or could not: memory only, gone when the app closes. Checked
/// before the store, so a locked keychain is never asked for one of these.
fn session_only() -> MutexGuard<'static, HashMap<String, String>> {
    static VALUES: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    VALUES.get_or_init(Default::default).lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Keeps a secret for this session without writing it anywhere. An empty value is a value: "this
/// connection has no password, don't ask the store".
pub fn set_session_secret(key: &str, value: &str) {
    session_only().insert(key.to_string(), value.to_string());
}

/// The most one item is trusted with. Windows' store refuses more than 2560 bytes, and counts two for
/// each letter; Microsoft's refresh tokens go over it.
const LONGEST: usize = 1200;

/// [`set_secret`] for a value of any length, in as many items as it takes. The first says how many.
pub fn set_long(key: &str, value: &str) -> Result<(), String> {
    for (name, part) in parts(key, value) {
        set_secret(&name, &part)?;
    }
    Ok(())
}

/// [`set_session_secret`], likewise.
pub fn set_session_long(key: &str, value: &str) {
    for (name, part) in parts(key, value) {
        set_session_secret(&name, &part);
    }
}

fn parts(key: &str, value: &str) -> Vec<(String, String)> {
    let letters: Vec<char> = value.chars().collect();
    let pieces: Vec<String> = letters.chunks(LONGEST).map(|piece| piece.iter().collect()).collect();
    let mut all: Vec<(String, String)> =
        pieces.iter().enumerate().skip(1).map(|(at, piece)| (format!("{key}#{at}"), piece.clone())).collect();
    // Last, so that it never announces pieces that are not there yet.
    let first = pieces.first().map(String::as_str).unwrap_or_default();
    all.push((key.to_string(), format!("{}|{first}", pieces.len().max(1))));
    all
}

pub fn get_long(key: &str) -> Result<Option<String>, String> {
    let Some(first) = get_secret(key)? else { return Ok(None) };
    let Some((count, value)) = first.split_once('|') else { return Ok(None) };
    let mut value = value.to_string();
    for at in 1..count.parse().unwrap_or(1usize) {
        match get_secret(&format!("{key}#{at}"))? {
            Some(piece) => value.push_str(&piece),
            None => return Ok(None),
        }
    }
    Ok(Some(value))
}

pub fn delete_long(key: &str) -> Result<(), String> {
    let count = get_secret(key)?.and_then(|first| first.split_once('|')?.0.parse().ok()).unwrap_or(1usize);
    for at in 1..count {
        delete_secret(&format!("{key}#{at}"))?;
    }
    delete_secret(key)
}

/// Everything read or written this session.
#[derive(Default)]
struct Store {
    values: HashMap<String, Option<String>>,
}

fn store() -> &'static Mutex<Store> {
    static STORE: OnceLock<Mutex<Store>> = OnceLock::new();
    STORE.get_or_init(Default::default)
}

/// A panic anywhere while this lock is held would poison it; what it guards is still good.
fn locked() -> MutexGuard<'static, Store> {
    store().lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The one item every secret used to live in on macOS, as a JSON map. Reading it asks for the login
/// password, and that is the last time: what it holds moves to items of their own.
#[cfg(target_os = "macos")]
const FORMER_VAULT_ACCOUNT: &str = "dbflow-secrets";

/// Moves the former item's contents, once per process. Before anything else touches the store: a
/// credential deleted while the old item still held it would come back.
#[cfg(target_os = "macos")]
fn move_former_vault() -> Result<(), String> {
    static MOVED: Mutex<bool> = Mutex::new(false);
    let mut moved = MOVED.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if !*moved {
        empty_former_vault()?;
        *moved = true;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn empty_former_vault() -> Result<(), String> {
    let vault = entry(FORMER_VAULT_ACCOUNT)?;
    match vault.get_password() {
        Ok(raw) => {
            // Not taken for an empty one when it can't be read: deleting it discards every credential
            // in it, so it is named and left for the user to look at.
            let map: HashMap<String, String> = serde_json::from_str(&raw).map_err(|e| {
                format!("the Keychain item \"{FORMER_VAULT_ACCOUNT}\" under \"{}\" could not be read: {e}", service())
            })?;
            for (key, value) in map {
                // Never over an item of its own: that value is the newer one.
                if read_item(&key)?.is_none() {
                    write_item(&key, &value)?;
                }
            }
            vault.delete_credential().map_err(|e| e.to_string())
        }
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(not(target_os = "macos"))]
fn move_former_vault() -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "macos")]
fn read_item(key: &str) -> Result<Option<String>, String> {
    crate::keychain::read(service(), key)
}

#[cfg(not(target_os = "macos"))]
fn read_item(key: &str) -> Result<Option<String>, String> {
    match entry(key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(target_os = "macos")]
fn write_item(key: &str, value: &str) -> Result<(), String> {
    crate::keychain::write(service(), key, value)
}

#[cfg(not(target_os = "macos"))]
fn write_item(key: &str, value: &str) -> Result<(), String> {
    entry(key)?.set_password(value).map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
fn delete_item(key: &str) -> Result<(), String> {
    crate::keychain::delete(service(), key)
}

#[cfg(not(target_os = "macos"))]
fn delete_item(key: &str) -> Result<(), String> {
    match entry(key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn stored_set(key: &str, value: &str) -> Result<(), String> {
    move_former_vault()?;
    write_item(key, value)?;
    locked().values.insert(key.to_string(), Some(value.to_string()));
    Ok(())
}

fn stored_get(key: &str) -> Result<Option<String>, String> {
    if let Some(hit) = locked().values.get(key) {
        return Ok(hit.clone());
    }
    move_former_vault()?;
    let value = read_item(key)?;
    // `or_insert`, not `insert`: the lock is not held across the read above, so a `set_secret` from
    // another thread may have landed in the meantime — and that value is the newer one.
    Ok(locked().values.entry(key.to_string()).or_insert(value).clone())
}

fn stored_delete(key: &str) -> Result<(), String> {
    move_former_vault()?;
    delete_item(key)?;
    locked().values.insert(key.to_string(), None);
    Ok(())
}

/// Stores a secret in the OS credential store. There is no plain-text fallback: when the store
/// can't be written, this fails and nothing is kept.
pub fn set_secret(key: &str, value: &str) -> Result<(), String> {
    stored_set(key, value).map_err(store_error)?;
    session_only().remove(key);
    Ok(())
}

pub fn get_secret(key: &str) -> Result<Option<String>, String> {
    if let Some(value) = session_only().get(key) {
        return Ok(Some(value.clone()));
    }
    stored_get(key).map_err(store_error)
}

pub fn delete_secret(key: &str) -> Result<(), String> {
    session_only().remove(key);
    stored_delete(key).map_err(store_error)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// `Store` is process-global, and so is the OS store underneath it.
    pub(crate) fn serially() -> MutexGuard<'static, ()> {
        static ORDER: OnceLock<Mutex<()>> = OnceLock::new();
        ORDER.get_or_init(Default::default).lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Drops one key from the session cache so a test exercises the OS store itself.
    fn forget(key: &str) {
        locked().values.remove(key);
    }

    /// Leaves no item behind.
    pub(crate) fn drop_test_store() {
        locked().values.clear();
        #[cfg(target_os = "macos")]
        crate::keychain::delete_all(service());
    }

    #[test]
    fn roundtrip() {
        let _order = serially();
        let key = "db-password:diagnostic-test".to_string();
        set_secret(&key, "hello-123").expect("set_secret failed");
        // Evict first, so this exercises the OS store itself rather than the session cache
        // sitting in front of it.
        forget(&key);
        let got = get_secret(&key).expect("get_secret errored");
        assert_eq!(got, Some("hello-123".to_string()));
        delete_secret(&key).expect("delete_secret failed");
        forget(&key);
        assert_eq!(get_secret(&key).expect("get_secret errored"), None);
        drop_test_store();
    }

    /// Passwords saved by a version that kept them in one item move to their own, and that item goes.
    /// The names and values are those that would confuse `security` if they reached it as they are.
    #[cfg(target_os = "macos")]
    #[test]
    fn the_former_vault_is_moved_and_awkward_secrets_survive() {
        let _order = serially();
        drop_test_store();
        let vault = entry(FORMER_VAULT_ACCOUNT).unwrap();
        vault.set_password(r#"{"db-password:antes":"de antes","db-password:nueva":"la vieja"}"#).unwrap();
        write_item("db-password:nueva", "la nueva").unwrap();
        // Not through `get_secret`: the process may have looked for the old item already.
        empty_former_vault().unwrap();
        assert!(matches!(vault.get_password(), Err(keyring::Error::NoEntry)));
        assert_eq!(get_secret("db-password:nueva").unwrap().as_deref(), Some("la nueva"));
        assert_eq!(get_secret("db-password:antes").unwrap().as_deref(), Some("de antes"));

        let long = "clave ñ 日本 \" \\ $HOME\n".repeat(500);
        for (key, value) in
            [("con \"comillas\" \\ y ñ", "\n"), ("vacía", ""), ("larga", long.as_str()), ("larga", "corta")]
        {
            set_secret(key, value).unwrap();
            forget(key);
            assert_eq!(get_secret(key).unwrap().as_deref(), Some(value), "{key}");
        }
        assert!(set_secret("con\nsalto", "x").is_err());
        delete_secret("larga").unwrap();
        forget("larga");
        assert_eq!(get_secret("larga").unwrap(), None);
        drop_test_store();
    }

    /// A key never written to the OS store still reads back once cached.
    #[test]
    fn reads_are_served_from_the_session_cache() {
        let _order = serially();
        let key = "db-password:cache-only-test".to_string();
        {
            locked().values.insert(key.clone(), Some("cached-value".to_string()));
        }
        assert_eq!(get_secret(&key).expect("get_secret errored"), Some("cached-value".to_string()));
        drop_test_store();
    }

    /// Longer than one item can be on Windows, in letters that are not one byte each.
    #[test]
    fn a_long_secret_takes_as_many_items_as_it_needs() {
        let _order = serially();
        let key = "entra-token:long-test";
        let value = "ñ|".repeat(1300);
        set_long(key, &value).unwrap();
        assert_eq!(get_secret("entra-token:long-test#2").unwrap().map(|part| part.chars().count()), Some(200));
        assert_eq!(get_long(key).unwrap(), Some(value));
        set_long(key, "short").unwrap();
        assert_eq!(get_long(key).unwrap().as_deref(), Some("short"));
        delete_long(key).unwrap();
        assert_eq!(get_long(key).unwrap(), None);
        drop_test_store();
    }

    /// A session-only secret is served without the store ever hearing of it, and saving for real
    /// replaces it.
    #[test]
    fn a_session_secret_never_reaches_the_store() {
        let _order = serially();
        let key = "db-password:session-only-test";
        set_session_secret(key, "temporal");
        assert_eq!(get_secret(key).unwrap().as_deref(), Some("temporal"));
        assert_eq!(stored_get(key).unwrap(), None);
        set_secret(key, "guardada").unwrap();
        assert_eq!(get_secret(key).unwrap().as_deref(), Some("guardada"));
        delete_secret(key).unwrap();
        assert_eq!(get_secret(key).unwrap(), None);
        drop_test_store();
    }
}
