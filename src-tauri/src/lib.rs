mod db;
mod files;
mod system;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, RunEvent};

/// Set once the frontend's `app://quit-requested` listener is installed.
struct FrontendReady(AtomicBool);

/// Called by the frontend right after it starts listening for `app://quit-requested`.
#[tauri::command]
fn quit_ready(state: tauri::State<FrontendReady>) {
    state.0.store(true, Ordering::SeqCst);
}

/// An exit with no code (Cmd+Q, Dock quit, last window closed) is held for the frontend to write back first,
/// but only if the frontend is there to hear it. Otherwise the app would be unquittable.
fn should_intercept_exit(code: Option<i32>, frontend_ready: bool) -> bool {
    code.is_none() && frontend_ready
}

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
        .manage(FrontendReady(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![
            quit_ready,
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
            // The frontend's own `exit(0)` carries a code and passes through.
            if let RunEvent::ExitRequested { code, api, .. } = event {
                let ready = app.state::<FrontendReady>().0.load(Ordering::SeqCst);
                if should_intercept_exit(code, ready) {
                    api.prevent_exit();
                    let _ = app.emit("app://quit-requested", ());
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::should_intercept_exit;

    #[test]
    fn intercepts_only_codeless_exits_once_the_frontend_is_ready() {
        assert!(should_intercept_exit(None, true));
        assert!(!should_intercept_exit(None, false));
        assert!(!should_intercept_exit(Some(0), true));
        assert!(!should_intercept_exit(Some(0), false));
    }
}
