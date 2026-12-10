# Architecture

Ferro is two processes. `ferrod`, a Rust daemon, owns state and runs agents. The Electron app is a view onto it. Work keeps running when the window closes, and a crashed window loses nothing.

```mermaid
flowchart LR
  subgraph App[Electron app]
    R[Renderer<br>React] -- preload API --> M[Main process<br>ferrod supervisor]
  end
  M -- JSON-RPC over WebSocket<br>~/.ferro/ferrod.sock --> D[ferrod]
  D -- logs --> L[~/.ferro/logs]
```

## The daemon

- **One per user.** A lock file (`ferrod.pid`) keeps a second copy from serving; it exits quietly instead.
- **Private by default.** `~/.ferro` is `0700` and the socket `0600`. `FERRO_HOME` moves the folder; tests use it to isolate each run.
- **Outlives the app.** With no clients for 30 s it shuts down and removes its socket.
- **Logs** rotate daily in `~/.ferro/logs`, seven files kept. `FERRO_LOG` sets the filter.

## The app

- **Main process** finds or starts `ferrod` (bundled under `Resources` when packaged, `target/debug` in development), connects, and reconnects with backoff when the daemon goes away.
- **Versions** must match exactly. The app asks `daemon.version` on connect and replaces a daemon whose build or `PROTOCOL_VERSION` differs, so an upgrade never talks to an old daemon.
- **Renderer** is sandboxed with context isolation and a strict CSP, served over `app://` once built. It reaches the main process only through the typed API that `preload` exposes.

## The protocol

`crates/ferro-protocol` declares every method once: name, params and result. That one declaration produces the daemon's handler trait, its dispatcher and the TypeScript types the client is checked against, so the two sides can't drift. Errors use JSON-RPC's standard codes, and the client pairs each reply with its request by id.
