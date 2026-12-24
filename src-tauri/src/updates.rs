//! New versions of the app, from the releases of its repository.
//!
//! What is downloaded is only installed if it carries the signature of whoever publishes the app, over
//! that very version: the public half of the key is in `tauri.conf.json`. Nothing about the user is sent.

use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Error, Update, Updater, UpdaterExt};

/// The one that was found, with its package once it is here, until it is installed or another check says
/// otherwise.
#[derive(Default)]
pub struct Found(Mutex<Option<(Update, Option<Vec<u8>>)>>);

/// Another place to look in, and the key of what is there: `<address> <public key>`. Only for the tests.
fn elsewhere() -> Option<(tauri::Url, String)> {
    if !cfg!(debug_assertions) {
        return None;
    }
    let both = std::env::var("DBFLOW_UPDATES").ok()?;
    let (address, key) = both.split_once(' ')?;
    Some((address.parse().ok()?, key.to_string()))
}

/// Whether this build replaces itself: not one that somebody is working on.
pub fn enabled() -> bool {
    elsewhere().is_some() || !cfg!(debug_assertions)
}

fn updater(app: &AppHandle) -> Result<Updater, Error> {
    let builder = app.updater_builder().timeout(Duration::from_secs(30));
    let builder = match elsewhere() {
        Some((address, key)) => builder.endpoints(vec![address])?.pubkey(key),
        None => builder,
    };
    // On Windows the installer takes over and this process ends there and then.
    let ending = app.clone();
    builder.on_before_exit(move || crate::close_everything(&ending)).build()
}

/// What it was, in words of the app's own.
fn why(error: Error) -> String {
    match error {
        Error::ReleaseNotFound | Error::TargetNotFound(_) | Error::TargetsNotFound(_) => {
            "There is no published version for this system yet".into()
        }
        Error::Reqwest(_) | Error::Network(_) => "The releases could not be reached. Is there a connection?".into(),
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => "The download is not signed by DBFlow, so it was not installed".into(),
        other => format!("The new version could not be installed: {other}"),
    }
}

/// The version that could be installed, if there is one newer than this.
#[tauri::command]
pub async fn update_check(app: AppHandle, found: State<'_, Found>) -> Result<Option<String>, String> {
    if !enabled() {
        return Ok(None);
    }
    let update = updater(&app).map_err(why)?.check().await.map_err(why)?;
    let version = update.as_ref().map(|update| update.version.clone());
    let mut kept = found.0.lock().map_err(|e| e.to_string())?;
    // The same one again: what was already downloaded of it still serves.
    if kept.as_ref().map(|(update, _)| &update.version) != version.as_ref() {
        *kept = update.map(|update| (update, None));
    }
    Ok(version)
}

#[derive(Clone, Serialize)]
struct Progress {
    done: u64,
    total: Option<u64>,
}

/// Downloads the one that was found. Installing it is another step: in between, the window asks about
/// what closing would lose, which may have changed while this took.
#[tauri::command]
pub async fn update_download(app: AppHandle, found: State<'_, Found>) -> Result<(), String> {
    let kept =
        found.0.lock().map_err(|e| e.to_string())?.as_ref().map(|(update, bytes)| (update.clone(), bytes.is_some()));
    let (update, here) = kept.ok_or("There is no new version to install")?;
    if here {
        return Ok(());
    }
    let mut done = 0;
    let mut told = 0;
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                // A hundred times is plenty.
                if done - told >= total.unwrap_or(10_000_000) / 100 {
                    told = done;
                    let _ = app.emit("update:progress", Progress { done, total });
                }
            },
            || {},
        )
        .await
        .map_err(why)?;
    *found.0.lock().map_err(|e| e.to_string())? = Some((update, Some(bytes)));
    Ok(())
}

/// Puts the downloaded one in the place of this one and opens it. It only comes back if it could not.
#[tauri::command]
pub async fn update_install(app: AppHandle, found: State<'_, Found>) -> Result<(), String> {
    let kept = found.0.lock().map_err(|e| e.to_string())?.clone();
    let Some((update, Some(bytes))) = kept else { return Err("There is no new version to install".into()) };
    // It moves files, and on some systems asks for a password: not on the thread of the answers.
    tauri::async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|e| e.to_string())?
        .map_err(why)?;
    app.restart()
}
