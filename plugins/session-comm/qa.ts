import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { Plugin } from "@opencode/plugin"
import type { ToolEditor } from "./index"

const configDirectory = process.env.OPENCODE_CONFIG_DIR ||
  path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode")
const LEDGER = path.join(configDirectory, "plugin-data", "session-comm.json")

type Receipt = {
  accepted: true
  request_id: string
  message_id: string
  to: string
  delivery: "queue"
  duplicate: boolean
}

type Ledger = {
  answers: Record<string, { message_id: string; to: string; delivery: "queue" }>
}

export function frame(kind: "ask" | "answer" | "send", requestID: string, from: string, to: string, text: string): string {
  return `[${kind} id=${requestID} from=${from} to=${to}]\n${text}\n[/${kind}]`
}

export function sessionID(value: string): string {
  const id = value.trim()
  if (!/^ses_[A-Za-z0-9]+$/.test(id)) throw new Error("session-comm: to must be an OpenCode session id (ses_…)")
  return id
}

export function requestID(value: string): string {
  const id = value.trim()
  if (!/^\d{8}_\d{6}_\d{3}$/.test(id)) throw new Error("session-comm: request_id must be the YYYYMMDD_HHmmss_SSS timestamp from the ask message")
  return id
}

export function body(value: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error("session-comm: text is required")
  return value
}

let lastRequestMs = 0

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0")
}

export function formatRequestID(ms: number): string {
  const date = new Date(ms)
  const ymd = `${pad(date.getFullYear(), 4)}${pad(date.getMonth() + 1, 2)}${pad(date.getDate(), 2)}`
  const hms = `${pad(date.getHours(), 2)}${pad(date.getMinutes(), 2)}${pad(date.getSeconds(), 2)}`
  const millis = pad(date.getMilliseconds(), 3)
  return `${ymd}_${hms}_${millis}`
}

export function nextRequestID(now = Date.now()): string {
  const ms = now <= lastRequestMs ? lastRequestMs + 1 : now
  lastRequestMs = ms
  return formatRequestID(ms)
}

function ledgerKey(from: string, requestId: string): string {
  return `${from}\n${requestId}`
}

let chain: Promise<unknown> = Promise.resolve()

function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn)
  chain = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

async function readLedger(): Promise<Ledger> {
  try {
    const parsed = JSON.parse(await readFile(LEDGER, "utf8")) as Partial<Ledger> | null
    const answers = parsed && typeof parsed === "object" && parsed.answers && typeof parsed.answers === "object" ? parsed.answers : {}
    return { answers }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { answers: {} }
    throw error
  }
}

