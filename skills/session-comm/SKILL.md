---
name: session-comm
description: Start peer OpenCode sessions with cold-start briefs, or use ask, send, and answer for asynchronous collaboration, review, and blocker escalation.
---

# Session Comm

Use `spawn_session` to start a new peer OpenCode session (not a subagent) that the person can inspect, switch between `plan` and `build`, and authorize directly.

## Spawning

1. Choose the target role and parameters:
   - `title`: short, specific session title.
   - `agent`: defaults to `"plan"`. **All** spawned sessions (execution, coding, config/ops, analysis, etc.) MUST keep `"plan"` (or omit `agent`) unless the person explicitly asks to start directly in `"build"` (e.g., "直接用 build 模式启动" / "跳过新会话 plan 阶段"). Do **not** treat task or plan approval ("同意方案", "同意推荐", "请让新会话落地") as a `"build"` mode override.
   - `profile`: semantic preset id such as `"plan"` (planning/research/analysis), `"exec"` (execution/coding), or `"general"`. Resolved via plugin config (`options.profiles`) and optional `prompt-toolbar` presets in `cli.json`.
   - `model`: optional explicit override (`"providerID/modelID"` or `"providerID/modelID#variant"`). Takes precedence over `profile`. If neither `model` nor a resolvable `profile` is available, `spawn_session` fails with a configuration hint — report that to the person instead of guessing.
   - `directory`: optional working directory; omit by default to inherit the calling session's directory and project context. Only pass it explicitly when the new session genuinely needs a different workspace root (e.g., another repository or an isolated git worktree).
   - `prompt`: the cold-start brief based on Template A or Template B below.
2. Pre-flight check before calling `spawn_session`:
   - `agent` is `"plan"` (or omitted), unless the person explicitly requested `"build"`.
   - If the brief contains an explicit modification/change plan (execution session), it uses Template A and retains all mandatory lifecycle clauses (including Phase 1 `plan` gate, 3-round deadlock escalation, and Phase 2 post-execution read-only review via `ask` / result verification).
   - Put the brief directly in `prompt` without writing the full brief in this session first.
3. Call `spawn_session` once. The tool automatically records the source session ID in two places — do not manually query or hardcode your own session ID:
   - `[spawn from=<source_session_id>]` prepended to the new session's first message;
   - `upstream-session` persisted in the new session's instructions (survives compaction), plus `spawned-sessions` updated in this session's instructions.
4. Stop when the tool returns. Briefly report the created session's `title`, `session_id`, `agent`, and resolved `model`; do not repeat the prompt body, do not poll, and do not read the new session.

## Mandatory Lifecycle for Execution Sessions

An **execution session** is any spawned session whose cold-start brief **explicitly plans a modification/change** (code, config, environment/services, scripts, or docs). Sessions whose brief does not contain an explicit modification plan (investigation, research, design analysis) are analysis sessions and use Template B.

For every execution session, **always instantiate Template A** — do not freehand a stripped-down prompt just because the task is non-coding (e.g., ops/config) or because the plan was already settled in the source session. Unless the person explicitly asks to skip a step, every execution brief must preserve:

