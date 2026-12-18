//! Pontra's core: the local server websites talk to, pairing, the store, and
//! running tasks on the person's own Claude Code or Codex.
//!
//! The app (`pontra-app`) and the dev CLI (`pontra-cli`) both run this.

pub mod accounts;
pub mod acp;
pub mod agent;
pub mod agent_command;
pub mod blocklist;
pub mod codex_exec;
pub mod engine;
pub mod mcp;
pub mod origin;
pub mod permissions;
pub mod protocol;
pub mod server;
pub mod setup;
pub mod store;
pub mod tasks;
pub mod turn;
pub mod util;
pub mod util_path;

pub use engine::{ApproveChoice, Pontra, SettingsPatch, SitePatch, Snapshot, UiEvent};
pub use store::{Theme, Tool, Trust};
