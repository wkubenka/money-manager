use serde::Serialize;
use std::fs::{self, File};
use std::hash::{BuildHasher, Hasher, RandomState};
use std::io::{self, Write};
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub mtime_ms: f64,
    pub size: u64,
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Flushes `file` to disk. `sync_all` is `F_FULLFSYNC` on macOS, which SMB mounts don't support: there it
/// falls back to a plain `fsync`, as SQLite and Go do.
fn sync_file(file: &File) -> Result<(), String> {
    sync_with(
        || file.sync_all(),
        || {
            // SAFETY: the descriptor belongs to `file`, which outlives the call.
            if unsafe { libc::fsync(file.as_raw_fd()) } == 0 {
                Ok(())
            } else {
                Err(io::Error::last_os_error())
            }
        },
    )
    .map_err(err)
}

/// Runs `full`; only if the filesystem can't do a full sync, runs `plain` instead. Other errors are returned.
fn sync_with(
    full: impl FnOnce() -> io::Result<()>,
    plain: impl FnOnce() -> io::Result<()>,
) -> io::Result<()> {
    const UNSUPPORTED: [i32; 4] = [libc::ENOTSUP, libc::EOPNOTSUPP, libc::ENOTTY, libc::EINVAL];
    match full() {
        Err(e) if e.raw_os_error().is_some_and(|code| UNSUPPORTED.contains(&code)) => plain(),
        result => result,
    }
}

/// Whole milliseconds: SMB may report an mtime more precisely right after a write than later, and a change
/// in those digits alone must not look like the other Mac saving.
fn to_ms(t: SystemTime) -> f64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

pub fn stat(path: &str) -> Option<FileStat> {
    let meta = fs::metadata(path).ok()?;
    Some(FileStat {
        mtime_ms: to_ms(meta.modified().ok()?),
        size: meta.len(),
    })
}

pub fn copy_file(src: &str, dst: &str) -> Result<(), String> {
    fs::copy(src, dst).map_err(err)?;
    sync_file(&File::open(dst).map_err(err)?)
}

fn temp_name(target: &Path, suffix: &str) -> Result<PathBuf, String> {
    let name = target
        .file_name()
        .ok_or_else(|| "Target has no file name".to_string())?
        .to_string_lossy();
    Ok(target.with_file_name(format!(".{name}.tmp-{suffix}")))
}

pub fn publish(snapshot: &str, target: &str, instance_id: &str) -> Result<FileStat, String> {
    let target_path = Path::new(target);
    let temp = temp_name(target_path, instance_id)?;
    let result = fs::copy(snapshot, &temp)
        .map_err(err)
        .and_then(|_| sync_file(&File::open(&temp).map_err(err)?))
        .and_then(|_| fs::rename(&temp, target_path).map_err(err));
    if let Err(e) = result {
        let _ = fs::remove_file(&temp);
        return Err(e);
    }
    stat(target).ok_or_else(|| "Published file is unreadable".to_string())
}

pub fn read_text(path: &str) -> Option<String> {
    fs::read_to_string(path).ok()
}

/// Writes a temp file beside `path`, then renames it over `path`: a reader (the other Mac reading the lock)
/// sees the old file or the new one, never a partial one, and a crash mid-write leaves the old one.
pub fn write_text(path: &str, text: &str) -> Result<(), String> {
    let temp = temp_name(Path::new(path), &unique_suffix())?;
    let result = File::create(&temp)
        .and_then(|mut file| file.write_all(text.as_bytes()).map(|_| file))
        .map_err(err)
        .and_then(|file| sync_file(&file))
        .and_then(|_| fs::rename(&temp, path).map_err(err));
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

/// A temp-name suffix no other write in flight has: this process's id and a counter, plus a random part for
/// the other Mac, whose process ids are its own.
fn unique_suffix() -> String {
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let n = WRITES.fetch_add(1, Ordering::Relaxed);
    let random = RandomState::new().build_hasher().finish();
    format!("{}-{n}-{random:016x}", std::process::id())
}

pub fn remove(path: &str) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(err(e)),
    }
}

pub fn cleanup_temps(target: &str, older_than_ms: u64) -> Result<(), String> {
    let target_path = Path::new(target);
    let Some(name) = target_path.file_name() else {
        return Ok(());
    };
    let prefix = format!(".{}.tmp-", name.to_string_lossy());
    let dir = target_path.parent().unwrap_or_else(|| Path::new("."));
    let now = to_ms(SystemTime::now());
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        if !entry.file_name().to_string_lossy().starts_with(&prefix) {
            continue;
        }
        let Ok(modified) = entry.metadata().and_then(|m| m.modified()) else {
            continue;
        };
        if now - to_ms(modified) > older_than_ms as f64 {
            let _ = fs::remove_file(entry.path());
        }
    }
    Ok(())
}

#[tauri::command(async)]
pub fn fs_stat(path: String) -> Option<FileStat> {
    stat(&path)
}

#[tauri::command(async)]
pub fn fs_copy(src: String, dst: String) -> Result<(), String> {
    copy_file(&src, &dst)
}

#[tauri::command(async)]
pub fn fs_publish(snapshot: String, target: String, instance_id: String) -> Result<FileStat, String> {
    publish(&snapshot, &target, &instance_id)
}

#[tauri::command(async)]
pub fn fs_read_text(path: String) -> Option<String> {
    read_text(&path)
}

