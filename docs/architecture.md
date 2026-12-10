# Architecture

Ferro is two processes. `ferrod`, a Rust daemon, owns state and runs agents. The Electron app is a view onto it. Work keeps running when the window closes, and a crashed window loses nothing.

```mermaid
flowchart LR
  subgraph App[Electron app]
    R[Renderer<br>React] -- preload API --> M[Main process<br>ferrod supervisor]
  end
  M -- JSON-RPC over WebSocket<br>~/.ferro/ferrod.sock --> D[ferrod]
  D -- state, tasks and thread logs --> S[(~/.ferro/ferro.db)]
  D -- one per thread --> W[~/.ferro/worktrees]
  D -- runs --> A[claude · codex · agy]
```

## The daemon

- **One per user.** A lock file (`ferrod.pid`) keeps a second copy from serving; it exits quietly instead.
- **Private by default.** `~/.ferro` is `0700` and the socket `0600`. `FERRO_HOME` moves the folder; tests use it to isolate each run.
- **Outlives the app.** It shuts down and removes its socket after 30 s with no client and no agent turn running.
- **Threads** each get a git worktree on a `ferro/<id>` branch, under `~/.ferro/worktrees/<project>`. An agent session (`crates/ferro-agents`) runs in it and stays open between turns.
- **Agents** are the CLIs the user already has, found on their login shell's `PATH`: Claude Code (`claude`, stream-json), Codex (`codex app-server`, JSON-RPC) and Antigravity (`agy acp`, the Agent Client Protocol). Each adapter turns its CLI's output into the same protocol items. A helper an agent starts (a Claude subagent) shows as one item with its step count and, once done, its report; Ferro turns off Claude's background tasks so a helper always finishes inside its turn, before the line moves on. A thread keeps the runtime, model and effort it started with. Each agent runs in its own process group, so stopping it also stops the commands it started.
- **State** lives in SQLite (`ferro.db`, WAL): projects, threads and an append-only event log per thread. The log is the source of truth. Each event carries a `seq` so a client can fetch what it missed, and streamed text goes out as notifications without being stored. Turns left running by a daemon that died end as interrupted on the next start; work waiting on the user without a turn, as at a gate, keeps waiting.
- **Turn snapshots.** At the start and end of every turn the worktree, untracked files included, is committed through a scratch index under `refs/ferro/turns/<turn>/start|end`, leaving the user's index and branch alone. Diffs of a turn, of uncommitted work (against `HEAD`) and of the branch (against its base) come from these.
- **Terminals** run in a pseudo-terminal in the thread's worktree: the user's login shell, or the project's dev script (`dev`, else `start`, from `package.json`, run with the package manager its lockfile names, and given a free `PORT`). There is at most one running of each kind per thread. Output is batched into `terminal.output` notifications and the last 512 KiB kept, so a window that opens late replays it; the first local address printed becomes the Preview card's URL. Closing one hangs up on its whole process group.
- **The line.** A thread started with a workflow (Ship a change: build, checks, review, ship, merge; Quick fix: build, checks, ship) moves on by itself after each finished turn. Ferro runs the project's checks (`.ferro/project.toml`'s `[[checks]]`, else what `package.json`, `Cargo.toml`, `go.mod` or a `Makefile` suggest) through the login shell, and the exit code decides. Failures, and a read-only Reviewer session's requested changes, go back to the agent as a new turn, at most two rounds in a row before the line stops and asks. Shipping and merging wait for the user's click. Ship commits as the user (a one-line message from Claude Code's smallest model, matching the repository's style) and, when `origin` is on GitHub and `gh` is signed in, pushes and opens a pull request; Ferro then polls it, sends failed CI logs back the same way, and merges with `gh pr merge --squash --match-head-commit`. Without a forge, merge is a local squash onto the default branch; when another change landed first, Ferro rebases onto it and runs the checks again, and a conflict goes back to the agent to resolve. A merged thread's terminals stop and its worktree and branch are removed. Prompts Ferro writes wrap outside text (check output, review notes, CI logs) in tags that mark who wrote it.
- **Settings** apply to every project: how much agents may do without asking (Ask, Auto, Full access) and a daily budget. Claude Code reports what each turn costs; Ferro records it per thread, the Reviewer's and Planner's sessions included, and sums it from local midnight. Once the day's spend reaches the budget, Ferro starts nothing by itself (task starts, fix rounds) until the next day or a higher budget; what the user sends still runs.
- **Trust.** A project's own hooks (`.claude/settings.json`), MCP servers (`.mcp.json`) and plugins run only once the user trusts them as they are; the approved setup is stored, and any change makes it untrusted again. Each session checks the files in its own worktree. Untrusted, Claude Code starts with hooks off (its own setting can't spare the user's) and the project's servers and plugins disabled. Codex loads a project's config only for folders it trusts itself.
- **Goals.** A goal thread has no worktree of its own. A read-only Planner session reads the project and answers each message with a short summary and a list of tasks (title, prompt, acceptance criteria, and earlier tasks that must merge first); planning again replaces the drafts and keeps tasks already approved. Approved tasks start as Ship-a-change threads, each in its own worktree from the freshest default branch, once their blockers have merged, at most two per project with an agent at work; a task waiting on the user or on CI frees its slot. Open GitHub issues can seed a new thread.
- **Logs** rotate daily in `~/.ferro/logs`, seven files kept. `FERRO_LOG` sets the filter.

