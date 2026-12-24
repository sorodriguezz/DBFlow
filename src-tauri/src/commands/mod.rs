pub mod app_cmd;
pub mod datafiles_cmd;
pub mod db_cmd;
pub mod messaging_cmd;

/// Asks where to save, offering a name. `None` when the dialog was dismissed.
///
/// The page never names the path: it can only offer a file name, so a bug in it cannot write
/// anywhere the user did not pick.
async fn ask_where(app: &tauri::AppHandle, default_name: &str) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    // A walk through the app by script has nobody to answer the dialog. Only in a debug build.
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("DBFLOW_SAVE_DIR") {
        let name = std::path::Path::new(default_name).file_name()?;
        return Some(std::path::Path::new(&dir).join(name).display().to_string());
    }
    let mut dialog = app.dialog().file().set_file_name(default_name);
    if let Some(extension) = std::path::Path::new(default_name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(extension.to_uppercase(), &[extension]);
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    dialog.save_file(move |file| {
        let _ = tx.send(file.and_then(|p| p.into_path().ok()));
    });
    rx.await.ok().flatten().map(|path| path.display().to_string())
}