async function writeLedger(ledger: Ledger): Promise<void> {
  await mkdir(path.dirname(LEDGER), { recursive: true })
  const temporary = `${LEDGER}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify(ledger), "utf8")
  await rename(temporary, LEDGER)
}

function receipt(requestId: string, messageID: string, to: string, duplicate: boolean): Receipt {
  return { accepted: true, request_id: requestId, message_id: messageID, to, delivery: "queue", duplicate }
}

function messageID(admitted: { id?: string; data?: { id?: string } }): string {
  const id = admitted.id ?? admitted.data?.id
  if (!id) throw new Error("session-comm: the prompt was admitted without a message id")
  return id
}

async function deliver(
  prompt: (input: { sessionID: string; text: string; delivery: "queue"; resume: true }) => Promise<{ id?: string; data?: { id?: string } }>,
  kind: "ask" | "answer" | "send",
  requestId: string,
  from: string,
  to: string,
  text: string,
): Promise<Receipt> {
  const admitted = await prompt({
    sessionID: to,
    text: frame(kind, requestId, from, to, text),
    delivery: "queue",
    resume: true,
  })
  return receipt(requestId, messageID(admitted), to, false)
}

export function registerQA(ctx: Plugin.Context, editor: ToolEditor) {
  editor.add({
    name: "ask",
    description:
      "Queue a question to another live OpenCode session on this machine. " +
      "Returns as soon as the message is admitted. Does not wait for or read the answer. " +
      "Generates a local timestamp request_id (YYYYMMDD_HHmmss_SSS). The target replies later with answer using that same timestamp. " +
      "A busy target keeps its current turn and receives this after it goes idle.",
    options: { codemode: false },
    input: {
      type: "object",
      properties: {
        to: { type: "string", description: "Target OpenCode session id (ses_…)." },
        text: { type: "string", description: "Plan and questions to send to the target session. Sent verbatim." },
      },
      required: ["to", "text"],
      additionalProperties: false,
    },
    execute: async (raw, context) => {
      const input = raw as { to?: string; text?: string }
      const to = sessionID(input.to ?? "")
      const text = body(input.text ?? "")
      if (to === context.sessionID) throw new Error("session-comm: ask refuses this session; pass the other session id")
      const requestId = nextRequestID()
      const sent = await deliver(ctx.session.prompt, "ask", requestId, context.sessionID, to, text)
      return { content: JSON.stringify(sent) }
    },
  })

  editor.add({
    name: "send",
    description:
      "Queue a message to another live OpenCode session on this machine. " +
      "Returns as soon as the message is admitted. Does not wait for or read a reply. " +
      "The recipient answers locally and does not send anything back. " +
      "A busy recipient keeps its current turn and receives this after it goes idle.",
    options: { codemode: false },
    input: {
      type: "object",
      properties: {
        to: { type: "string", description: "Target OpenCode session id (ses_…)." },
        text: { type: "string", description: "Message to send to the target session. Sent verbatim." },
      },
      required: ["to", "text"],
      additionalProperties: false,
    },
    execute: async (raw, context) => {
      const input = raw as { to?: string; text?: string }
      const to = sessionID(input.to ?? "")
      const text = body(input.text ?? "")
      if (to === context.sessionID) throw new Error("session-comm: send refuses this session; pass the other session id")
      const requestId = nextRequestID()
      const sent = await deliver(ctx.session.prompt, "send", requestId, context.sessionID, to, text)
      return { content: JSON.stringify(sent) }
    },
  })

  editor.add({
    name: "answer",
    description:
      "Queue a completed answer back to the session that asked. text is sent verbatim. " +
      "request_id must be the timestamp on the ask message. " +
      "A second answer from this session for the same timestamp returns the original receipt and does not send again. " +
      "Returns when the answer is admitted, not when the other session reads it. " +
      "A busy recipient receives it after the current turn ends.",
    options: { codemode: false },
    input: {
      type: "object",
      properties: {
        to: { type: "string", description: "Session id from the ask message's from field." },
        request_id: { type: "string", description: "Timestamp id (YYYYMMDD_HHmmss_SSS) from the ask message." },
        text: { type: "string", description: "The complete answer to send back to the asking session. Sent verbatim." },
      },
      required: ["to", "request_id", "text"],
      additionalProperties: false,
    },
    execute: async (raw, context) => {
      const input = raw as { to?: string; request_id?: string; text?: string }
      const to = sessionID(input.to ?? "")
      const requestId = requestID(input.request_id ?? "")
      const text = body(input.text ?? "")
      if (to === context.sessionID) throw new Error("session-comm: answer refuses this session; pass the asker's session id")
      const sent = await exclusive(async () => {
        const ledger = await readLedger()
        const key = ledgerKey(context.sessionID, requestId)
        const previous = ledger.answers[key]
        if (previous) return receipt(requestId, previous.message_id, previous.to, true)
        const result = await deliver(ctx.session.prompt, "answer", requestId, context.sessionID, to, text)
        ledger.answers[key] = { message_id: result.message_id, to, delivery: "queue" }
        await writeLedger(ledger)
        return result
      })
      return { content: JSON.stringify(sent) }
    },
  })
}
