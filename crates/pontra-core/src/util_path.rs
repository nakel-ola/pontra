//! Finding the AI tools. Apps opened from Finder or a desktop launcher get a
//! short PATH, so Pontra also looks in the login shell's PATH and the usual
//! install folders.

use std::ffi::OsString;
use std::path::PathBuf;

/// Folders the tools' installers use.
pub fn extra_dirs() -> Vec<PathBuf> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default();
    let mut dirs = vec![home.join(".local").join("bin"), home.join(".claude").join("local"), home.join(".npm-global").join("bin")];
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(PathBuf::from(appdata).join("npm"));
        }
    } else {
        dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].map(PathBuf::from));
    }
    dirs
}

/// PATH plus [`extra_dirs`].
pub fn search_path() -> OsString {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    dirs.extend(extra_dirs());
    std::env::join_paths(dirs).unwrap_or_default()
}

/// Adds the login shell's PATH and the install folders to this process's PATH,
/// so child processes (the agent adapters, `npx`) find the tools too.
///
/// Call it first thing in `main`, before any other thread starts.
pub fn widen_path() {
    let mut dirs: Vec<PathBuf> = vec![];
    #[cfg(unix)]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        if let Ok(out) = std::process::Command::new(shell)
            .args(["-ilc", "printf %s \"$PATH\""])
            .stdin(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout).into_owned();
            dirs.extend(std::env::split_paths(&OsString::from(text)));
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    dirs.extend(extra_dirs());
    let mut seen = std::collections::HashSet::new();
    dirs.retain(|d| !d.as_os_str().is_empty() && seen.insert(d.clone()));
    if let Ok(joined) = std::env::join_paths(dirs) {
        // SAFETY: called from `main` before the async runtime or any other thread exists.
        unsafe { std::env::set_var("PATH", joined) };
    }
}
