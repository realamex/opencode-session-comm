# OpenCode Session Comm

[English](README.md)

使用 `spawn_session` 创建同一 OpenCode 服务中的对等会话，再通过 `ask`、`send` 和 `answer` 异步协作。回复自动去重；开启会话 Tab 后，派生会话会在后台打开。

```sh
opencode plugin add github:realamex/opencode-session-comm
npx skills add realamex/opencode-session-comm
```

本地克隆可用 `./install.sh --all` 链接插件和 Skill；`./install.sh --uninstall` 只移除本克隆拥有的软链。`spawn_session` 支持显式模型、插件预设或 UE Pack 的 `prompt-toolbar` 预设，见 [V2 配置示例](examples/opencode-snippet.json)。

需要跨 cmux 工作区或跨 Harness 协作时，请使用 [cmux-municate](https://github.com/realamex/cmux-municate)。详细中文文档见 `docs/`。
