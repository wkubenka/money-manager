mod db;
mod files;
mod system;

use std::sync::Mutex;
use tauri::{Emitter, Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_process::init())
        .manage(db::DbState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            db::db_open,
            db::db_close,
            db::db_select,
            db::db_execute,
            db::db_transaction,
            db::db_vacuum_into,
            db::db_inspect,
            files::fs_stat,
            files::fs_copy,
            files::fs_publish,
            files::fs_read_text,
            files::fs_write_text,
            files::fs_remove,
            files::fs_cleanup_temps,
            files::fs_ensure_dir,
            system::sys_computer_name,
            system::sys_working_dir,
            system::sys_volume_smb_source,
            system::sys_open_smb,
            system::sys_reveal,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Cmd+Q and Dock quit arrive with no exit code: hold them so the frontend can write back first.
            // The frontend's own `exit(0)` carries a code and passes through.
            if let RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
                let _ = app.emit("app://quit-requested", ());
            }
        });
}
