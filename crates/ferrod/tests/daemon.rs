mod common;

use std::fs;
use std::os::unix::fs::PermissionsExt as _;

use ferro_protocol::{Outcome, PROTOCOL_VERSION, RequestId, Response, RpcError};
use ferrod::{Options, RunError};
use serde_json::{Value, json};
use tokio::net::UnixStream;
use tokio_tungstenite::client_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;

use self::common::{Client, LONG_IDLE, SHORT_IDLE, spawn, start, stopped, temp_home};

fn idle_after(idle_timeout: std::time::Duration) -> Options {
    Options {
        idle_timeout,
        ..Options::default()
    }
}

#[tokio::test]
async fn answers_version_over_the_socket() {
    let running = start(idle_after(LONG_IDLE)).await;
    let mut client = Client::connect(&running.home).await;

    let response = client.call("daemon.version", Value::Null).await;

    assert_eq!(response.id, Some(RequestId::Number(1)));
    let Outcome::Result(info) = response.outcome else {
        panic!("expected a result, got {response:?}");
    };
    assert_eq!(info["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(info["protocol"], PROTOCOL_VERSION);
    assert_eq!(info["pid"], std::process::id());
}

#[tokio::test]
async fn refuses_a_second_instance() {
    let running = start(idle_after(LONG_IDLE)).await;

    let second = ferrod::run(&running.home, Options::default()).await;

    match second {
        Err(RunError::AlreadyRunning { pid }) => assert_eq!(pid, std::process::id().to_string()),
        other => panic!("expected AlreadyRunning, got {other:?}"),
    }
}

#[tokio::test]
async fn refuses_connections_with_an_origin_header() {
    let running = start(idle_after(LONG_IDLE)).await;
    let stream = UnixStream::connect(running.home.socket())
        .await
        .expect("socket");
    let mut request = "ws://localhost/".into_client_request().expect("request");
    request.headers_mut().insert(
        "Origin",
        "https://example.com".parse().expect("header value"),
    );

    let result = client_async(request, stream).await;

    assert!(result.is_err(), "a page with an Origin must not connect");
}

#[tokio::test]
async fn keeps_its_folder_and_socket_private() {
    let running = start(idle_after(LONG_IDLE)).await;

    let mode = |path| fs::metadata(path).expect("metadata").permissions().mode() & 0o777;

    assert_eq!(mode(running.home.root().to_path_buf()), 0o700);
    assert_eq!(mode(running.home.socket()), 0o600);
}

#[tokio::test]
async fn reports_malformed_requests() {
    let running = start(idle_after(LONG_IDLE)).await;
    let mut client = Client::connect(&running.home).await;

    let unreadable = client.send_text("{not json".into()).await;
    let wrong_shape = client
        .send_text(json!({"id": 4, "method": 1}).to_string())
        .await;
    let unknown = client.call("daemon.explode", Value::Null).await;

    let code = |response: &Response| match &response.outcome {
        Outcome::Error(error) => error.code,
        Outcome::Result(value) => panic!("expected an error, got {value}"),
    };
    assert_eq!(
        (unreadable.id.clone(), code(&unreadable)),
        (None, RpcError::PARSE_ERROR)
    );
    assert_eq!(
        (wrong_shape.id.clone(), code(&wrong_shape)),
        (Some(RequestId::Number(4)), RpcError::INVALID_REQUEST)
    );
    assert_eq!(code(&unknown), RpcError::METHOD_NOT_FOUND);
}

#[tokio::test]
async fn shuts_down_on_request_and_removes_its_socket() {
    let running = start(idle_after(LONG_IDLE)).await;
    let mut client = Client::connect(&running.home).await;

    let response = client.call("daemon.shutdown", Value::Null).await;

    assert_eq!(response.outcome, Outcome::Result(Value::Null));
    let (_dir, home) = stopped(running).await;
    assert!(!home.socket().exists());
}

#[tokio::test]
async fn exits_once_idle_and_not_while_a_client_is_connected() {
    let running = start(idle_after(SHORT_IDLE)).await;
    let client = Client::connect(&running.home).await;

    tokio::time::sleep(SHORT_IDLE * 3).await;
    assert!(
        !running.task.is_finished(),
        "a connected client keeps it alive"
    );

    client.close().await;
    stopped(running).await;
}

#[tokio::test]
async fn replaces_a_socket_left_by_a_dead_daemon() {
    let (dir, home) = temp_home();
    home.prepare().expect("home");
    fs::write(home.socket(), "stale").expect("stale socket");

    let running = spawn(dir, home, idle_after(LONG_IDLE)).await;

    let mut client = Client::connect(&running.home).await;
    assert!(matches!(
        client.call("daemon.version", Value::Null).await.outcome,
        Outcome::Result(_)
    ));
}
