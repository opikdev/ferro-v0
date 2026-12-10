# Architecture

Ferro is two processes. `ferrod`, a Rust daemon, owns state and runs agents. The Electron app is a view onto it. Work keeps running when the window closes, and a crashed window loses nothing.

```mermaid
flowchart LR
  subgraph App[Electron app]
    R[Renderer<br>React] -- preload API --> M[Main process<br>ferrod supervisor]
  end
  M -- JSON-RPC over WebSocket<br>~/.ferro/ferrod.sock --> D[ferrod]
  D -- state and thread logs --> S[(~/.ferro/ferro.db)]
  D -- one per thread --> W[~/.ferro/worktrees]
  D -- runs --> A[claude · codex · agy]
```

## The daemon

- **One per user.** A lock file (`ferrod.pid`) keeps a second copy from serving; it exits quietly instead.
- **Private by default.** `~/.ferro` is `0700` and the socket `0600`. `FERRO_HOME` moves the folder; tests use it to isolate each run.
- **Outlives the app.** It shuts down and removes its socket after 30 s with no client and no agent turn running.
- **Threads** each get a git worktree on a `ferro/<id>` branch, under `~/.ferro/worktrees/<project>`. An agent session (`crates/ferro-agents`) runs in it and stays open between turns.
- **Agents** are the CLIs the user already has, found on their login shell's `PATH`: Claude Code (`claude`, stream-json), Codex (`codex app-server`, JSON-RPC) and Antigravity (`agy acp`, the Agent Client Protocol). Each adapter turns its CLI's output into the same protocol items. A thread keeps the runtime, model and effort it started with. Each agent runs in its own process group, so stopping it also stops the commands it started.
- **State** lives in SQLite (`ferro.db`, WAL): projects, threads and an append-only event log per thread. The log is the source of truth. Each event carries a `seq` so a client can fetch what it missed, and streamed text goes out as notifications without being stored. Turns left running by a daemon that died end as interrupted on the next start.
- **Logs** rotate daily in `~/.ferro/logs`, seven files kept. `FERRO_LOG` sets the filter.

## The app

- **Quitting** while threads run asks whether to keep them running (the default: the daemon carries on and the app catches up when reopened) or to stop them.
- **Main process** finds or starts `ferrod` (bundled under `Resources` when packaged, `target/debug` in development), connects, and reconnects with backoff when the daemon goes away.
- **Versions** must match exactly. The app asks `daemon.version` on connect and replaces a daemon whose build or `PROTOCOL_VERSION` differs, so an upgrade never talks to an old daemon.
- **Renderer** is sandboxed with context isolation and a strict CSP, served over `app://` once built. It reaches the main process only through the typed API that `preload` exposes.

## The protocol

`crates/ferro-protocol` declares every method once: name, params and result. That one declaration produces the daemon's handler trait, its dispatcher and the TypeScript types the client is checked against, so the two sides can't drift. Errors use JSON-RPC's standard codes, and the client pairs each reply with its request by id. Notifications (`thread.event`, `thread.delta`, `thread.updated`) are declared the same way and go to every client.
