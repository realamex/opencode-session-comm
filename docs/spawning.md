# 创建对等会话

本插件为 OpenCode V2 Server + TUI 插件（`index.ts` + `tui.ts`），向任意会话提供 `spawn_session` 直调工具，用于创建可人工接管的**对等顶级会话**（非 `subagent`），并向会话通信工具和 `prompt-toolbar` 提供源会话关联。

---

## 一、定位与职责边界

```mermaid
flowchart LR
    SS["session-comm<br/>拉起与冷启动"] -->|创建对等会话| New["新会话<br/>默认 plan"]
    New -->|ask 审核/答疑/阻塞上报| Hub["源会话<br/>规划/审核枢纽"]
    Hub -->|answer / send| New
    New -.读取 metadata.-> TB["prompt-toolbar<br/>TUI 预设联动"]
```

- **本插件负责**：原子创建对等会话、按优先级解析模型/档位预设、双向写入防压缩会话映射、写入 `session.metadata["session-comm"]`、附带 `[spawn from=<id>]` 头并投递首条冷启动消息。
- **职责边界**：问答见[消息协议](messaging.md)，专项规范由各项目维护。
- **冷启动约束（配套 `skills/session-comm/SKILL.md`）**：所有类型冷启动会话默认均以 `plan` 模式启动；冷启动文本中明确规划了修改计划的执行会话（编码、配置、运维、文档变更等）统一遵循 `plan -> build -> 静态审核/结果复核` 闭环。

---

## 二、`spawn_session` 工具契约

- **注册方式**：`options: { codemode: false }`（直调工具，与 `ask`/`answer`/`send` 一致）。
- **权限策略**：在 `~/.config/opencode/opencode.json` 的 `policies` 中可配置 `tool.use` 策略；实际工具权限仍由 OpenCode 的 `permissions` 决定。

### 输入参数

| 字段 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `title` | 是 | — | 新会话标题（非空） |
| `prompt` | 是 | — | 首条冷启动正文（非空） |
| `agent` | 否 | `"plan"` | 目标 agent ID，校验在目标目录存在、非隐藏且非 `subagent`；所有冷启动默认保持 `"plan"`，仅在用户明确要求直启 `"build"` 时覆盖 |
| `profile` | 否 | — | 语义预设 ID（如 `"plan"` / `"exec"` / `"general"`）；若同时传了 `model` 则忽略并置为 `null` |
| `model` | 否 | — | 显式模型覆盖，格式 `"providerID/modelID"` 或 `"providerID/modelID#variant"` |
| `directory` | 否 | 当前会话目录 | 目标工作目录（传给 `location`）；默认留空沿用源会话目录，跨目录触发冷启动时自动等待目标 `location` 装配就绪 |

### 返回值（JSON）

```json
{
  "session_id": "ses_...",
  "title": "...",
  "agent": "plan",
  "model": { "providerID": "openai", "id": "gpt-5", "variant": "medium" },
  "profile": "exec",
  "directory": "/path/to/project"
}
```

---

## 三、模型与预设解析优先级

当创建新会话确定模型时，按以下顺序解析（命中即停）：

1. **显式 `model` 参数**：最高优先级；解析 `providerID/modelID[#variant]` 并用 `ctx.model.list()` 校验存在性（若指定 `variant` 则同步校验）。
2. **`session-comm` 插件自身配置**（`opencode.json` 中插件 `options.profiles`，默认空 `{}`）：
   - 结构支持按 `profile -> agent` 映射到 `{ providerID, modelID, variant? }` 或 `"providerID/modelID[#variant]"`（与 `prompt-toolbar` 一致）。
3. **可选兼容读取 `~/.config/opencode/cli.json` 中的 `prompt-toolbar` `options.presets`**：
   - 按 `preset.id === profile` 匹配，再按目标 `agent`（如 `"plan"` / `"build"`）取对应 `{ providerID, modelID, variant }`。
   - 不强依赖 `prompt-toolbar` 存在；文件缺失或无匹配项时静默落入下一步。
