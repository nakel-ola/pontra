//! The result of one agent turn: why it stopped and the tokens it used.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Token counts as `claude-agent-acp` reports them on the `session/prompt` result.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Usage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cached_read_tokens: u64,
    pub cached_write_tokens: u64,
    pub total_tokens: u64,
}

impl Usage {
    pub fn add(&mut self, other: Usage) {
        self.input_tokens += other.input_tokens;
        self.output_tokens += other.output_tokens;
        self.cached_read_tokens += other.cached_read_tokens;
        self.cached_write_tokens += other.cached_write_tokens;
        self.total_tokens += other.total_tokens;
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnOutcome {
    /// The ACP stop reason: `end_turn`, `cancelled`, `refusal`, `max_tokens`, ...
    pub stop_reason: String,
    /// Missing when the agent reports no usage.
    pub usage: Option<Usage>,
}

impl TurnOutcome {
    pub fn from_response(result: &Value) -> Self {
        Self {
            stop_reason: result
                .get("stopReason")
                .and_then(Value::as_str)
                .unwrap_or("unknown")
                .to_owned(),
            usage: result
                .get("usage")
                .and_then(|usage| serde_json::from_value(usage.clone()).ok()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_stop_reason_and_usage() {
        let outcome = TurnOutcome::from_response(&json!({
            "stopReason": "end_turn",
            "usage": { "inputTokens": 10, "outputTokens": 5, "cachedReadTokens": 100, "totalTokens": 115 },
        }));
        assert_eq!(outcome.stop_reason, "end_turn");
        let usage = outcome.usage.unwrap();
        assert_eq!((usage.input_tokens, usage.cached_write_tokens, usage.total_tokens), (10, 0, 115));

        let bare = TurnOutcome::from_response(&json!({ "stopReason": "cancelled" }));
        assert_eq!(bare.usage, None);
    }

    #[test]
    fn adds_usage() {
        let mut total = Usage::default();
        total.add(Usage { input_tokens: 1, total_tokens: 3, ..Default::default() });
        total.add(Usage { input_tokens: 2, total_tokens: 4, ..Default::default() });
        assert_eq!((total.input_tokens, total.total_tokens), (3, 7));
    }
}
