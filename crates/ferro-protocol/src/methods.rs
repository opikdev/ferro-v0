use serde_json::Value;

use crate::RpcError;
use crate::daemon::VersionInfo;
use crate::typescript::MethodBinding;

/// Declares every RPC method once: the `Handler` trait ferrod implements, the `dispatch`
/// function that routes a request to it, and the method table the TypeScript client is typed by.
macro_rules! methods {
    ($( $(#[$doc:meta])* $handler:ident: $name:literal ($params:ty) -> $result:ty; )+) => {
        pub trait Handler: Sync {
            $(
                $(#[$doc])*
                fn $handler(
                    &self,
                    params: $params,
                ) -> impl Future<Output = Result<$result, RpcError>> + Send;
            )+
        }

        pub async fn dispatch<H: Handler>(
            handler: &H,
            method: &str,
            params: Value,
        ) -> Result<Value, RpcError> {
            match method {
                $(
                    $name => {
                        let params: $params = serde_json::from_value(params)
                            .map_err(|error| RpcError::invalid_params(&error))?;
                        let result = handler.$handler(params).await?;
                        serde_json::to_value(result).map_err(|error| RpcError::internal(&error))
                    }
                )+
                _ => Err(RpcError::method_not_found(method)),
            }
        }

        pub(crate) fn bindings() -> Vec<MethodBinding> {
            vec![$( MethodBinding::new::<$params, $result>($name), )+]
        }
    };
}

methods! {
    /// The daemon's build and protocol version; the app restarts a daemon that differs from it.
    daemon_version: "daemon.version" (()) -> VersionInfo;
    /// Stops the daemon after this reply is sent.
    daemon_shutdown: "daemon.shutdown" (()) -> ();
}

#[cfg(test)]
mod tests {
    use std::future::ready;

    use serde_json::json;

    use super::*;
    use crate::PROTOCOL_VERSION;

    struct Fixed;

    impl Handler for Fixed {
        fn daemon_version(&self, (): ()) -> impl Future<Output = Result<VersionInfo, RpcError>> {
            ready(Ok(VersionInfo {
                version: "9.9.9".into(),
                protocol: PROTOCOL_VERSION,
                pid: 42,
            }))
        }

        fn daemon_shutdown(&self, (): ()) -> impl Future<Output = Result<(), RpcError>> {
            ready(Err(RpcError::new(1, "refused")))
        }
    }

    #[tokio::test]
    async fn dispatch_routes_by_name_and_serializes_the_result() {
        let result = dispatch(&Fixed, "daemon.version", Value::Null).await;
        assert_eq!(
            result,
            Ok(json!({"version": "9.9.9", "protocol": PROTOCOL_VERSION, "pid": 42}))
        );
    }

    #[tokio::test]
    async fn handler_errors_pass_through() {
        let result = dispatch(&Fixed, "daemon.shutdown", Value::Null).await;
        assert_eq!(result, Err(RpcError::new(1, "refused")));
    }

    #[tokio::test]
    async fn unknown_methods_are_reported() {
        let error = dispatch(&Fixed, "daemon.explode", Value::Null)
            .await
            .expect_err("unknown method");
        assert_eq!(error.code, RpcError::METHOD_NOT_FOUND);
    }

    #[tokio::test]
    async fn wrong_params_are_reported() {
        let error = dispatch(&Fixed, "daemon.version", json!({"verbose": true}))
            .await
            .expect_err("unit params only");
        assert_eq!(error.code, RpcError::INVALID_PARAMS);
    }
}
