//! DBFlow: a desktop client for databases, data files and message brokers.
//!
//! Opening the window costs a SQLite file and nothing else. The JVM, DuckDB, a broker client and an
//! AI provider each start on the first thing that needs them, and all of them end with the app.

mod ai;
mod clipboard_text;
mod commands;
mod datasource;
mod db;
mod download;
#[cfg(test)]
mod ipc_tests;
#[cfg(target_os = "macos")]
mod keychain;
mod known_hosts;
mod messaging;
mod migration;
mod net;
mod paths;
mod proc;
mod secret_clipboard;
mod secrets;
mod tools;
mod updates;

use tauri::{AppHandle, Manager};

/// The TLS provider every connection uses.
pub(crate) fn tls_provider() -> rustls::crypto::CryptoProvider {
    // Deprecated in favour of aws-lc-rs, which needs a C toolchain on every target; it still works.
    #[allow(deprecated)]
    rustls::crypto::ring::default_provider()
}

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// The macOS menu, with a Quit that asks first. The system's own item ends the process without a
/// word, which would roll back an open transaction behind the user's back.
#[cfg(target_os = "macos")]
fn menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
    let name = "DBFlow";
    let quit = MenuItem::with_id(app, "quit", format!("Quit {name}"), true, Some("Cmd+Q"))?;
    let about = AboutMetadata { version: Some(env!("DBFLOW_VERSION").into()), ..Default::default() };
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                name,
                true,
                &[
                    &PredefinedMenuItem::about(app, None, Some(about))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::show_all(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &quit,
                ],
            )?,
            // Without an Edit menu, Cmd+C and Cmd+V do nothing in a macOS webview.
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::fullscreen(app, None)?],
            )?,
        ],
    )
}

/// The registry is managed state and the process ends without running destructors: this is what says
/// goodbye to the servers, closes the tunnels and stops the JVM.
fn close_everything(app: &AppHandle) {
    let registry = app.state::<datasource::DbRegistry>();
    datasource::datafiles::run::cancel_all();
    tauri::async_runtime::block_on(async {
        ai::own_model::stop().await;
        datasource::backup::cancel_all().await;
        registry.close_all().await;
    });
    datasource::jvm::shutdown();
    secret_clipboard::clear_on_exit();
}

