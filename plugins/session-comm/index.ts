import { Plugin } from "@opencode/plugin"
import { registerQA } from "./qa"
import { registerSpawn } from "./spawn"

export type ToolEditor = Parameters<Parameters<Plugin.Context["tool"]["transform"]>[0]>[0]

export default Plugin.define({
  id: "session-comm",
  async setup(ctx) {
    const registration = await ctx.tool.transform((editor) => {
      registerSpawn(ctx, editor)
      registerQA(ctx, editor)
    })
    return () => registration.dispose()
  },
})