1. **Phase 1 `plan` gate**: inspect current state first and wait for the person to switch to `build` and authorize execution. (If the plan was already finalized in the source session and local inspection reveals no new ambiguities, Phase 1 may skip `ask` and stop directly to wait for `build`.)
2. **3-round deadlock escalation**: if the same blocking issue fails to converge after 3 local attempts, stop and escalate via `ask`.
3. **Mandatory post-execution review**: after execution and self-checks pass, follow [Asking](#asking) and send an `ask` to the source session inviting a read-only static review / result verification before handing off to the person.

## General Engineering Norms (Default for Coding Execution Briefs)

When an execution session involves codebase changes (unless overridden by a project's own specification document), include these norms:

- **Low-intrusion architecture**: keep responsibilities and dependency directions clean; extend through existing interfaces without unrelated refactors.
- **Batched edits**: within an authorized slice, map call sites, interfaces, and references first; write cohesive changes together before refreshing, compiling, or verifying.
- **No default TDD**: unless explicitly requested, do not use TDD, add new tests, or run full regression suites by default. If changes break existing tests' compilation, fix or escalate per project rules.
- **Separate construction details & doc ownership**: unlanded implementation details live in a shared `施工细节.md` (use the project's existing path if defined, otherwise one shared `施工细节.md` in the relevant doc directory). Execution sessions do not edit design docs or clean up `施工细节.md` (at most mark required completion status if asked); doc maintenance and cleanup are owned by the source session at acceptance.

## Cold-Start Templates

Fill angle brackets with concrete paths and boundaries. Prefer path pointers over pasting whole design documents.

### Template A: Execution Session (Default `agent: "plan"`, `profile: "exec"`)

Use whenever the cold-start brief explicitly specifies a modification/change plan (coding, config, ops, or doc changes). Omit code-only items marked `（如适用）` when they do not apply, but keep the two-phase gate, 3-round escalation, and post-execution review via `ask` intact.

```text
### 角色与范围
你是执行会话（编码 / 配置 / 运维）。在已锁定范围内先核对现状与方案，待人切换至 build 模式授权后再落地。
不改验收标准，不扩大范围；验收通过前不 git commit（如适用）。
除按要求标记必要完成度外，不修改设计/进度文档，不自行清理施工细节文档（如适用，由源会话在验收收口时统一维护）。

### 依据
- 项目规范：<如有则填规范路径，如项目 README；无则略>
- 设计/任务依据：<当前设计、计划、任务单路径，或已确认的变更清单>
- 施工细节：<如有则填共享施工细节文档路径与对应节名；无则略>
- 硬性边界：<本次不可越过的约束、安全边界与明确不做项>

### 通用工程纪律（编码任务适用；非编码任务可按需精简）
- 保持低侵入与清晰依赖方向，不夹带无关重构。
- 集中落盘：先查齐调用点与引用，相关性高的改动一次写齐后再统一编译/校验。
- 默认不做 TDD：未明确要求不新增测试或跑全量回归；若破坏已有测试编译须同步处理。

### 第一阶段（当前处于 plan 模式）
1. 核对现状与具体待改项（文件、类型、接口、配置/服务状态与验证方式），列出与设计或现网不一致/含糊的疑点。
2. 若存在新增疑点，按本 Skill 的 Asking 小节，用 `ask` 向 `[spawn from=…]` 标注的源会话发起第一阶段审核与答疑；若方案已在源会话定案且核对现状无新增疑点，可跳过本轮 `ask`。
3. 消化答复并确认无剩余疑点后，输出最终执行方案并停下，等待人切换至 build 模式授权开工。

### 第二阶段（仅当人切换模式并明确授权开工后）
1. 按授权范围集中落盘，完成必要编译与定向验证。
2. 若同一编译/测试/运行阻塞在本地尝试修复超过 3 轮仍未解决，停止继续盲试，整理现象、报错与已尝试方案，用 `ask` 上报源会话询问处理思路，由源会话决定后续方向或叫停升级给人。
3. 自检通过后，按本 Skill 的 Asking 小节，用 `ask` 向源会话邀请只读静态审核/结果复核；若审核提出阻塞项则按意见修复并复审，直至收到审核通过或源会话叫停。
4. 交付验收核对表、手测/复核步骤与验证摘要，等待人过验收门。
```

### Template B: Analysis / Investigation Session (Default `agent: "plan"`, `profile: "plan"`)

Use when the cold-start brief does **not** carry an explicit modification plan (investigation, research, or design analysis).

```text
### 角色与目标
你是专题分析会话。围绕下方目标与线索深入排查并给出结论。
分析完成后直接在本会话本地输出结论即可，不要主动向源会话回传结论。

### 依据与线索
- 项目规范：<如有则填路径；无则略>
- 目标问题：<要查清的核心问题>
- 初步线索：<日志、链接、路径、已排除假设>
- 范围边界：<需要关注与无需展开的部分>

### 协作规则
- 仅在排查过程中确实缺少上游背景或决策信息时，加载 `session-qa` skill 用 `ask` 向 `[spawn from=…]` 标注的源会话提问。
- 无需就分析结果向源会话发送 `send`、`ask` 或 `answer`。
```

## Messaging

Two live OpenCode sessions on the same local service exchange one question at a time. `ask` and `answer` only queue a message. They return when the message is admitted. They do not wait, and they do not read the other session.

The message stays queued while the recipient is busy. The recipient handles it after the current turn ends. A queued message is a normal user message in that session and remains in its context.

## Markers

`ask` creates `request_id` as a compact local timestamp (`YYYYMMDD_HHmmss_SSS`, e.g. `20261130_115239_670`). `answer` repeats that timestamp. The same timestamp is the same question. A session id is an address, not a request id.

```text
[ask id=<timestamp> from=<sender session id> to=<recipient session id>]
<text>
[/ask]
```

```text
[answer id=<timestamp> from=<sender session id> to=<recipient session id>]
<text>
[/answer]
```

```text
[send id=<timestamp> from=<sender session id> to=<recipient session id>]
<text>
[/send]
```

The tool writes the markers. Pass only `to` and `text` to `ask` and `send`. Pass `to`, `request_id`, and `text` to `answer`. Put the body directly in `text`; the tool sends it unchanged. Do not write the full `text` in this session before calling the tool, and do not repeat the sent body or raw session id after it returns. `send` creates its own timestamp. Nothing is paired back to it.

One `ask` may contain several questions. They share one timestamp and one `answer`. A later question is a new `ask` with a new timestamp. The new message has no field pointing at the previous timestamp. Its wording may refer to the earlier answer.

An `[answer id=<timestamp>]` in this session means that question has been answered. Until that message arrives, it has not. Do not look in the other session to decide.

Each timestamp is answered once. If `answer` reports `duplicate: true`, that timestamp was already sent. Do not send it again.

## Asking

1. Call `ask` once with `to` set to the other session id and `text` containing the plan and questions. Do not write the full body in this session first.
2. Stop when the tool returns. Do not repeat the sent text, do not poll, do not read the other session, and do not wait in the shell.

## Sending

1. Call `send` once with `to` set to the other session id and `text` containing the message. Do not write the full message in this session first.
2. Stop when the tool returns. Do not repeat the sent text, do not wait for a reply, and do not treat silence as unfinished work.

## Answering

Treat a user message that starts with `[send id=…]` as an ordinary message from the other live session. Reply in this session. Do not call `answer`, `send`, or `ask` because it arrived. A later `ask` still follows the rules for questions and reviews, not the arrival of this message.

Treat a user message that starts with `[ask id=…]` as a question from the other live session.

Leave the current turn alone. Handle the ask when it is delivered.

When every point has a definite answer, call `answer` once with `to` set to the `from` on the ask, `request_id` set to the ask timestamp, and `text` containing the complete answer. Do not write the full answer verbatim in this session first; after calling `answer`, briefly summarize the Q&A (what was asked and the settled conclusion) for this session.

When any point has no definite answer, do not call `answer`. Write a question report for the person in this session, then wait. After the person has settled every open point and has asked you to reply to the source session, call `answer` once with the original timestamp and `text` containing the complete answer covering every question (the report and the discussion stay out of `text`), then briefly summarize the settled Q&A in this session instead of repeating `text` verbatim.

## After an answer

Do not call `answer` in response to `[answer]`.

For an ordinary question, send another `ask` only when a point is still unclear or the answer raises a new question. Leave out points that are already clear, call `ask` once with only the open questions directly in `text` (using a new timestamp), then stop. Changes made after an ordinary answer do not by themselves start another ask.

A review context is an exchange whose subject is a review, a re-review, an acceptance check, or another request of that kind. Only inside a review context does a change, with no new question, start another ask. After the review answer arrives, look at this session's own work. If it changed to follow opinions in that answer, call `ask` once with a new timestamp and put the review invitation covering those unreviewed changes directly in `text`, then stop and wait.

Inside a review context, stop when the answer states that it has no new opinions, or that it refuses to continue the back-and-forth. Do not send another review ask after either statement. Later edits that do not come from that answer do not reopen it.

When this session answers a review invitation and has no new opinions, say that in the answer. When it refuses another round, say that in the answer.

### Pacing and Escalation Limits

The reviewing (source) session owns the pacing of review and debug back-and-forth:

- **Per-blocking-issue limit (3 rounds)**: If the same blocking issue fails to converge after 3 consecutive rounds of review/fix, do not push a 4th automated round. Send a final `answer` that explicitly refuses another round and instructs the other session to pause for human intervention, then write an escalation report in this session for the person (summarizing the blocking issue, what the 3 rounds tried and why they failed, and concrete options to decide).
- **Local debug deadlock escalation**: When another session sends an `ask` reporting that it hit its local 3-round self-debug limit, reply with `answer` if this session has a definite fix or direction; otherwise follow the standard unanswered rule (do not call `answer`, write a report for the person in this session, and wait).
