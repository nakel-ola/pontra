//! How to start Claude Code or Codex for one account, and how to sign it in.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use anyhow::Context;

use crate::store::{Account, Tool};

/// The adapter versions Pontra is tested with.
pub const CLAUDE_AGENT_ACP_VERSION: &str = "0.118.1";
pub const CODEX_ACP_VERSION: &str = "0.16.0";

/// How to start the agent process.
#[derive(Debug, Clone)]
pub struct AgentCommand {
    pub program: OsString,
    pub args: Vec<OsString>,
    pub env: Vec<(OsString, OsString)>,
}

impl AgentCommand {
    pub fn for_account(account: &Account) -> anyhow::Result<Self> {
        match account.tool {
            Tool::Claude => Self::claude(account.home.as_deref()),
            Tool::Codex => Self::codex(account.home.as_deref()),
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

    /// Codex through `codex-acp`. Codex's own shell and file tools stay inside a
    /// read-only sandbox in an empty folder, and every command needs approval,
    /// which Pontra refuses (see [`crate::permissions`]).
    fn codex(home: Option<&Path>) -> anyhow::Result<Self> {
        cli_path(Tool::Codex).context("Codex is not installed")?;
        let mut env: Vec<(OsString, OsString)> = vec![];
        if let Some(home) = home {
            env.push(("CODEX_HOME".into(), home.as_os_str().to_owned()));
        }
        let config = [
            "sandbox_mode=\"read-only\"",
            "approval_policy=\"untrusted\"",
            "tools.web_search=false",
            "sandbox_workspace_write.network_access=false",
            "project_doc_max_bytes=0",
        ];
        let args = config.iter().flat_map(|c| ["-c".into(), OsString::from(*c)]).collect();
        Ok(adapter("PONTRA_CODEX_ACP", &format!("@zed-industries/codex-acp@{CODEX_ACP_VERSION}"), args, env))
    }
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
    which::which_in("npx", Some(crate::util_path::search_path()), std::env::current_dir().unwrap_or_default()).unwrap_or_else(|_| PathBuf::from(if cfg!(windows) { "npx.cmd" } else { "npx" }))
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
    which::which_in("npm", Some(crate::util_path::search_path()), std::env::current_dir().unwrap_or_default()).unwrap_or_else(|_| PathBuf::from(if cfg!(windows) { "npm.cmd" } else { "npm" }))
}
