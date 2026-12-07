# OpenCode Session Comm

[简体中文](README.zh-CN.md)

Create a peer OpenCode session with `spawn_session`, then use `ask`, `send`, and `answer` to collaborate asynchronously on the same service. Replies are deduplicated, and the TUI opens spawned sessions in background tabs when session tabs are enabled.

```sh
opencode plugin add github:realamex/opencode-session-comm
npx skills add realamex/opencode-session-comm
```

For a local clone, `./install.sh --all` links the plugin and skill; `./install.sh --uninstall` removes only links owned by that clone. `spawn_session` accepts an explicit model, a configured profile, or a profile from UE Pack's `prompt-toolbar`. See the [V2 configuration example](examples/opencode-snippet.json).

For collaboration across cmux workspaces or different agent harnesses, use [cmux-municate](https://github.com/realamex/cmux-municate).

Detailed notes in `docs/` are maintained in Chinese only. We cannot maintain translations; feel free to use AI to translate them.
