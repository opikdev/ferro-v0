use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::time::Duration;

use ferro_protocol::{Outcome, PROTOCOL_VERSION, Request, RequestId, Response, RpcError};
use ferrod::{Home, Options, RunError};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::net::UnixStream;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{WebSocketStream, client_async};

const LONG_IDLE: Duration = Duration::from_secs(60);
const SHORT_IDLE: Duration = Duration::from_millis(100);
const WAIT: Duration = Duration::from_secs(5);

type Client = WebSocketStream<UnixStream>;

struct Running {
    _dir: TempDir,
    home: Home,
    task: JoinHandle<Result<(), RunError>>,
}

fn temp_home() -> (TempDir, Home) {
    let dir = tempfile::Builder::new()
        .prefix("ferrod")
        .tempdir()
        .expect("temp dir");
    let home = Home::new(dir.path().join("home"));
    (dir, home)
}

async fn start(idle_timeout: Duration) -> Running {
    let (dir, home) = temp_home();
    spawn(dir, home, idle_timeout).await
}

async fn spawn(dir: TempDir, home: Home, idle_timeout: Duration) -> Running {
    let task = tokio::spawn({
        let home = home.clone();
        async move { ferrod::run(&home, Options { idle_timeout }).await }
    });
    tokio::time::timeout(WAIT, async {
        while UnixStream::connect(home.socket()).await.is_err() {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("daemon starts listening");
    Running {
        _dir: dir,
        home,
        task,
    }
}

async fn connect(home: &Home) -> Client {
    let stream = UnixStream::connect(home.socket()).await.expect("socket");
    let (client, _) = client_async("ws://localhost/", stream)
        .await
        .expect("handshake");
    client
}

async fn send_text(client: &mut Client, text: String) -> Response {
    client.send(Message::Text(text.into())).await.expect("send");
    loop {
        match client.next().await.expect("reply").expect("frame") {
            Message::Text(reply) => return serde_json::from_str(&reply).expect("response"),
            Message::Ping(_) | Message::Pong(_) => {}
            other => panic!("unexpected frame: {other:?}"),
        }
    }
}

async fn call(client: &mut Client, method: &str) -> Response {
    let request = Request::new(RequestId::Number(1), method, Value::Null);
    send_text(client, serde_json::to_string(&request).expect("request")).await
}

async fn stopped(running: Running) -> Home {
    let outcome = tokio::time::timeout(WAIT, running.task)
        .await
        .expect("daemon stops in time")
        .expect("daemon task");
    outcome.expect("daemon exits cleanly");
    running.home
}

#[tokio::test]
async fn answers_version_over_the_socket() {
    let running = start(LONG_IDLE).await;
    let mut client = connect(&running.home).await;

    let response = call(&mut client, "daemon.version").await;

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
    let running = start(LONG_IDLE).await;

    let second = ferrod::run(&running.home, Options::default()).await;

    match second {
        Err(RunError::AlreadyRunning { pid }) => assert_eq!(pid, std::process::id().to_string()),
        other => panic!("expected AlreadyRunning, got {other:?}"),
    }
}

#[tokio::test]
async fn refuses_connections_with_an_origin_header() {
    let running = start(LONG_IDLE).await;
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
    let running = start(LONG_IDLE).await;

    let mode = |path| fs::metadata(path).expect("metadata").permissions().mode() & 0o777;

    assert_eq!(mode(running.home.root().to_path_buf()), 0o700);
    assert_eq!(mode(running.home.socket()), 0o600);
}

#[tokio::test]
async fn reports_malformed_requests() {
    let running = start(LONG_IDLE).await;
    let mut client = connect(&running.home).await;

    let unreadable = send_text(&mut client, "{not json".into()).await;
    let wrong_shape = send_text(&mut client, json!({"id": 4, "method": 1}).to_string()).await;
    let unknown = call(&mut client, "daemon.explode").await;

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
    let running = start(LONG_IDLE).await;
    let mut client = connect(&running.home).await;

    let response = call(&mut client, "daemon.shutdown").await;

    assert_eq!(response.outcome, Outcome::Result(Value::Null));
    let home = stopped(running).await;
    assert!(!home.socket().exists());
}

#[tokio::test]
async fn exits_once_idle_and_not_while_a_client_is_connected() {
    let running = start(SHORT_IDLE).await;
    let mut client = connect(&running.home).await;

    tokio::time::sleep(SHORT_IDLE * 3).await;
    assert!(
        !running.task.is_finished(),
        "a connected client keeps it alive"
    );

    client.close(None).await.expect("close");
    stopped(running).await;
}

#[tokio::test]
async fn replaces_a_socket_left_by_a_dead_daemon() {
    let (dir, home) = temp_home();
    home.prepare().expect("home");
    fs::write(home.socket(), "stale").expect("stale socket");

    let running = spawn(dir, home, LONG_IDLE).await;

    let mut client = connect(&running.home).await;
    assert!(matches!(
        call(&mut client, "daemon.version").await.outcome,
        Outcome::Result(_)
    ));
}