4. **未命中（Fail-fast）**：
   - 不静默猜测模型；抛出清晰错误，提示用户在 `opencode.json` 的 `session-comm` `options.profiles`（或 `cli.json` 的 `prompt-toolbar` `options.presets`）中配置对应 `profile`，或在调用时显式传入 `model`。

---

## 四、跨会话上下文与 TUI 联动

1. **创建顶级对等会话**：调用 `ctx.session.create({ title, agent, model, location, metadata })`，**严禁传入 `parentID`**（避免退化为 subagent 回推 `<background-result>`）。
2. **首条消息标记头**：投递 `prompt` 时由工具自动包装为：
   ```text
   [spawn from=<context.sessionID>]
   <prompt>
   ```
   使用 `delivery: "queue", resume: true`。
3. **双向防压缩指令块**（`ctx.session.instructions.entry.put`）：
   - **新会话**：写入 `key: "upstream-session"`，值为 `{ session_id, title }`（无标题时 `title: null`）；新会话触发压缩后仍不丢失 `ask` 目标。
   - **源会话**：按 `sourceSessionID` 串行化读取并更新 `key: "spawned-sessions"`，保留最近 20 条 `{ session_id, title, profile, agent }` 条目；源会话触发压缩后仍记得各个派生会话的 ID 供后续 `send`。
4. **`session.metadata` 命名空间键（与 `prompt-toolbar` 松耦合联动）**：
   - 创建新会话时写入：
     ```json
     {
       "session-comm": {
         "from": "<context.sessionID>",
         "profile": "<profile 或 null>"
       }
     }
     ```
   - `tui-plugins/prompt-toolbar/tui.tsx` 在首次初始化未记录会话的预设时（仅当 `!(sid in presetStore.bySession)`）优先读取 `info.metadata["session-comm"].profile`（`profile: null` 同样显式固化为自定义，不被 `lastPresetId` 覆盖）。
5. **TUI 自动静默开分页**（`plugins/session-comm/tui.ts`）：
   - 与 `index.ts` 同目录提供 `tui.ts`，OpenCode 服务端加载本目录插件时由 TUI 自动加载，无需改动 `cli.json`。
   - 监听 `session.created`，仅当新会话非子会话、携带 `metadata["session-comm"].from`、该源会话 `from` 位于当前 TUI 窗口（当前路由或已开分页）、目标未在已开分页中且 `context.ui.tabs.enabled()` 为真时，调用 `context.ui.tabs.open(newSessionID)` 在后台静默打开分页，不抢占源会话焦点。

---

## 五、跨目录冷启动校验与重试契约

OpenCode Server 在首次访问某工作目录（或该目录空闲被 `location services evicted` 回收后再次访问）时，`location services booted` 仅表示基础服务已起，插件（如内置 `plan` agent）、provider 与 model 注册表会异步完成装配（通常滞后约 `100~300ms`，随后触发 `provider.updated` / `model.updated` / `agent.updated`）。

为避免跨目录 `spawn_session` 撞上该竞态窗口而误报不可用，`spawn.ts` 的前置校验遵循以下契约：

1. **热路径零延迟**：`ctx.agent.list({ location })` 与 `ctx.model.list({ location, types: ["chat"] })` 首次查询命中即刻继续，不增加额外等待。
2. **跨目录冷启动有界轮询**：仅当首次查询未命中且 `location.directory !== source.location.directory` 时，以短间隔（`100ms`）在有界超时（`3000ms`）内轮询重查，目标 `agent` 或 `model` 一旦就绪立即结束等待。
3. **超时 Fail-fast 与诊断**：超过等待上限仍未命中则抛出明确错误；其中 `agent` 不可用报错附带当前实际查到的顶层可用 agent ID 列表（`available: [...]`），便于区分真实配置缺失与注册表未就绪。