#[tauri::command(async)]
pub fn fs_write_text(path: String, text: String) -> Result<(), String> {
    write_text(&path, &text)
}

#[tauri::command(async)]
pub fn fs_remove(path: String) -> Result<(), String> {
    remove(&path)
}

#[tauri::command(async)]
pub fn fs_cleanup_temps(target: String, older_than_ms: u64) -> Result<(), String> {
    cleanup_temps(&target, older_than_ms)
}

#[tauri::command(async)]
pub fn fs_ensure_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(path).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use std::time::Duration;

    #[test]
    fn publish_replaces_target_and_leaves_no_temp() {
        let tmp = tempfile::tempdir().unwrap();
        let share = tmp.path().join("Family Share");
        fs::create_dir(&share).unwrap();
        let target = share.join("Our Money's Ünsere.astute");
        fs::write(&target, "old").unwrap();
        let snapshot = tmp.path().join("snapshot.db");
        fs::write(&snapshot, "new contents").unwrap();

        let stat = publish(
            snapshot.to_str().unwrap(),
            target.to_str().unwrap(),
            "inst1",
        )
        .unwrap();

        assert_eq!(fs::read_to_string(&target).unwrap(), "new contents");
        assert_eq!(stat.size, 12);
        let names: Vec<_> = fs::read_dir(&share)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names.len(), 1, "unexpected files: {names:?}");
    }

    #[test]
    fn mtimes_are_whole_milliseconds() {
        // The share reports 100 ns steps; the stat right after a publish may carry finer digits.
        let t = UNIX_EPOCH + Duration::from_nanos(1_796_000_000_123_456_789);
        assert_eq!(to_ms(t), 1_796_000_000_123.0);
    }

    #[test]
    fn stat_missing_is_none() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(stat(tmp.path().join("nope").to_str().unwrap()), None);
    }

    #[test]
    fn cleanup_removes_only_old_temps() {
        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("money.astute");
        let old = tmp.path().join(".money.astute.tmp-old");
        let fresh = tmp.path().join(".money.astute.tmp-fresh");
        let other = tmp.path().join(".other.astute.tmp-old");
        for p in [&old, &fresh, &other, &target] {
            fs::write(p, "x").unwrap();
        }
        let long_ago = SystemTime::now() - Duration::from_secs(3600);
        for p in [&old, &other] {
            File::options()
                .write(true)
                .open(p)
                .unwrap()
                .set_modified(long_ago)
                .unwrap();
        }

        cleanup_temps(target.to_str().unwrap(), 60_000).unwrap();

        assert!(!old.exists());
        assert!(fresh.exists());
        assert!(other.exists());
        assert!(target.exists());
    }

    fn os_error(code: i32) -> io::Result<()> {
        Err(io::Error::from_raw_os_error(code))
    }

    #[test]
    fn sync_uses_full_sync_when_it_works() {
        let mut plain_calls = 0;
        let result = sync_with(
            || Ok(()),
            || {
                plain_calls += 1;
                Ok(())
            },
        );
        assert!(result.is_ok());
        assert_eq!(plain_calls, 0);
    }

    #[test]
    fn sync_falls_back_to_plain_fsync_where_full_sync_is_unsupported() {
        // SMB mounts answer F_FULLFSYNC with ENOTSUP; the others are what other filesystems use for "can't".
        for code in [libc::ENOTSUP, libc::EOPNOTSUPP, libc::ENOTTY, libc::EINVAL] {
            let mut plain_calls = 0;
            let result = sync_with(
                || os_error(code),
                || {
                    plain_calls += 1;
                    Ok(())
                },
            );
            assert!(result.is_ok(), "errno {code}");
            assert_eq!(plain_calls, 1, "errno {code}");
        }
        // The plain fsync's own failure is what's returned.
        let result = sync_with(|| os_error(libc::ENOTSUP), || os_error(libc::EIO));
        assert_eq!(result.unwrap_err().raw_os_error(), Some(libc::EIO));
    }

    #[test]
    fn sync_returns_other_full_sync_errors_without_falling_back() {
        let mut plain_calls = 0;
        let result = sync_with(
            || os_error(libc::EIO),
            || {
                plain_calls += 1;
                Ok(())
            },
        );
        assert_eq!(result.unwrap_err().raw_os_error(), Some(libc::EIO));
        assert_eq!(plain_calls, 0);
    }

    #[test]
    fn write_text_replaces_the_file_whole_and_leaves_no_temp() {
        let tmp = tempfile::tempdir().unwrap();
        let lock = tmp.path().join("money.astute.lock");
        fs::write(&lock, "old lock").unwrap();
        // The other Mac, mid-read: it sees the old file whole, never an emptied or half-written one.
        let mut reader = File::open(&lock).unwrap();

        write_text(lock.to_str().unwrap(), "new lock").unwrap();

        assert_eq!(fs::read_to_string(&lock).unwrap(), "new lock");
        let mut seen = String::new();
        reader.read_to_string(&mut seen).unwrap();
        assert_eq!(seen, "old lock");
        let names: Vec<_> = fs::read_dir(tmp.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["money.astute.lock"]);
    }

    #[test]
    fn remove_missing_succeeds() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(remove(tmp.path().join("nope").to_str().unwrap()).is_ok());
    }
}
