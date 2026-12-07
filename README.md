# OpenCode Session Comm

[简体中文](README.zh-CN.md)

Peer-to-peer multi-session orchestration for OpenCode V2. Create independent peer sessions with `spawn_session` (instead of opaque subagents), then exchange asynchronous `ask`, `send`, and `answer` messages on the same local service—with automatic background Tab opening, compaction-safe session linking, and idempotent reply deduplication.

## Core features

- **Peer sessions you can inspect & control:** `spawn_session` creates a top-level session locked to `plan` mode by default, opens it silently in a background Tab when session tabs are enabled, and lets you switch `plan` / `build` or intervene directly at any time.
- **Async Q&A & idempotent delivery:** `ask`, `send`, and `answer` queue framed messages without blocking or polling; replies are deduplicated via a persistent ledger (`plugin-data/session-comm.json`).
- **Compaction-safe session linking:** Automatically persists upstream and spawned session IDs in session instructions so peers stay connected even after context compaction.
- **Model preset linkage:** `spawn_session` accepts an explicit `model`, plugin `options.profiles`, or presets from [opencode-ue-pack](https://github.com/realamex/opencode-ue-pack)'s `prompt-toolbar`.

## Intended workflow

Use one **Planning / Hub session** to stay focused on design, review, and acceptance while delegating scoped coding or research tasks to fresh peer sessions:

- **Execution session (default `plan` → `build` → review):** The hub calls `spawn_session` with a cold-start brief. The new session inspects the workspace in `plan` mode, asks the hub via `ask` if anything is ambiguous, waits for you to switch it to `build` to implement, and sends a final `ask` for a read-only review before handing off to you for acceptance.
- **Analysis session:** Spawned for investigation or design research; writes conclusions locally without pinging back unless it needs an upstream decision via `ask`.

```mermaid
flowchart TD
    H["Planning / Hub Session"] -->|"spawn_session (default: plan)"| E["Execution Session (Background Tab)"]
    E -->|"Ambiguity or 3-round blocker: ask"| H
    H -->|"answer"| E
    E --> G{"Human switches to Build<br/>and authorizes"}
    G -->|"Changes verified:<br/>ask for read-only review"| H
    H -->|"answer (approve / block)"| E
    E --> A["Human final acceptance"]
```

## Installation

```sh
opencode plugin add github:realamex/opencode-session-comm
npx skills add realamex/opencode-session-comm
```

For a local clone, `./install.sh --all` links both the plugin and skill; `./install.sh --uninstall` removes only links owned by that clone. See [examples/opencode-snippet.json](examples/opencode-snippet.json) for V2 policy and `options.profiles` setup.

## Scope

- Use **`opencode-session-comm`** when you only need multi-session collaboration inside a single local OpenCode service.
- Use **[cmux-municate](https://github.com/realamex/cmux-municate)** when you need collaboration across `cmux` workspaces or across different agent harnesses (OpenCode, `agy`, Claude Code, Codex, etc.).

## Documentation

Sorry—due to limited time and energy, I do not maintain multi-language translations for the other docs. All detailed documentation in [`docs/`](docs/) is written in Chinese; please use an AI tool to translate it as needed.
