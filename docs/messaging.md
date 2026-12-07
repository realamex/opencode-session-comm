# 异步消息协议

`session-comm` 的 Server 端向任意会话提供 `ask`、`send`、`answer` 三个直调工具，用于在同机多个存活的 OpenCode 会话之间进行**异步、可配对、可幂等去重**的消息通信。

---

## 一、定位与分层边界

```mermaid
flowchart LR
    subgraph Plug["插件层：plugins/session-comm/"]
        T1["ask / send / answer<br/>队列投递与防自发"]
        T2["幂等账本<br/>plugin-data/session-comm.json"]
    end

    subgraph Skill["协议层：skills/session-comm/"]
        S1["问答状态机与审核礼仪<br/>轮数上限与人工升级"]
    end

    subgraph Spawn["派生：spawn.ts"]
        P1["创建对等会话<br/>注入源会话 ID"]
    end

    Skill -->|调用| Plug
    Spawn -.提供会话关联.-> Skill
```

- **本插件负责（机制与硬约束）**：将消息按统一标记帧异步入队到目标会话、生成单调递增的请求时间戳、拒绝向自身发送，并在持久化账本层硬保证 `answer` 的单次发送幂等性。
- **配套说明**：
  - 何时提问、何时汇报给人、审核往返轮数上限与终止条件 → 归 `skills/session-comm/SKILL.md`；
  - 创建会话、解析模型和冷启动派发 → [创建对等会话](spawning.md)。

---

## 二、异步投递模型与消息帧

三个工具全部采用 **fire-and-forget 异步队列投递**（通过 OpenCode 服务端 `session.prompt` 以 `delivery: "queue"`、`resume: true` 准入）：

- 工具在消息被目标会话收件箱准入后即刻返回回执，**不等待对方生成回复，也不读取对方会话上下文**；
- 目标会话繁忙时消息在队列中保留，待其当前轮次结束后作为普通用户消息进入上下文处理。

### 标记帧格式

工具自动为正文包裹统一标记头尾，调用方只需传入纯正文：

```text
[<kind> id=<request_id> from=<sender_session_id> to=<recipient_session_id>]
<text>
[/<kind>]
```

- `<kind>` 取值为 `ask`、`answer` 或 `send`；
- `<sender_session_id>` 由插件从当前执行上下文自动填入，不允许调用方伪造；
- `<text>` 原样透传，不做改写。

---

## 三、工具契约与校验规则

三个工具均以直调方式注册（不走 Code Mode），；仍受 OpenCode 的 `permissions` 和 `policies` 约束。

| 工具 | 语义 | 必填输入 | 配对关系 |
| --- | --- | --- | --- |
| `ask` | 向目标会话发出一组问题 | `to`、`text` | 自动生成新的 `request_id`，期待对方后续以同一 `request_id` 调用 `answer` 回复 |
| `send` | 向目标会话发送单向通知/增量指令 | `to`、`text` | 自动生成新的 `request_id`，无配对回信语义，对方仅在本地处理 |
| `answer` | 针对指定 `ask` 回传完整答复 | `to`、`request_id`、`text` | 复用原 `ask` 的 `request_id` 与发送方地址，每个 `(发送方会话, request_id)` 仅实际投递一次 |

### 统一输入校验与不变量

- **会话 ID 格式**：`to` 必须匹配 `ses_[A-Za-z0-9]+`；
- **防自发**：`to` 等于当前调用会话 ID 时直接拒绝报错；
- **正文非空**：`text` 必须为非空字符串；
- **请求 ID 格式**：`answer` 的 `request_id` 必须匹配 `YYYYMMDD_HHmmss_SSS`（本地时间格式）。

### 统一回执结构（JSON）

```json
{
  "accepted": true,
  "request_id": "20261130_144532_107",
  "message_id": "msg_...",
  "to": "ses_...",
  "delivery": "queue",
  "duplicate": false
}
```

---

## 四、关键机制与持久化约束

1. **单调递增本地时间戳（`request_id`）**
   - `ask` 与 `send` 使用本地时间生成 `YYYYMMDD_HHmmss_SSS`；
   - 进程内维护上一次分配的毫秒值，同一毫秒内连续调用自动加 1 毫秒，确保单进程内 `request_id` 严格单调递增、不碰撞。

2. **`answer` 持久化幂等账本**
   - **存储路径**：按 `OPENCODE_CONFIG_DIR`、`$XDG_CONFIG_HOME/opencode`、`~/.config/opencode` 的顺序选择配置目录，再拼接 `plugin-data/session-comm.json`；
   - **去重维度**：以「回复方会话 ID + `request_id`」作为唯一键记录已投递的回执（`message_id`、`to`、`delivery`）；
   - **重复调用语义**：同一会话对同一 `request_id` 再次调用 `answer` 时，不再向目标会话投递新消息，直接返回初次投递的原始回执并将 `duplicate` 置为 `true`；
   - **并发与落盘安全**：对账本的「读取 → 判重 → 投递 → 回写」全过程在进程内串行互斥执行；写盘采用同目录临时文件写入后原子重命名替换，避免并发竞态或进程中断导致账本损坏。
