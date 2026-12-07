import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import type { Plugin } from "@opencode/plugin"
import type { ToolEditor } from "./index"

type TargetSpec = { providerID: string; modelID: string; variant?: string }
type SpawnInput = { title: string; prompt: string; agent?: string; profile?: string; model?: string; directory?: string }
type SpawnRecord = { session_id: string; title: string; profile: string | null; agent: string }

const registryRetryInterval = 100
const registryRetryTimeout = 3000

async function queryRegistry<Result, Match>(
  query: () => Promise<Result>,
  find: (result: Result) => Match | undefined,
  crossDirectory: boolean,
) {
  let result = await query()
  let match = find(result)
  if (!crossDirectory || match !== undefined) return { result, match }

  const deadline = performance.now() + registryRetryTimeout
  let timeout: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<undefined>((resolve) => {
    timeout = setTimeout(resolve, registryRetryTimeout, undefined)
  })
  try {
    while (match === undefined) {
      const retry = await Promise.race([delay(registryRetryInterval, true), expired])
      if (!retry || performance.now() >= deadline) break
      const next = await Promise.race([query(), expired])
      if (next === undefined || performance.now() >= deadline) break
      result = next
      match = find(result)
    }
  } finally {
    clearTimeout(timeout)
  }
  return { result, match }
}

function isTopLevelAgent(candidate: { hidden?: boolean; mode: string }) {
  return !candidate.hidden && candidate.mode !== "subagent"
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>
}

function field(value: unknown, key: string): unknown {
  const fields = record(value)
  return fields && Object.hasOwn(fields, key) ? fields[key] : undefined
}

