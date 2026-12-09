//! Quitting goes through the frontend, so the open file is written back and its lock released first.
//!
//! Two kinds of quit reach Rust:
//! - Cmd+Q from our menu and the window's close button raise `RunEvent::ExitRequested` (see `lib.rs`).
//! - Dock Quit, logging out, restarting and shutting down ask the app delegate
//!   `applicationShouldTerminate:` instead. tao's delegate doesn't implement it, so those quits
//!   skipped the frontend entirely. `install` adds it: macOS is told to wait, the frontend quits as
//!   usual, and `quit_finished` lets macOS go ahead.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

/// The event the frontend's quit flow listens for.
pub const QUIT_REQUESTED: &str = "app://quit-requested";

/// If the frontend never answers (its webview died, say), macOS gets its answer anyway, so a broken
/// window can't block logout or shutdown. The working copy keeps any unsaved changes.
const REPLY_TIMEOUT: Duration = Duration::from_secs(30);

/// What the frontend and macOS have said about quitting.
#[derive(Default)]
pub struct QuitState {
    /// Set once the frontend's `app://quit-requested` listener is installed.
    frontend_ready: AtomicBool,
    /// macOS is waiting for `replyToApplicationShouldTerminate:`.
    reply_pending: AtomicBool,
}

#[derive(Debug, PartialEq)]
enum Terminate {
    /// Nobody is listening yet (or setup failed): quitting must not depend on the frontend.
    Now,
    /// Hold the quit and ask the frontend to write back and release the file.
    AskFrontend,
    /// Already asked; the frontend's answer covers this request too.
    KeepWaiting,
}

impl QuitState {
    fn mark_frontend_ready(&self) {
        self.frontend_ready.store(true, Ordering::SeqCst);
    }

    /// An exit with no code (Cmd+Q, last window closed) is held for the frontend, but only if it is
    /// there to hear it. The frontend's own exit carries a code and passes through.
    pub fn intercept_exit(&self, code: Option<i32>) -> bool {
        code.is_none() && self.frontend_ready.load(Ordering::SeqCst)
    }

    fn should_terminate(&self) -> Terminate {
        if !self.frontend_ready.load(Ordering::SeqCst) {
            Terminate::Now
        } else if self.reply_pending.swap(true, Ordering::SeqCst) {
            Terminate::KeepWaiting
        } else {
            Terminate::AskFrontend
        }
    }

    /// True if macOS is waiting for an answer; only the first caller gets true.
    fn take_reply(&self) -> bool {
        self.reply_pending.swap(false, Ordering::SeqCst)
    }
}

/// Called by the frontend right after it starts listening for `app://quit-requested`.
#[tauri::command]
pub fn quit_ready(state: tauri::State<QuitState>) {
    state.mark_frontend_ready();
}

/// Called by the frontend once it has written back and released the file.
#[tauri::command]
pub fn quit_finished(app: AppHandle, state: tauri::State<QuitState>) {
    if state.take_reply() {
        macos::reply_terminate(&app);
    } else {
        app.exit(0);
    }
}

/// Adds `applicationShouldTerminate:` to the app delegate. Call it from setup.
pub fn install(app: &AppHandle) {
    macos::install(app);
}

/// What `applicationShouldTerminate:` does, apart from the Objective-C plumbing.
fn on_should_terminate(app: &AppHandle) -> Terminate {
    let decision = app.state::<QuitState>().should_terminate();
    if decision == Terminate::AskFrontend {
        let _ = app.emit(QUIT_REQUESTED, ());
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(REPLY_TIMEOUT);
            if app.state::<QuitState>().take_reply() {
                eprintln!("Astute Money: the window didn't finish quitting in time; quitting anyway.");
                macos::reply_terminate(&app);
            }
        });
    }
    decision
}

mod macos {
    use super::{Terminate, on_should_terminate};
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::{class, msg_send, sel};
    use std::sync::OnceLock;
    use tauri::AppHandle;

    static APP: OnceLock<AppHandle> = OnceLock::new();

    // NSApplicationTerminateReply
    const TERMINATE_NOW: usize = 1;
    const TERMINATE_LATER: usize = 2;

    extern "C-unwind" fn application_should_terminate(_this: &AnyObject, _cmd: Sel, _sender: *mut AnyObject) -> usize {
        let Some(app) = APP.get() else { return TERMINATE_NOW };
        match on_should_terminate(app) {
            Terminate::Now => TERMINATE_NOW,
            Terminate::AskFrontend | Terminate::KeepWaiting => TERMINATE_LATER,
        }
    }

    pub fn install(app: &AppHandle) {
        let _ = APP.set(app.clone());
        unsafe {
            let ns_app: Retained<AnyObject> = msg_send![class!(NSApplication), sharedApplication];
            let delegate: Option<Retained<AnyObject>> = msg_send![&*ns_app, delegate];
            let Some(delegate) = delegate else {
                eprintln!("Astute Money: no app delegate; Dock quit will skip writing back.");
                return;
            };
            let cls = delegate.class() as *const AnyClass as *mut AnyClass;
            let method: extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize = application_should_terminate;
            let imp: Imp = std::mem::transmute(method);
            // NSApplicationTerminateReply (NSUInteger) applicationShouldTerminate:(NSApplication *)sender
            let added = objc2::ffi::class_addMethod(cls, sel!(applicationShouldTerminate:), imp, c"Q@:@".as_ptr());
            if !added.as_bool() {
                eprintln!("Astute Money: the app delegate already answers applicationShouldTerminate:; left as is.");
            }
        }
    }

    /// Tells macOS it may quit now. Must run on the main thread.
    pub fn reply_terminate(app: &AppHandle) {
        let _ = app.run_on_main_thread(|| unsafe {
            let ns_app: Retained<AnyObject> = msg_send![class!(NSApplication), sharedApplication];
            let _: () = msg_send![&*ns_app, replyToApplicationShouldTerminate: true];
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{QuitState, Terminate};

    fn ready() -> QuitState {
        let state = QuitState::default();
        state.mark_frontend_ready();
        state
    }

    #[test]
    fn intercepts_only_codeless_exits_once_the_frontend_is_ready() {
        let waiting = QuitState::default();
        assert!(!waiting.intercept_exit(None));
        assert!(!waiting.intercept_exit(Some(0)));
        assert!(ready().intercept_exit(None));
        assert!(!ready().intercept_exit(Some(0)));
    }

    #[test]
    fn macos_quits_at_once_while_the_frontend_is_not_listening() {
        let state = QuitState::default();
        assert_eq!(state.should_terminate(), Terminate::Now);
        assert!(!state.take_reply());
    }

    #[test]
    fn macos_asks_the_frontend_once_then_keeps_waiting() {
        let state = ready();
        assert_eq!(state.should_terminate(), Terminate::AskFrontend);
        assert_eq!(state.should_terminate(), Terminate::KeepWaiting);
    }

    #[test]
    fn a_held_quit_is_answered_exactly_once() {
        let state = ready();
        state.should_terminate();
        assert!(state.take_reply());
        assert!(!state.take_reply());
    }

    #[test]
    fn a_quit_macos_did_not_hold_exits_the_app_itself() {
        assert!(!ready().take_reply());
    }
}
