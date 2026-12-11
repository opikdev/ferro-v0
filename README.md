# Ferro

An agent development environment and software factory for macOS. You drive coding agents and see every step: cards, diffs, timelines and what they make.

## Requirements

- macOS on Apple silicon
- Node 26 or later, and pnpm 12 (the exact version is `packageManager` in `package.json`)
- Rust through rustup; `rust-toolchain.toml` pins the version
- CMake, which builds the speech engine dictation runs on (`brew install cmake`)

## Develop

```sh
pnpm install
pnpm dev
```

`pnpm dev` builds `ferrod` and opens the app with live reload.

## Test

```sh
pnpm check                          # Rust and TypeScript: format, lint, types, unit tests
pnpm --filter @ferro/desktop e2e    # the app against a real ferrod
```

## Package

```sh
pnpm package
```

This writes `apps/desktop/release/Ferro-<version>-arm64.dmg`, and the zip that updates install from. The build is unsigned, so on first launch macOS blocks it: open **System Settings › Privacy & Security** and choose **Open Anyway**.

## Read next

- [AGENTS.md](AGENTS.md): layout, commands and rules for working in this repo
- [docs/architecture.md](docs/architecture.md): how the app and the daemon fit together