function parseTarget(raw: unknown): TargetSpec | undefined {
  const text = typeof raw === "string" ? raw.trim() : undefined
  const parts = text?.match(/^([^/\s#]+)\/([^#\s]+)(?:#([^#\s]+))?$/)
  const providerID = text !== undefined ? parts?.[1] : field(raw, "providerID")
  const modelID = text !== undefined ? parts?.[2] : field(raw, "modelID") ?? field(raw, "model")
  const variant = text !== undefined ? parts?.[3] : field(raw, "variant")
  if (typeof providerID !== "string" || !providerID.trim() || typeof modelID !== "string" || !modelID.trim()) return
  if (variant !== undefined && (typeof variant !== "string" || !variant.trim())) return
  return { providerID, modelID, variant: variant === "default" ? undefined : variant }
}

async function readToolbarTarget(profile: string, agent: string): Promise<TargetSpec | undefined> {
  const directories = [
    process.env.OPENCODE_CONFIG_DIR,
    process.env.XDG_CONFIG_HOME && path.join(process.env.XDG_CONFIG_HOME, "opencode"),
    path.join(os.homedir(), ".config", "opencode"),
  ]
  for (const directory of new Set(directories)) {
    if (!directory) continue
    let config: unknown
    try {
      config = JSON.parse(await readFile(path.join(directory, "cli.json"), "utf8"))
    } catch {
      continue
    }
    const plugins = field(config, "plugins")
    if (!Array.isArray(plugins)) return
    const toolbar = plugins.find((plugin) => {
      const name = field(plugin, "package")
      return typeof name === "string" && name.includes("prompt-toolbar")
    })
    const presets = field(field(toolbar, "options"), "presets")
    if (!Array.isArray(presets)) return
    const preset = presets.find((item) => {
      const id = field(item, "id")
      const label = field(item, "label")
      return typeof id === "string" && id.trim() === profile && typeof label === "string" && label.trim()
    })
    return parseTarget(field(preset, agent))
  }
}

async function resolveTarget(input: SpawnInput, profile: string | null, agent: string, profiles: unknown): Promise<TargetSpec> {
  if (input.model !== undefined) {
    const target = parseTarget(input.model)
    if (!target) throw new Error("spawn_session: model must be providerID/modelID or providerID/modelID#variant")
    return target
  }
  if (profile) {
    const configured = field(field(profiles, profile), agent)
    if (configured !== undefined) {
      const target = parseTarget(configured)
      if (!target) throw new Error(`spawn_session: invalid options.profiles entry for ${profile}/${agent}`)
      return target
    }
    const target = await readToolbarTarget(profile, agent)
    if (target) return target
  }
  throw new Error(`spawn_session: no model for profile ${JSON.stringify(profile)} and agent ${agent}; configure session-comm options.profiles in opencode.json, configure prompt-toolbar options.presets in cli.json, or pass model explicitly`)
}

const sourceUpdates = new Map<string, Promise<void>>()

async function updateSource(sessionID: string, update: () => Promise<void>): Promise<void> {
  const previous = sourceUpdates.get(sessionID) ?? Promise.resolve()
  const pending = previous.catch(() => {}).then(update)
  sourceUpdates.set(sessionID, pending)
  try {
    await pending
  } finally {
    if (sourceUpdates.get(sessionID) === pending) sourceUpdates.delete(sessionID)
  }
}

export function registerSpawn(ctx: Plugin.Context, editor: ToolEditor) {
  editor.add({
    name: "spawn_session",
    description: "Create a top-level OpenCode session, link it to this session, and queue its first prompt. Defaults to plan; pass a model or a configured profile.",
    options: { codemode: false },
    input: {
      type: "object",
      properties: {
        title: { type: "string", description: "New session title." },
        prompt: { type: "string", description: "First prompt for the new session." },
        agent: { type: "string", description: "Target agent ID; defaults to 'plan'. Keep 'plan' (or omit) unless the user explicitly asks to start directly in 'build'." },
        profile: { type: "string", description: "Configured model preset ID, e.g. exec." },
        model: { type: "string", description: "Explicit providerID/modelID[#variant]; overrides profile." },
        directory: { type: "string", description: "Working directory; defaults to the source session directory." },
      },
      required: ["title", "prompt"],
      additionalProperties: false,
    },
    execute: async (raw, context) => {
      const input = raw as SpawnInput
      const title = input.title.trim()
      if (!title || !input.prompt.trim()) throw new Error("spawn_session: title and prompt must be non-empty")
      const agent = input.agent?.trim() || "plan"
      const profile = input.model === undefined ? input.profile?.trim() || null : null
      const source = await ctx.session.get({ sessionID: context.sessionID })
      const requested = input.directory?.trim()
      const expanded = requested === "~" || requested?.startsWith("~/")
        ? path.join(os.homedir(), requested.slice(1))
        : requested
      const location = { directory: path.resolve(source.location.directory, expanded ?? "") }
      const crossDirectory = location.directory !== source.location.directory
      const agents = await queryRegistry(
        () => ctx.agent.list({ location }),
        ({ data }) => data.find((candidate) => candidate.id === agent && isTopLevelAgent(candidate)),
        crossDirectory,
      )
      if (!agents.match) {
        const diagnostic = crossDirectory
          ? `; available: ${JSON.stringify(agents.result.data.filter(isTopLevelAgent).map(({ id }) => id))}`
          : ""
        throw new Error(`spawn_session: agent ${JSON.stringify(agent)} is not available for top-level sessions in ${location.directory}${diagnostic}`)
      }
      const target = await resolveTarget(input, profile, agent, ctx.options?.profiles)
      const { match } = await queryRegistry(
        () => ctx.model.list({ location, types: ["chat"] }),
        ({ data }) => data.find((candidate) => candidate.providerID === target.providerID && candidate.id === target.modelID && candidate.enabled),
        crossDirectory,
      )
      if (!match) throw new Error(`spawn_session: model ${target.providerID}/${target.modelID} is not available in ${location.directory}`)
      if (target.variant && !match.variants.some((variant) => variant.id === target.variant)) {
        throw new Error(`spawn_session: model ${target.providerID}/${target.modelID} has no variant ${target.variant}`)
      }
      const model = { providerID: target.providerID, id: target.modelID, ...(target.variant ? { variant: target.variant } : {}) }
      const created = await ctx.session.create({
        title,
        agent,
        model,
        location,
        metadata: { "session-comm": { from: source.id, profile } },
      })
      const entry: SpawnRecord = { session_id: created.id, title: created.title ?? title, profile, agent }
      let stage = "instructions.upstream"
      try {
        const instructions = ctx.session.instructions.entry
        await instructions.put({ sessionID: created.id, key: "upstream-session", value: { session_id: source.id, title: source.title ?? null } })
        stage = "instructions.spawned"
        await updateSource(source.id, async () => {
          const entries = await instructions.list({ sessionID: source.id })
          const previous = entries.find(({ key }) => key === "spawned-sessions")?.value
          const recent = Array.isArray(previous) ? previous.slice(-19) : []
          await instructions.put({ sessionID: source.id, key: "spawned-sessions", value: [...recent, entry] })
        })
        stage = "prompt"
        await ctx.session.prompt({ sessionID: created.id, text: `[spawn from=${source.id}]\n${input.prompt}`, delivery: "queue", resume: true })
      } catch (error) {
        throw new Error(`spawn_session: ${stage} failed for created session_id ${created.id}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
      return { content: JSON.stringify({ ...entry, model, directory: created.location.directory }) }
    },
  })
}
