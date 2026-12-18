//! `pontra-dev`: Pontra without the app, for building websites and testing.
//!
//! Runs the local server, uses the AI accounts you are already signed in to,
//! and asks in the terminal when a website wants to connect.
//!
//!     pontra-dev [--dev-mode] [--auto-approve] [--data <folder>]
//!
//! `--dev-mode` lets `http://localhost` websites connect. `--auto-approve`
//! approves every request (for automated tests only).

use std::io::Write;
use std::path::PathBuf;

use pontra_core::engine::PairKind;
use pontra_core::{ApproveChoice, Pontra, SettingsPatch, Tool, Trust, UiEvent};
use tokio::io::{AsyncBufReadExt, BufReader};

fn main() -> anyhow::Result<()> {
    pontra_core::util_path::widen_path();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with_writer(std::io::stderr)
        .init();
    tokio::runtime::Runtime::new()?.block_on(run())
}

async fn run() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dev_mode = args.iter().any(|a| a == "--dev-mode");
    let auto = args.iter().any(|a| a == "--auto-approve");
    let data = args
        .iter()
        .position(|a| a == "--data")
        .and_then(|i| args.get(i + 1))
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("pontra-dev"));

    let pontra = Pontra::open(data.clone(), env!("CARGO_PKG_VERSION")).await?;
    if dev_mode {
        pontra.update_settings(SettingsPatch { dev_mode: Some(true), ..Default::default() });
    }
    if pontra.accounts().is_empty() {
        for (tool, label) in [(Tool::Claude, "Claude"), (Tool::Codex, "Codex")] {
            if let Some(sign_in) = pontra.existing_sign_in(tool).await {
                let account = pontra.add_account(tool, label, true);
                println!("Using your {} login ({}) as account \"{}\"", tool.name(), sign_in.email.as_deref().unwrap_or("signed in"), account.label);
            }
        }
    }
    pontra.refresh_tools().await;
    if pontra.accounts().is_empty() {
        anyhow::bail!("Sign in to Claude Code (`claude auth login`) or Codex (`codex login`) first.");
    }
    let port = pontra_core::server::serve(pontra.clone()).await?;
    println!("Pontra dev is listening on http://127.0.0.1:{port} (data in {})", data.display());
    println!("Developer mode: {}", if pontra.dev_mode() { "on (localhost websites can connect)" } else { "off" });

    let mut events = pontra.events();
    let mut stdin = BufReader::new(tokio::io::stdin()).lines();
    loop {
        let event = match events.recv().await {
            Ok(event) => event,
            Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
            Err(_) => break,
        };
        match event {
            UiEvent::PairRequested { id } => {
                let Some(request) = pontra.pair_requests().into_iter().find(|p| p.id == id) else { continue };
                pontra.view_pair(&id);
                println!();
                match request.kind {
                    PairKind::New => println!("{} ({}) wants to connect. Code: {}", request.display, request.app.name, request.code.as_deref().unwrap_or("")),
                    PairKind::Reconnect => println!("{} wants to reconnect (trust ran out).", request.display),
                    PairKind::Update => println!("{} asks for more: {:?}", request.display, request.new_abilities),
                }
                for ability in &request.abilities {
                    println!("  - {}{}", ability.label, if ability.optional { " (optional, starts off)" } else { "" });
                }
                if request.wants_auto {
                    println!("  - Run tasks on its own (up to 50K tokens an hour)");
                }
                let yes = if auto {
                    true
                } else {
                    print!("Approve? [y/N] ");
                    std::io::stdout().flush()?;
                    matches!(stdin.next_line().await?.as_deref().map(str::trim), Some("y" | "Y" | "yes"))
                };
                if yes {
                    let choice = ApproveChoice { account_id: None, model: None, trust: Trust::Always, auto: request.wants_auto, budget_per_hour: None, allowed: None };
                    match pontra.approve_pair(&id, choice) {
                        Ok(()) => println!("Approved."),
                        Err(error) => println!("Couldn't approve: {error}"),
                    }
                } else {
                    pontra.reject_pair(&id);
                    println!("Rejected.");
                }
            }
            UiEvent::ToolApproval { id } => {
                pontra.answer_step(&id, true);
            }
            UiEvent::Notice(notice) => {
                println!("[{}] {}: {}", notice.kind, notice.display, notice.detail);
            }
            UiEvent::Changed => {}
        }
    }
    Ok(())
}
