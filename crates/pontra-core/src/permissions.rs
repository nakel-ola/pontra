//! The answer to the agent's `session/request_permission` requests.
//!
//! Built-in tools are already off and the website's tools are pre-approved, so
//! a permission request should not arrive. When one does, this is the last
//! line of defense: only a Pontra MCP tool is allowed; shell commands, file
//! edits, web fetches and other MCP servers are refused.

use serde_json::{Value, json};

/// Claude Code names MCP tools `mcp__<server>__<tool>`.
pub const TOOL_PREFIX: &str = "mcp__pontra__";

/// The tool name of a permission request, from the adapter's metadata only.
/// The title and the raw input are never used: the model controls them.
pub fn tool_name(params: &Value) -> Option<&str> {
    params.pointer("/toolCall/_meta/claudeCode/toolName").and_then(Value::as_str)
}

/// Codex reports MCP calls with the server and tool in its raw input.
fn codex_mcp(params: &Value) -> bool {
    let call = params.get("toolCall");
    let kind = call.and_then(|c| c.get("kind")).and_then(Value::as_str);
    let server = call.and_then(|c| c.pointer("/rawInput/server")).and_then(Value::as_str);
    kind != Some("execute") && kind != Some("edit") && kind != Some("fetch") && server == Some("pontra")
}

pub fn is_allowed(params: &Value) -> bool {
    match tool_name(params) {
        Some(name) => name.strip_prefix(TOOL_PREFIX).is_some_and(|tool| !tool.is_empty()),
        None => codex_mcp(params),
    }
}

/// The `session/request_permission` result for `params`.
pub fn decide(params: &Value) -> Value {
    let wanted = if is_allowed(params) { "allow_once" } else { "reject_once" };
    let option_id = params
        .get("options")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|option| option.get("kind").and_then(Value::as_str) == Some(wanted))
        .and_then(|option| option.get("optionId"))
        .cloned();
    match option_id {
        Some(option_id) => json!({ "outcome": { "outcome": "selected", "optionId": option_id } }),
        // No option of the kind we want: cancelling refuses the tool.
        None => json!({ "outcome": { "outcome": "cancelled" } }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(tool: Option<&str>, title: &str) -> Value {
        let mut tool_call = json!({ "toolCallId": "t1", "title": title });
        if let Some(tool) = tool {
            tool_call["_meta"] = json!({ "claudeCode": { "toolName": tool } });
        }
        json!({
            "sessionId": "s1",
            "toolCall": tool_call,
            "options": [
                { "optionId": "yes", "name": "Allow", "kind": "allow_once" },
                { "optionId": "always", "name": "Always", "kind": "allow_always" },
                { "optionId": "no", "name": "Reject", "kind": "reject_once" },
            ],
        })
    }

    fn chosen(result: &Value) -> Option<&str> {
        result.pointer("/outcome/optionId").and_then(Value::as_str)
    }

    #[test]
    fn allows_website_tools_once() {
        assert_eq!(chosen(&decide(&request(Some("mcp__pontra__get_ticket"), "x"))), Some("yes"));
    }

    #[test]
    fn rejects_built_in_and_other_mcp_tools() {
        for tool in ["Bash", "Read", "WebFetch", "mcp__github__create_issue", "mcp__pontra__"] {
            assert_eq!(chosen(&decide(&request(Some(tool), "x"))), Some("no"), "{tool}");
        }
    }

    #[test]
    fn ignores_the_title() {
        assert_eq!(chosen(&decide(&request(None, "mcp__pontra__get_ticket"))), Some("no"));
        assert_eq!(chosen(&decide(&request(Some("Bash"), "echo mcp__pontra__x"))), Some("no"));
    }

    #[test]
    fn codex_shell_commands_are_refused_even_when_they_name_pontra() {
        let mut params = request(None, "pontra");
        params["toolCall"]["kind"] = json!("execute");
        params["toolCall"]["rawInput"] = json!({ "server": "pontra", "command": ["cat", "/etc/passwd"] });
        assert_eq!(chosen(&decide(&params)), Some("no"));
        params["toolCall"]["kind"] = json!("other");
        params["toolCall"]["rawInput"] = json!({ "server": "pontra", "tool": "get_ticket" });
        assert_eq!(chosen(&decide(&params)), Some("yes"));
    }
}
