//! How to start Claude Code or Codex for one account, and how to sign it in.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use anyhow::Context;

use crate::store::{Account, Tool};

/// The adapter versions Pontra is tested with.
pub const CLAUDE_AGENT_ACP_VERSION: &str = "0.118.1";

/// How to start the agent process.
#[derive(Debug, Clone)]
pub struct AgentCommand {
    pub program: OsString,
    pub args: Vec<OsString>,
    pub env: Vec<(OsString, OsString)>,
}

impl AgentCommand {
    /// `data_dir` is Pontra's own folder: Codex runs from a home inside it.
    pub fn for_account(account: &Account, data_dir: &Path) -> anyhow::Result<Self> {
        match account.tool {
            Tool::Claude => Self::claude(account.home.as_deref()),
            // Codex runs through its own CLI: see `crate::codex_exec`.
            Tool::Codex => {
                let _ = data_dir;
                anyhow::bail!("Codex runs through codex_exec, not an ACP adapter")
            }
        }
    }

    /// Claude Code through `claude-agent-acp`, on the `claude` CLI the person
    /// already installed. `PONTRA_CLAUDE_ACP` names a standalone adapter (the
    /// app's sidecar); without it, `npx` fetches the pinned version.
    fn claude(home: Option<&Path>) -> anyhow::Result<Self> {
        let claude = cli_path(Tool::Claude).context("Claude Code is not installed")?;
        let mut env: Vec<(OsString, OsString)> = vec![("CLAUDE_CODE_EXECUTABLE".into(), claude.into_os_string())];
        if let Some(home) = home {
            env.push(("CLAUDE_CONFIG_DIR".into(), home.as_os_str().to_owned()));
        }
        Ok(adapter("PONTRA_CLAUDE_ACP", &format!("@agentclientprotocol/claude-agent-acp@{CLAUDE_AGENT_ACP_VERSION}"), vec![], env))
    }
}

/// Everything Codex may use for a website's task. Written into a home folder
/// Pontra owns, so the person's own Codex setup (their MCP servers, ChatGPT
/// apps, plugins, hooks, skills, AGENTS.md) never reaches a website.
pub const CODEX_CONFIG: &str = r#"# Written by Pontra. Codex runs website tasks with this file only.
sandbox_mode = "read-only"
approval_policy = "never"
web_search = "disabled"
project_doc_max_bytes = 0
include_apply_patch_tool = false
check_for_update_on_startup = false

[sandbox_workspace_write]
network_access = false

[history]
persistence = "none"

[features]
apps = false
browser_use = false
browser_use_external = false
browser_use_full_cdp_access = false
computer_use = false
in_app_browser = false
plugins = false
remote_plugin = false
hooks = false
shell_tool = false
unified_exec = false
shell_snapshot = false
image_generation = false
view_image = false
multi_agent = false
skill_search = false
skill_mcp_dependency_install = false
tool_suggest = false
goals = false
sleep_tool = false
workspace_dependencies = false
worktrees = false
realtime_conversation = false
in_app_local_automation = false
browser_annotation_api = false
tool_call_mcp_elicitation = false
# Code mode stays on: these models reach every tool, Pontra's included,
# through it. It is a bare JavaScript sandbox with no file, network or
# process access, and the shell and patch tools it could call are off.
"#;

/// Codex's login folder for an account: the one it signed in with, or `~/.codex`.
pub fn codex_login_home(home: Option<&Path>) -> Option<PathBuf> {
    if let Some(home) = home {
        return Some(home.to_owned());
    }
    if let Some(env) = std::env::var_os("CODEX_HOME") {
        return Some(PathBuf::from(env));
    }
    let user = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
    Some(PathBuf::from(user).join(".codex"))
}

/// Prepares `<data>/agents/codex/<account>`: Pontra's config plus the
/// account's login (`auth.json`), linked so token refreshes reach both.
pub fn codex_run_home(data_dir: &Path, account_id: &str, home: Option<&Path>) -> anyhow::Result<PathBuf> {
    let run_home = data_dir.join("agents").join("codex").join(account_id);
    std::fs::create_dir_all(&run_home)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&run_home, std::fs::Permissions::from_mode(0o700));
    }
    std::fs::write(run_home.join("config.toml"), CODEX_CONFIG)?;
    let login = codex_login_home(home).context("Couldn't find Codex's login folder")?.join("auth.json");
    anyhow::ensure!(login.exists(), "Codex is not signed in for this account");
    let auth = run_home.join("auth.json");
    let _ = std::fs::remove_file(&auth);
    #[cfg(unix)]
    std::os::unix::fs::symlink(&login, &auth)?;
    #[cfg(windows)]
    if std::os::windows::fs::symlink_file(&login, &auth).is_err() {
        std::fs::copy(&login, &auth)?;
    }
    Ok(run_home)
}

fn adapter(var: &str, package: &str, extra: Vec<OsString>, env: Vec<(OsString, OsString)>) -> AgentCommand {
    if let Some(program) = std::env::var_os(var) {
        return AgentCommand { program, args: extra, env };
    }
    let mut args: Vec<OsString> = vec!["-y".into(), package.into()];
    args.extend(extra);
    AgentCommand { program: npx().into_os_string(), args, env }
}

fn npx() -> PathBuf {
    which::which_in("npx", Some(crate::util_path::search_path()), std::env::current_dir().unwrap_or_default())
        .unwrap_or_else(|_| PathBuf::from(if cfg!(windows) { "npx.cmd" } else { "npx" }))
}

/// Where the tool's CLI is, if it is installed.
pub fn cli_path(tool: Tool) -> Option<PathBuf> {
    let name = match tool {
        Tool::Claude => "claude",
        Tool::Codex => "codex",
    };
    let cwd = std::env::current_dir().unwrap_or_default();
    which::which_in(name, Some(crate::util_path::search_path()), cwd).ok()
}

/// The command that signs an account in (opens the browser).
pub fn login_command(tool: Tool, home: Option<&Path>) -> anyhow::Result<tokio::process::Command> {
    let cli = cli_path(tool).with_context(|| format!("{} is not installed", tool.name()))?;
    let mut command = tokio::process::Command::new(cli);
    match tool {
        Tool::Claude => {
            command.args(["auth", "login"]);
            if let Some(home) = home {
                command.env("CLAUDE_CONFIG_DIR", home);
            }
        }
        Tool::Codex => {
            command.arg("login");
            if let Some(home) = home {
                command.env("CODEX_HOME", home);
            }
        }
    }
    Ok(command)
}

/// The command that installs a tool with its official installer.
pub fn install_command(tool: Tool) -> tokio::process::Command {
    match tool {
        Tool::Claude if cfg!(windows) => {
            let mut c = tokio::process::Command::new("powershell");
            c.args(["-NoProfile", "-Command", "irm https://claude.ai/install.ps1 | iex"]);
            c
        }
        Tool::Claude => {
            let mut c = tokio::process::Command::new("bash");
            c.args(["-c", "curl -fsSL https://claude.ai/install.sh | bash"]);
            c
        }
        Tool::Codex => {
            let mut c = tokio::process::Command::new(npm());
            c.args(["install", "-g", "@openai/codex"]);
            c
        }
    }
}

fn npm() -> PathBuf {
    which::which_in("npm", Some(crate::util_path::search_path()), std::env::current_dir().unwrap_or_default())
        .unwrap_or_else(|_| PathBuf::from(if cfg!(windows) { "npm.cmd" } else { "npm" }))
}
