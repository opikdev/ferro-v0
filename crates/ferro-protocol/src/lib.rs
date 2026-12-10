//! The JSON-RPC 2.0 contract between `ferrod` and its clients, with TypeScript bindings for the app.

mod daemon;
mod methods;
mod rpc;
mod typescript;

pub use daemon::{PROTOCOL_VERSION, VersionInfo};
pub use methods::{Handler, dispatch};
pub use rpc::{JsonRpcVersion, Outcome, Request, RequestId, Response, RpcError};
pub use typescript::{BindingsError, export_typescript};
