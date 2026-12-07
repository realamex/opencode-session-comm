# OpenCode Session Comm

[English](README.md)

面向 OpenCode V2 的对等多会话协作插件。使用 `spawn_session` 创建可随时人工接管的**对等顶级会话**（而非黑盒 subagent），再通过 `ask`、`send` 和 `answer` 在同一本地服务中异步协作——支持后台自动开 Tab、防上下文压缩会话绑定与回复幂等去重。

## 核心功能

- **可控的对等会话**：`spawn_session` 默认以 `plan` 模式创建顶级会话，开启会话 Tab 后自动在后台静默打开分页，你随时可以查看、切 `plan`/`build` 或直接接管。
- **异步问答与幂等回复**：`ask`、`send`、`answer` 走队列异步投递，不阻塞、不轮询；`answer` 通过持久化账本（`plugin-data/session-comm.json`）硬保证去重不重发。
- **防压缩双向绑定**：自动将上下游会话 ID 写入会话指令区，触发上下文压缩后仍不丢失通信地址。
- **模型预设联动**：`spawn_session` 支持显式 `model`、插件 `options.profiles`，或直接复用 [opencode-ue-pack](https://github.com/realamex/opencode-ue-pack) 中 `prompt-toolbar` 的预设方案。

## 预期用法

以一个**规划 / 枢纽会话**专注架构、答疑与复审，将具体编码或调研任务派发给干净的对等新会话：

- **执行会话（默认 `plan` → `build` → 复审闭环）**：枢纽会话调用 `spawn_session` 投递冷启动简报 → 新会话在 `plan` 模式核对现状，有疑点通过 `ask` 问枢纽 → 确认无误后由你切到 `build` 授权落地 → 完成后通过 `ask` 邀请枢纽只读复审 → 交付你验收。
- **专题分析会话**：用于排查或调研，完成后直接在本地输出结论，不主动回传打扰枢纽，仅缺上游决策时用 `ask` 提问。

```mermaid
flowchart TD
    H["规划 / 枢纽会话"] -->|"spawn_session（默认 plan）"| E["执行会话（后台自动开 Tab）"]
    E -->|"有疑点 / 3 轮阻塞：ask"| H
    H -->|"answer 答疑"| E
    E --> G{"人切至 Build<br/>明确授权"}
    G -->|"编码与自检完成：<br/>ask 邀请只读复审"| H
    H -->|"answer 通过 / 指出阻塞"| E
    E --> A["人最终验收"]
```

## 安装

```sh
opencode plugin add github:realamex/opencode-session-comm
npx skills add realamex/opencode-session-comm
```

本地克隆可用 `./install.sh --all` 链接插件和 Skill；`./install.sh --uninstall` 只移除本克隆拥有的软链。V2 权限放行与 `options.profiles` 示例见 [examples/opencode-snippet.json](examples/opencode-snippet.json)。

## 适用边界

- 仅需**单机 OpenCode 内部**多会话协作时，使用 **`opencode-session-comm`**。
- 需要**跨 `cmux` 工作区或跨 Harness**（OpenCode、`agy`、Claude Code、Codex 等）协作时，请使用 **[cmux-municate](https://github.com/realamex/cmux-municate)**。

详细中文设计与协议文档见 `docs/`。
