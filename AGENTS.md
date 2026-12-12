# Ferro

Ferro is a macOS agent development environment and software factory: you drive coding agents (Claude Code, Codex, Antigravity) and see every step. A Rust daemon, `ferrod`, owns the work and outlives the window; an Electron app shows it. See [docs/architecture.md](docs/architecture.md).

## Layout

| Path                    | What                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `crates/ferrod`         | The daemon: JSON-RPC over a unix socket in `~/.ferro`                                                         |
| `crates/ferro-agents`   | Drives the providers' agent CLIs (Claude Code, Codex, Antigravity) and reports what they do as protocol items |
| `crates/ferro-protocol` | Methods and types shared by the daemon and the app; generates the TypeScript bindings                         |
| `crates/ferro-speech`   | Turns the user's voice into text with a local speech model (transcribe.cpp, Parakeet)                         |
| `packages/protocol`     | The TypeScript client; `src/generated` comes from `ferro-protocol`                                            |
| `apps/desktop`          | The Electron app: `src/main` (process, ferrod supervisor), `src/preload`, `src/renderer` (React)              |

## Commands

| Task                                                           | Command                                      |
| -------------------------------------------------------------- | -------------------------------------------- |
| Run the app                                                    | `pnpm dev`                                   |
| Run it with sample threads for every sidebar case              | `FERRO_SAMPLES=1 pnpm dev`                   |
| Add a fake update and a note every N seconds (with samples)    | `FERRO_SAMPLE_UPDATE=1 FERRO_SAMPLE_NUDGE=N` |
| Every check (fmt, clippy, Rust tests, lint, types, unit tests) | `pnpm check`                                 |
| End-to-end tests                                               | `pnpm --filter @ferro/desktop e2e`           |
| Format                                                         | `cargo fmt --all && pnpm format`             |
| Unsigned DMG                                                   | `pnpm package`                               |

## Rules

- Comments only for a why or a gotcha. Named constants, typed IDs (Rust newtypes, branded TS types), no glob imports, one concern per file.
- Rust lints are warnings-as-errors; silence one with `#[expect(lint, reason = "…")]` on the narrowest item.
- `oxfmt` also sorts Tailwind classes: run `pnpm format` rather than hand-ordering them.
- Protocol changes start in `crates/ferro-protocol/src/methods.rs` (requests) or `notifications.rs` (pushed to clients). `cargo test -p ferro-protocol` regenerates `packages/protocol/src/generated`; commit it, since CI fails on drift. Bump `PROTOCOL_VERSION` on a breaking change.
- UI matches the agreed prototype exactly: its sizes, icons and layout. Hide an action that can't run; never disable it. Settings hold configuration; screens show only what the user acts on.
- Check UI changes in the running app with real clicks, not only tests.
- Commits: one line, `type(scope): description`, no body.

## Gotchas

- Chromium applies `-webkit-app-region` in DOM order, so a later drag region swallows clicks on earlier controls. Render window-chrome controls such as the sidebar toggle after every drag region.
- `ferrod` outlives the app and exits after 30 s with no clients. Tests point `FERRO_HOME` at a temp folder and kill the daemon from `ferrod.pid`.
- Dev builds keep their own userData folder (`Ferro (dev)`), so a dev build and an installed build don't block each other's single-instance lock.
- Builds are unsigned until there is an Apple Developer ID.
