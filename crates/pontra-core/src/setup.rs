//! Setting up the AI tools: what is installed, who is signed in, which models
//! each account offers, and the installer and sign-in commands.

use std::collections::BTreeMap;
use std::process::Stdio;
use std::sync::Arc;

use tokio::io::{AsyncBufReadExt, BufReader};

use crate::accounts;
use crate::agent::{AgentSession, McpAccess, SessionOptions};
use crate::agent_command::{AgentCommand, install_command, login_command};
use crate::engine::{Pontra, ToolStatus};
use crate::mcp::{SiteTool, ToolReply, ToolRunner};
use crate::store::{Account, Tool};

struct NoTools;
impl ToolRunner for NoTools {
    fn call(&self, _: SiteTool, _: serde_json::Value) -> futures_util::future::BoxFuture<'static, ToolReply> {
        Box::pin(async { ToolReply { text: "No tools".into(), is_error: true } })
    }
}

impl Pontra {
    /// Checks both tools and every account. Safe to call often.
    pub async fn refresh_tools(&self) {
        let mut tools = BTreeMap::new();
        for tool in [Tool::Claude, Tool::Codex] {
            let version = accounts::version(tool).await;
            let key = match tool {
                Tool::Claude => "claude",
                Tool::Codex => "codex",
            };
            tools.insert(key.to_owned(), ToolStatus { installed: crate::agent_command::cli_path(tool).is_some(), version });
        }
        self.set_tools(tools);
        for account in self.accounts() {
            if self.refresh_account(&account).await && account.tool == Tool::Codex {
                let _ = self.discover_models(&account).await;
            }
        }
        self.refresh_all_models();
        self.changed();
    }

    /// Reads who is signed in to one account.
    pub async fn refresh_account(&self, account: &Account) -> bool {
        match accounts::status(account.tool, account.home.as_deref()).await {
            Some(sign_in) if sign_in.signed_in => {
                self.set_account_info(&account.id, Some(true), sign_in.email, sign_in.plan, None);
                true
            }
            _ => {
                self.set_account_info(&account.id, Some(false), None, None, None);
                false
            }
        }
    }

    /// Whether the tool's default login is signed in (the person's existing setup).
    pub async fn existing_sign_in(&self, tool: Tool) -> Option<accounts::SignIn> {
        accounts::status(tool, None).await.filter(|s| s.signed_in)
    }

    /// Asks the agent which models an account offers, without sending a prompt.
    pub async fn discover_models(&self, account: &Account) -> anyhow::Result<()> {
        if account.tool == Tool::Codex {
            let models = crate::codex_exec::account_models(account.home.as_deref());
            if !models.is_empty() {
                self.set_account_info(&account.id, None, account.email.clone(), account.plan.clone(), Some(models));
                self.refresh_all_models();
                self.changed();
            }
            return Ok(());
        }
        let command = AgentCommand::for_account(account, &self.0.data_dir)?;
        let registration = self.0.mcp.register(vec![], Arc::new(NoTools));
        let access = McpAccess { url: registration.url.clone(), token: registration.token.clone() };
        let session = AgentSession::start(
            &command,
            SessionOptions { tool: account.tool, system_prompt: "List models.", mcp: &access, tools: &[], model: "default" },
        )
        .await?;
        if !session.models.is_empty() {
            self.set_account_info(&account.id, None, account.email.clone(), account.plan.clone(), Some(session.models.clone()));
            self.refresh_all_models();
            self.changed();
        }
        Ok(())
    }

    /// Signs an account in. The tool opens the browser; this waits until it
    /// finishes, then reads who signed in.
    pub async fn sign_in(&self, account_id: &str) -> anyhow::Result<accounts::SignIn> {
        let account = self.accounts().into_iter().find(|a| a.id == account_id).ok_or_else(|| anyhow::anyhow!("Unknown account"))?;
        let mut command = login_command(account.tool, account.home.as_deref())?;
        let status = command.stdin(Stdio::null()).kill_on_drop(true).status().await?;
        if !status.success() {
            anyhow::bail!("Sign-in did not finish");
        }
        let sign_in = accounts::status(account.tool, account.home.as_deref())
            .await
            .filter(|s| s.signed_in)
            .ok_or_else(|| anyhow::anyhow!("Sign-in did not finish"))?;
        self.set_account_info(&account.id, Some(true), sign_in.email.clone(), sign_in.plan.clone(), None);
        self.changed();
        Ok(sign_in)
    }

    /// Installs a tool with its official installer. `progress` gets each line.
    pub async fn install(&self, tool: Tool, mut progress: impl FnMut(&str)) -> anyhow::Result<()> {
        let mut command = install_command(tool);
        let mut child = command.stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null()).kill_on_drop(true).spawn()?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
        for pipe in [stdout.map(|s| Box::new(s) as Box<dyn tokio::io::AsyncRead + Unpin + Send>), stderr.map(|s| Box::new(s) as _)]
            .into_iter()
            .flatten()
        {
            let tx = tx.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(pipe).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let _ = tx.send(line);
                }
            });
        }
        drop(tx);
        while let Some(line) = rx.recv().await {
            progress(&line);
        }
        let status = child.wait().await?;
        self.refresh_tools().await;
        if !status.success() {
            anyhow::bail!("The installer stopped with {status}");
        }
        Ok(())
    }
}
