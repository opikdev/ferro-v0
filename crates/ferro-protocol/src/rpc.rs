use std::fmt;

use serde::de::{self, Deserializer};
use serde::{Deserialize, Serialize, Serializer};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum RequestId {
    Number(i64),
    Text(String),
}

/// The `"jsonrpc": "2.0"` marker; any other value is refused when parsing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct JsonRpcVersion;

const JSONRPC_VERSION: &str = "2.0";

impl Serialize for JsonRpcVersion {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(JSONRPC_VERSION)
    }
}

impl<'de> Deserialize<'de> for JsonRpcVersion {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let version = String::deserialize(deserializer)?;
        if version == JSONRPC_VERSION {
            Ok(Self)
        } else {
            Err(de::Error::invalid_value(
                de::Unexpected::Str(&version),
                &JSONRPC_VERSION,
            ))
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub jsonrpc: JsonRpcVersion,
    pub id: RequestId,
    pub method: String,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub params: Value,
}

impl Request {
    #[must_use]
    pub fn new(id: RequestId, method: impl Into<String>, params: Value) -> Self {
        Self {
            jsonrpc: JsonRpcVersion,
            id,
            method: method.into(),
            params,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Response {
    pub jsonrpc: JsonRpcVersion,
    /// `None` only when the request was too malformed to read its id.
    pub id: Option<RequestId>,
    #[serde(flatten)]
    pub outcome: Outcome,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Result(Value),
    Error(RpcError),
}

impl Response {
    #[must_use]
    pub fn new(id: Option<RequestId>, outcome: Result<Value, RpcError>) -> Self {
        let outcome = match outcome {
            Ok(value) => Outcome::Result(value),
            Err(error) => Outcome::Error(error),
        };
        Self {
            jsonrpc: JsonRpcVersion,
            id,
            outcome,
        }
    }
}

/// A message from the daemon that answers no request.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Notification {
    pub jsonrpc: JsonRpcVersion,
    pub method: String,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub params: Value,
}

impl Notification {
    #[must_use]
    pub fn new(method: impl Into<String>, params: Value) -> Self {
        Self {
            jsonrpc: JsonRpcVersion,
            method: method.into(),
            params,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RpcError {
    pub code: i32,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

impl RpcError {
    pub const PARSE_ERROR: i32 = -32700;
    pub const INVALID_REQUEST: i32 = -32600;
    pub const METHOD_NOT_FOUND: i32 = -32601;
    pub const INVALID_PARAMS: i32 = -32602;
    pub const INTERNAL_ERROR: i32 = -32603;
    /// The request was valid but the daemon couldn't do it; the message says why.
    pub const SERVER_ERROR: i32 = -32000;

    #[must_use]
    pub fn new(code: i32, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            data: None,
        }
    }

    #[must_use]
    pub fn server(message: impl Into<String>) -> Self {
        Self::new(Self::SERVER_ERROR, message)
    }

    #[must_use]
    pub fn parse_error(error: &impl fmt::Display) -> Self {
        Self::new(Self::PARSE_ERROR, format!("parse error: {error}"))
    }

    #[must_use]
    pub fn invalid_request(error: &impl fmt::Display) -> Self {
        Self::new(Self::INVALID_REQUEST, format!("invalid request: {error}"))
    }

    #[must_use]
    pub fn method_not_found(method: &str) -> Self {
        Self::new(
            Self::METHOD_NOT_FOUND,
            format!("method not found: {method}"),
        )
    }

    #[must_use]
    pub fn invalid_params(error: &impl fmt::Display) -> Self {
        Self::new(Self::INVALID_PARAMS, format!("invalid params: {error}"))
    }

    #[must_use]
    pub fn internal(error: &impl fmt::Display) -> Self {
        Self::new(Self::INTERNAL_ERROR, format!("internal error: {error}"))
    }
}

impl fmt::Display for RpcError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} ({})", self.message, self.code)
    }
}

impl std::error::Error for RpcError {}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn request_without_params_reads_as_null() {
        let request: Request =
            serde_json::from_value(json!({"jsonrpc": "2.0", "id": 7, "method": "daemon.version"}))
                .expect("valid request");
        assert_eq!(request.id, RequestId::Number(7));
        assert_eq!(request.params, Value::Null);
    }

    #[test]
    fn request_with_another_jsonrpc_version_is_refused() {
        let result = serde_json::from_value::<Request>(
            json!({"jsonrpc": "1.0", "id": 1, "method": "daemon.version"}),
        );
        assert!(result.is_err());
    }

    #[test]
    fn success_and_failure_serialize_to_the_spec_shape() {
        let ok = Response::new(Some(RequestId::Text("a".into())), Ok(json!(1)));
        assert_eq!(
            serde_json::to_value(ok).expect("serializes"),
            json!({"jsonrpc": "2.0", "id": "a", "result": 1})
        );

        let failure = Response::new(None, Err(RpcError::method_not_found("nope")));
        assert_eq!(
            serde_json::to_value(failure).expect("serializes"),
            json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": {"code": -32601, "message": "method not found: nope"}
            })
        );
    }

    #[test]
    fn response_round_trips() {
        let response = Response::new(Some(RequestId::Number(3)), Ok(json!({"a": true})));
        let text = serde_json::to_string(&response).expect("serializes");
        assert_eq!(
            serde_json::from_str::<Response>(&text).expect("parses"),
            response
        );
    }
}
