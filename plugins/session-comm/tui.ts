import { Plugin } from "@opencode/plugin/tui"

export default Plugin.define({
  id: "session-comm.tui",
  setup(context) {
    const { router, tabs } = context.ui
    return context.data.on("session.created", ({ data }) => {
      if (data.parentID || !tabs.enabled()) return
      const spawn = data.metadata?.["session-comm"]
      if (!spawn || typeof spawn !== "object" || Array.isArray(spawn)) return
      const from = spawn.from
      if (typeof from !== "string" || !from.trim()) return

      const current = router.current()
      const openTabs = tabs.list()
      const sourceIsHere = (current.type === "session" && current.sessionID === from)
        || openTabs.some((tab) => tab.sessionID === from)
      if (!sourceIsHere || openTabs.some((tab) => tab.sessionID === data.sessionID)) return

      tabs.open(data.sessionID)
    })
  },
})
