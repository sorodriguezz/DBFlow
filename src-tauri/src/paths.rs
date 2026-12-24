//! Where DBFlow keeps its files, and where it was installed.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The bundle identifier, and the name every folder and credential of this app is filed under.
pub const IDENTIFIER: &str = "dev.sorodriguezz.dbflow";

/// Points the app at another folder, for a test or a second profile. It also moves its credentials
/// to a service of their own (see [`credential_service`]), so a profile under test never reads or
/// writes the real one's passwords.
pub const HOME_VAR: &str = "DBFLOW_HOME";

/// Whether this run is on a profile of its own rather than the user's.
pub fn is_apart() -> bool {
    home_override().is_some()
}

fn home_override() -> Option<PathBuf> {
    std::env::var_os(HOME_VAR).filter(|value| !value.is_empty()).map(PathBuf::from)
}

/// The app's own folder: its SQLite file, the downloaded drivers, Java and DuckDB.
///
/// `~/Library/Application Support/…` on macOS, `%LOCALAPPDATA%\…` on Windows, `~/.local/share/…` on
/// Linux. The *local* data folder on Windows, because a roaming profile must not carry a JVM.
pub fn state_dir() -> PathBuf {
    home_override().unwrap_or_else(|| {
        dirs::data_local_dir().or_else(dirs::home_dir).unwrap_or_else(std::env::temp_dir).join(IDENTIFIER)
    })
}

/// The service the credential store files this profile's secrets under.
pub fn credential_service() -> String {
    use sha2::{Digest, Sha256};
    match home_override() {
        Some(home) => {
            let digest = Sha256::digest(home.to_string_lossy().as_bytes());
            format!("{IDENTIFIER}.{}", &hex::encode(digest)[..12])
        }
        None => IDENTIFIER.to_string(),
    }
}

static RESOURCES: OnceLock<PathBuf> = OnceLock::new();

/// Records the folder Tauri unpacked the bundle's resources into. Called once, at startup.
///
/// Simplified because Windows answers with a verbatim `\\?\C:\…` path, which the JVM reads as a
/// server name when it is on the class path.
pub fn set_resource_dir(dir: &Path) {
    let _ = RESOURCES.set(dunce::simplified(dir).to_path_buf());
}

pub fn resource_dir() -> Option<&'static Path> {
    RESOURCES.get().map(PathBuf::as_path)
}
