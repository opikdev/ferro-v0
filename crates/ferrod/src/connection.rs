use std::sync::Arc;

use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response as HttpResponse};
use ferro_protocol::{Notice, Notification, Request, Response, RpcError, dispatch};
use serde_json::Value;
use tokio::sync::broadcast::error::RecvError;

use crate::daemon::Daemon;

/// Room for the largest attachment, base64-encoded, which a client sends in one message.
const MAX_MESSAGE: usize = 40 * 1024 * 1024;

/// Browsers always send `Origin`; refusing it keeps web pages from reaching the socket.
pub(crate) async fn upgrade(
    State(daemon): State<Arc<Daemon>>,
    headers: HeaderMap,
    upgrade: WebSocketUpgrade,
) -> HttpResponse {
    if headers.contains_key(header::ORIGIN) {
        tracing::warn!("refused a connection that sent an Origin header");
        return StatusCode::FORBIDDEN.into_response();
    }
    upgrade
        .max_message_size(MAX_MESSAGE)
        .max_frame_size(MAX_MESSAGE)
        .on_upgrade(move |socket| serve(socket, daemon))
}

async fn serve(mut socket: WebSocket, daemon: Arc<Daemon>) {
    let _client = daemon.connect();
    let mut notices = daemon.notices();
    tracing::debug!("client connected");

    loop {
        let message = tokio::select! {
            () = daemon.shutdown.cancelled() => break,
            notice = notices.recv() => match notice {
                Ok(notice) => {
                    if let Err(error) = notify(&mut socket, &notice).await {
                        tracing::debug!(%error, "client went away before a notification");
                        break;
                    }
                    continue;
                }
                // Closing makes the client reconnect and catch up from the thread logs.
                Err(RecvError::Lagged(missed)) => {
                    tracing::warn!(missed, "client fell behind; disconnecting it");
                    break;
                }
                Err(RecvError::Closed) => break,
            },
            message = socket.recv() => message,
        };
        let text = match message {
            Some(Ok(Message::Text(text))) => text,
            Some(Ok(Message::Binary(_))) => {
                tracing::warn!("ignored a binary message");
                continue;
            }
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => continue,
            Some(Ok(Message::Close(_))) | None => break,
            Some(Err(error)) => {
                tracing::debug!(%error, "client connection failed");
                break;
            }
        };

        let reply = respond(&daemon, text.as_str()).await;
        let reply = serde_json::to_string(&reply).expect("responses always serialize");
        if let Err(error) = socket.send(Message::Text(reply.into())).await {
            tracing::debug!(%error, "client went away before its reply");
            break;
        }
    }

    if let Err(error) = socket.send(Message::Close(None)).await {
        tracing::debug!(%error, "client was gone before close");
    }
    tracing::debug!("client disconnected");
}

async fn notify(socket: &mut WebSocket, notice: &Notice) -> Result<(), axum::Error> {
    let text =
        serde_json::to_string(&Notification::from(notice)).expect("notifications always serialize");
    socket.send(Message::Text(text.into())).await
}

async fn respond(daemon: &Daemon, text: &str) -> Response {
    let value: Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(error) => return Response::new(None, Err(RpcError::parse_error(&error))),
    };
    let id = value
        .get("id")
        .and_then(|id| serde_json::from_value(id.clone()).ok());
    let request: Request = match serde_json::from_value(value) {
        Ok(request) => request,
        Err(error) => return Response::new(id, Err(RpcError::invalid_request(&error))),
    };

    let outcome = dispatch(daemon, &request.method, request.params).await;
    if let Err(error) = &outcome {
        tracing::debug!(method = request.method, %error, "request failed");
    }
    Response::new(Some(request.id), outcome)
}
