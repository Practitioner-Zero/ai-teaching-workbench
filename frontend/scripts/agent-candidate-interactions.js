// Isolated candidate receipts, never executes a real business command.
async (page) => {
  const checks = []
  const assert = (ok, label) => { if (!ok) throw new Error(label); checks.push(label) }
  const states = { saved: "EXECUTED", running: "EXECUTING", expired: "EXPIRED", retry: "ERROR" }
  await page.evaluate(() => sessionStorage.removeItem("teaching-workbench-agent-run:fixture"))
  await page.route("**/api/workspaces/fixture/agent/candidates/*/status", (route) => {
    const id = route.request().url().split("/").at(-2)
    return states[id] === "ERROR" ? route.fulfill({ status: 503, json: { code: "SERVICE_UNAVAILABLE", message: "SQL private failure" } })
      : route.fulfill({ json: { id, kind: "KNOWLEDGE_RULE", status: states[id], expiresAt: "2026-10-14T06:00:00Z" } })
  })
  let executions = 0
  await page.route("**/api/workspaces/fixture/agent/knowledge-rule-candidates/*/execute", (route) => { executions++; return route.fulfill({ json: { status: "EXECUTED" } }) })
  const answer = "**本周安排**\n- 一项记录\n\n| 学生 | 说明 |\n| --- | --- |\n| 小明 | 很长的内容很长的内容很长的内容很长的内容 |\n\n<img src=x onerror=alert(1)> [外部](javascript:alert(1))"
  await page.route("**/api/agent/chat/stream", (route) => {
    const result = { answer, mode: "QUERY_OR_CANDIDATE", traceId: "fixture-status", candidates: Object.keys(states).map((id) => ({ id, kind: "KNOWLEDGE_RULE", status: "READY_FOR_CONFIRMATION", expiresAt: "2026-10-14T06:00:00Z", preview: { title: id, content: id } })),
      steps: [
        { id: "task_1", label: "保存周三不排课", status: "AWAITING_CONFIRMATION", candidateIds: ["saved"] },
        { id: "task_2", label: "保存周五下午不排课", status: "AWAITING_CONFIRMATION", candidateIds: ["running"] },
        { id: "task_3", label: "保存另一条规则", status: "AWAITING_CONFIRMATION", candidateIds: ["unknown-id"] },
      ] }
    const events = [{ type: "start", messageId: "status-reply" }, { type: "text-start", id: "text" }, { type: "text-delta", id: "text", delta: answer }, { type: "text-end", id: "text" }, { type: "data-result", data: result }, { type: "finish", finishReason: "stop" }]
    return route.fulfill({ headers: { "Content-Type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" }, body: events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join("") + "data: [DONE]\n\n" })
  })
  await page.reload()
  await page.getByRole("link", { name: "助手", exact: true }).click()
  await page.getByRole("textbox", { name: "告诉助手你的需求" }).fill("核对操作结果")
  await page.getByRole("button", { name: "发送", exact: true }).click()
  await page.locator(".agent-typing").waitFor()
  assert((await page.locator(".agent-markdown").first().innerText()).length < answer.length, "new assistant text is revealed progressively")
  const card = (id) => page.locator(".agent-action").filter({ has: page.getByText(id, { exact: true }).first() })
  await page.getByRole("heading", { name: "规则已保存" }).waitFor()
  assert(await card("saved").getByRole("button", { name: "确认保存规则" }).count() === 0, "executed candidate cannot execute again")
  assert(await card("running").getByRole("button", { name: "确认保存规则" }).isDisabled(), "executing candidate cannot repeat")
  assert(await card("running").getByRole("button", { name: "暂不执行这项" }).count() === 0, "executing candidate cannot be dismissed as untouched")
  await card("expired").getByText("这项操作已过期，请告诉助手重新准备。", { exact: true }).waitFor()
  assert(await card("expired").getByRole("button", { name: "确认保存规则" }).isDisabled(), "expired candidate is disabled")
  await card("retry").getByRole("button", { name: "重新核对" }).waitFor()
  assert(!(await card("retry").innerText()).includes("SQL"), "status failure hides internal details")
  states.retry = "EXECUTED"
  await card("retry").getByRole("button", { name: "重新核对" }).click()
  await card("retry").getByRole("heading", { name: "规则已保存" }).waitFor()
  states.running = "EXECUTED"
  await card("running").getByRole("button", { name: "核对操作结果" }).click()
  await card("running").getByRole("heading", { name: "规则已保存" }).waitFor()
  const steps = page.locator(".agent-step")
  assert(await steps.nth(0).getByText("已执行", { exact: true }).count() === 1, "executed receipt marks its step complete")
  assert(await steps.nth(2).getByText("待你确认", { exact: true }).count() === 1, "unknown candidate id never claims a step succeeded")
  assert(!(await page.locator(".agent-steps").innerText()).includes("unknown-id"), "internal candidate ids stay hidden")
  assert(executions === 0, "status recovery never replays business writes")
  await page.waitForFunction(() => !document.querySelector(".agent-typing"))
  assert(await page.locator(".agent-markdown table").count() === 1 && await page.locator(".agent-markdown strong").count() === 1, "Markdown renders tables and emphasis")
  assert(await page.locator(".agent-markdown img,.agent-markdown script,.agent-markdown a").count() === 0, "unsafe HTML and links remain inert text")
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + " candidate and Markdown page has no horizontal overflow")
    await page.screenshot({ path: "output/playwright/agent-candidate-" + width + ".png", fullPage: true })
  }
  assert(page.dailyFlowFixture.errors.length === 0, "no runtime errors")
  return { checks, executions }
}