## The app

- **Quitting** while threads run asks whether to keep them running (the default: the daemon carries on and the app catches up when reopened) or to stop them.
- **Main process** finds or starts `ferrod` (bundled under `Resources` when packaged, `target/debug` in development), connects, and reconnects with backoff when the daemon goes away.
- **Versions** must match exactly. The app asks `daemon.version` on connect and replaces a daemon whose build or `PROTOCOL_VERSION` differs, so an upgrade never talks to an old daemon.
- **Renderer** is sandboxed with context isolation and a strict CSP, served over `app://` once built. It reaches the main process only through the typed API that `preload` exposes, and only for the methods in `WINDOW_METHODS`.
- **Cards** split the window; each tab shows the open thread as a Thread, Board, Changes, Files, Shell, Dev server or Preview card. The Board lays out a goal's tasks, or else the project's threads, by what they need: drafts, working, needs you, done. The layout, review comments and review marks persist in local storage. Preview frames only `localhost` pages; links leave the app only as `https` or loopback `http`.
- **Commands** are declared once in `src/shared/commands.ts` with their keys. The menu bar shows each key but doesn't claim it, so the key reaches the page, where a focused terminal keeps ⌘K; the window runs the command, whether it came from a key, the menu or the palette. Esc closes the most recently opened view first.
- **Window** size, position and full screen come back on the next launch, unless the display they were on is gone. A renderer that crashes reloads; a second crash within 10 seconds asks before reloading again.
- **Notifications** follow one rule: a thread that starts waiting, stops or finishes makes a toast when the window has focus and the user is on another thread, and a system notification when the window is in the background; clicking either opens the thread. Each kind can be turned off in Settings, and the Dock badge counts the threads waiting.
- **Updates** come through `electron-updater` from the feed named by `publish` in `electron-builder.yml`. A build with no feed (dev builds, and packaged ones until a feed is chosen) never checks. A new version downloads in the background and installs on the next quit or from the sidebar's **Restart to update**; Squirrel.Mac installs only builds signed with the same Developer ID, so unsigned builds download an update but can't install it.

## The protocol

`crates/ferro-protocol` declares every method once: name, params and result. That one declaration produces the daemon's handler trait, its dispatcher and the TypeScript types the client is checked against, so the two sides can't drift. Errors use JSON-RPC's standard codes, and the client pairs each reply with its request by id. Notifications (`thread.event`, `thread.delta`, `thread.updated`, `terminal.output`, `terminal.updated`, `task.updated`, `task.removed`, `project.updated`, `settings.updated`, `spend.updated`) are declared the same way and go to every client. A client that falls behind is disconnected and catches up from the thread logs and terminal scrollback.
