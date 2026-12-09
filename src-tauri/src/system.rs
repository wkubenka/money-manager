use std::process::Command;
use tauri::Manager;

/// Converts an smbfs mount source such as `//user@host/Share` into `smb://host/Share`.
pub fn smb_url_from_mount_source(src: &str) -> Option<String> {
    let rest = src.strip_prefix("//")?;
    let (authority, share) = rest.split_once('/')?;
    let host = authority.rsplit('@').next().unwrap_or(authority);
    if host.is_empty() || share.is_empty() {
        return None;
    }
    Some(format!("smb://{host}/{share}"))
}

#[cfg(target_os = "macos")]
fn smb_source_for_path(path: &str) -> Option<String> {
    use std::ffi::{CStr, CString};
    let c_path = CString::new(path).ok()?;
    let mut stat: libc::statfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statfs(c_path.as_ptr(), &mut stat) } != 0 {
        return None;
    }
    let fs_type = unsafe { CStr::from_ptr(stat.f_fstypename.as_ptr()) }.to_string_lossy();
    if fs_type != "smbfs" {
        return None;
    }
    let from = unsafe { CStr::from_ptr(stat.f_mntfromname.as_ptr()) }.to_string_lossy();
    smb_url_from_mount_source(&from)
}

#[cfg(not(target_os = "macos"))]
fn smb_source_for_path(_path: &str) -> Option<String> {
    None
}

fn computer_name() -> String {
    let scutil = Command::new("scutil").args(["--get", "ComputerName"]).output();
    if let Ok(out) = scutil {
        let name = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if out.status.success() && !name.is_empty() {
            return name;
        }
    }
    Command::new("hostname")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "Unknown computer".to_string())
}

fn run_open(command: &mut Command) -> Result<(), String> {
    let status = command.status().map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("open failed".to_string())
    }
}

fn open_smb(url: &str) -> Result<(), String> {
    if !url.starts_with("smb://") {
        return Err("Only smb:// URLs can be opened".to_string());
    }
    run_open(Command::new("open").arg(url))
}

#[tauri::command(async)]
pub fn sys_computer_name() -> String {
    computer_name()
}

#[tauri::command(async)]
pub fn sys_working_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("working");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn sys_volume_smb_source(path: String) -> Option<String> {
    smb_source_for_path(&path)
}

#[tauri::command]
pub fn sys_open_smb(url: String) -> Result<(), String> {
    open_smb(&url)
}

#[tauri::command]
pub fn sys_reveal(path: String) -> Result<(), String> {
    run_open(Command::new("open").arg("-R").arg(&path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn smb_url_strips_user() {
        assert_eq!(
            smb_url_from_mount_source("//user@nas.local/Finance"),
            Some("smb://nas.local/Finance".to_string())
        );
    }

    #[test]
    fn smb_url_without_user() {
        assert_eq!(
            smb_url_from_mount_source("//nas.local/Finance"),
            Some("smb://nas.local/Finance".to_string())
        );
    }

    #[test]
    fn smb_url_rejects_local_device() {
        assert_eq!(smb_url_from_mount_source("/dev/disk3s1"), None);
    }

    #[test]
    fn open_smb_rejects_other_schemes() {
        assert!(open_smb("https://example.com").is_err());
    }
}
