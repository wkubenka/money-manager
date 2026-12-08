use serde::Serialize;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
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

fn to_ms(t: SystemTime) -> f64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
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
    File::open(dst).map_err(err)?.sync_all().map_err(err)
}

fn temp_name(target: &Path, instance_id: &str) -> Result<PathBuf, String> {
    let name = target
        .file_name()
        .ok_or_else(|| "Target has no file name".to_string())?
        .to_string_lossy();
    Ok(target.with_file_name(format!(".{name}.tmp-{instance_id}")))
}

pub fn publish(snapshot: &str, target: &str, instance_id: &str) -> Result<FileStat, String> {
    let target_path = Path::new(target);
    let temp = temp_name(target_path, instance_id)?;
    let result = fs::copy(snapshot, &temp)
        .map_err(err)
        .and_then(|_| File::open(&temp).map_err(err)?.sync_all().map_err(err))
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

pub fn write_text(path: &str, text: &str) -> Result<(), String> {
    let mut file = File::create(path).map_err(err)?;
    file.write_all(text.as_bytes()).map_err(err)?;
    file.sync_all().map_err(err)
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

    #[test]
    fn remove_missing_succeeds() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(remove(tmp.path().join("nope").to_str().unwrap()).is_ok());
    }
}