pub fn run() {
    // Tokio's default workers have 2 MB stacks, which a debug build's large async commands overflow.
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .thread_stack_size(8 * 1024 * 1024)
        .build()
        .expect("the async runtime starts");
    tauri::async_runtime::set(runtime.handle().clone());
    let _ = tls_provider().install_default();

    let builder = tauri::Builder::default();
    // First, so a second launch raises this window instead of opening a rival one on the same file. A
    // profile apart is meant to run beside the real one, so it does not take part.
    let builder = if paths::is_apart() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            for arg in &argv {
                commands::db_cmd::handle_share_link(app, arg);
            }
            show_main_window(app);
        }))
    };
    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Found::default())
        .manage(datasource::DbRegistry::default());
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu).on_menu_event(|app, event| {
        if event.id() == "quit" && !commands::app_cmd::ask_before_closing(app) {
            app.exit(0);
        }
    });

    let app = builder
        .setup(|app| {
            use tauri_plugin_deep_link::DeepLinkExt;
            app.manage(db::open(&paths::state_dir())?);
            if let Ok(dir) = app.path().resource_dir() {
                paths::set_resource_dir(&dir);
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    commands::db_cmd::handle_share_link(&handle, url.as_str());
                }
            });
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    commands::db_cmd::handle_share_link(app.handle(), url.as_str());
                }
            }
            commands::app_cmd::show_even_if_not_drawn(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if commands::app_cmd::ask_before_closing(window.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_cmd::app_info,
            commands::app_cmd::workspaces_list,
            commands::app_cmd::workspace_create,
            commands::app_cmd::workspace_update,
            commands::app_cmd::workspace_delete,
            commands::app_cmd::settings_all,
            commands::app_cmd::settings_set,
            commands::app_cmd::ai_settings_get,
            commands::app_cmd::ai_settings_set,
            commands::app_cmd::ai_set_key,
            commands::app_cmd::ai_test,
            commands::app_cmd::ai_detect,
            commands::app_cmd::ai_models,
            commands::app_cmd::ai_cancel,
            commands::app_cmd::ai_own_models,
            commands::app_cmd::ai_own_bring,
            commands::app_cmd::ai_own_stop,
            commands::app_cmd::ai_own_remove,
            commands::app_cmd::import_preview,
            commands::app_cmd::import_run,
            commands::app_cmd::backup_export,
            commands::app_cmd::ssh_scan_host_key,
            commands::app_cmd::ssh_trust_host_key,
            commands::app_cmd::app_ready,
            commands::app_cmd::app_drawn,
            commands::app_cmd::app_quit,
            updates::update_check,
            updates::update_download,
            updates::update_install,
            commands::app_cmd::save_text_file,
            commands::app_cmd::save_binary_file,
            commands::app_cmd::reveal_path,
            clipboard_text::clipboard_write_text,
            clipboard_text::clipboard_read_text,
            commands::db_cmd::db_load_tree,
            commands::db_cmd::db_create_connection,
            commands::db_cmd::db_update_connection,
            commands::db_cmd::db_delete_connection,
            commands::db_cmd::db_duplicate_connection,
            commands::db_cmd::db_reorder_connections,
            commands::db_cmd::db_reorder_groups,
            commands::db_cmd::db_create_group,
            commands::db_cmd::db_rename_group,
            commands::db_cmd::db_delete_group,
            commands::db_cmd::db_set_connection_group,
            commands::db_cmd::db_set_connection_scope,
            commands::db_cmd::db_shares_of,
            commands::db_cmd::db_move_connection_to_workspace,
            commands::db_cmd::db_set_group_scope,
            commands::db_cmd::db_move_group_to_workspace,
            commands::db_cmd::db_set_password,
            commands::db_cmd::db_has_password,
            commands::db_cmd::db_copy_share_link_with_password,
            commands::db_cmd::db_take_shared_credential_link,
            commands::db_cmd::db_create_console,
            commands::db_cmd::db_update_console,
            commands::db_cmd::db_delete_console,
            commands::db_cmd::db_list_history,
            commands::db_cmd::db_add_history,
            commands::db_cmd::db_delete_history,
            commands::db_cmd::db_clear_history,
            commands::db_cmd::db_connect,
            commands::db_cmd::db_disconnect,
            commands::db_cmd::db_connected,
            commands::db_cmd::db_children,
            commands::db_cmd::db_schema_catalog,
            commands::db_cmd::db_execute,
            commands::db_cmd::db_transaction_state,
            commands::db_cmd::db_open_transactions,
            commands::db_cmd::db_close_console_session,
            commands::db_cmd::db_explain,
            commands::db_cmd::db_table_data,
            commands::db_cmd::db_row_count,
            commands::db_cmd::db_foreign_keys,
            commands::db_cmd::db_schema_objects,
            commands::db_cmd::db_schema_diagram,
            commands::db_cmd::db_preview_edits,
            commands::db_cmd::db_apply_edits,
            commands::db_cmd::db_object_ddl,
            commands::db_cmd::db_export_rows,
            commands::db_cmd::db_csv_inspect,
            commands::db_cmd::db_import_csv,
            commands::db_cmd::db_cancel,
            commands::db_cmd::db_save_xlsx,
            commands::db_cmd::db_statement_writes,
            commands::db_cmd::db_ai_assist,
            commands::db_cmd::db_ai_filter,
            commands::db_cmd::db_entra_accounts,
            commands::db_cmd::db_entra_sign_in,
            commands::db_cmd::db_entra_cancel,
            commands::db_cmd::db_entra_sign_out,
            commands::db_cmd::db_drivers_overview,
            commands::db_cmd::db_drivers_reveal,
            commands::db_cmd::db_driver_download,
            commands::db_cmd::db_driver_versions,
            commands::db_cmd::db_driver_pin_version,
            commands::db_cmd::db_driver_delete_files,
            commands::db_cmd::db_driver_delete_runtime,
            commands::db_cmd::db_driver_settings,
            commands::db_cmd::db_driver_save_settings,
            commands::db_cmd::db_driver_delete_settings,
            commands::db_cmd::db_backup_check,
            commands::db_cmd::db_backup_run,
            commands::db_cmd::db_restore_run,
            commands::db_cmd::db_backup_cancel,
            commands::datafiles_cmd::datafiles_status,
            commands::datafiles_cmd::datafiles_install,
            commands::datafiles_cmd::datafiles_install_cancel,
            commands::datafiles_cmd::datafiles_uninstall,
            commands::datafiles_cmd::datafiles_inspect,
            commands::datafiles_cmd::datafiles_find,
            commands::datafiles_cmd::datafiles_describe,
            commands::datafiles_cmd::datafiles_query,
            commands::datafiles_cmd::datafiles_execute,
            commands::datafiles_cmd::datafiles_profile,
            commands::datafiles_cmd::datafiles_cancel,
            commands::datafiles_cmd::datafiles_export,
            commands::messaging_cmd::messaging_list_connections,
            commands::messaging_cmd::messaging_save_connection,
            commands::messaging_cmd::messaging_delete_connection,
            commands::messaging_cmd::messaging_set_secret,
            commands::messaging_cmd::messaging_has_secret,
            commands::messaging_cmd::messaging_get_overview,
            commands::messaging_cmd::messaging_list_channels,
            commands::messaging_cmd::messaging_list_messages,
            commands::messaging_cmd::messaging_list_groups,
            commands::messaging_cmd::messaging_list_consumer_groups,
            commands::messaging_cmd::messaging_get_consumer_group,
            commands::messaging_cmd::messaging_publish,
            commands::messaging_cmd::messaging_purge_channel,
        ])
        .build(tauri::generate_context!())
        .expect("DBFlow starts");

    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            close_everything(app);
        }
    });
}
