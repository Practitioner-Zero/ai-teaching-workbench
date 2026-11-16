// Isolated transport fixture: staged ReadableStream chunks, never a real model call.
async (page) => {
  const checks = []
  const assert = (condition, message) => { if (!condition) throw new Error(message); checks.push(message) }
  await page.route("**/api/workspaces/fixture/agent/candidates/*/status", (route) => {
    const id = route.request().url().split("/").at(-2)
    return route.fulfill({ json: { id, kind: "KNOWLEDGE_RULE", status: "READY_FOR_CONFIRMATION", expiresAt: "2099-10-14T06:00:00Z" } })
  })
  await page.unroute('**/api/agent/runs/status')
  await page.unroute('**/api/agent/chat/stream')
  await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage)) {
      if (key === 'teaching-workbench-agent-run:fixture' || key.startsWith('teaching-workbench-agent-run:fixture:') ||
        key.startsWith('teaching-workbench-agent-question:fixture:') || key.startsWith('teaching-workbench-agent-clarification:fixture:'))
        sessionStorage.removeItem(key)
    }
  })
  await page.getByRole('link', { name: '助手', exact: true }).click()
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).waitFor()
  await page.evaluate(() => {
    const originalFetch = window.fetch
    window.agentHarness = { calls: [], controllers: [], snapshots: {}, queries: [], cancellations: [], failCancel: false }
    window.fetch = async (input, init) => {
      if (/\/api\/agent\/runs\/(status|cancel)$/.test(String(input))) {
        const state = window.agentHarness
        const body = JSON.parse(init.body)
        const cancel = String(input).endsWith('/cancel')
        ;(cancel ? state.cancellations : state.queries).push(body)
        if (cancel && state.failCancel) return new Response(JSON.stringify({ code: 'AGENT_UNAVAILABLE', message: 'internal fixture detail' }), { status: 503, headers: { 'Content-Type': 'application/json' } })
        return Response.json({ ...body, state: 'UNKNOWN', ...state.snapshots[body.requestId] })
      }
      if (!String(input).endsWith('/api/agent/chat/stream')) return originalFetch(input, init)
      const state = window.agentHarness
      const call = { body: JSON.parse(init.body), aborted: false }
      state.calls.push(call)
      return new Response(new ReadableStream({ start(controller) {
        state.controllers.push(controller)
        init.signal.addEventListener('abort', () => { call.aborted = true; try { controller.error(new DOMException('Aborted', 'AbortError')) } catch {} }, { once: true })
      } }), { headers: { 'Content-Type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } })
    }
  })
  const emit = async (index, events, close = false) => page.evaluate(({ index, events, close }) => {
    const controller = window.agentHarness.controllers[index]
    for (const event of events) controller.enqueue(new TextEncoder().encode('data: ' + (event === '[DONE]' ? event : JSON.stringify(event)) + '\n\n'))
    if (close) controller.close()
  }, { index, events, close })
  const start = (id) => [{ type: 'start', messageId: id }, { type: 'text-start', id: id + '-text' }]
  const send = async (text, count) => {
    await page.getByRole('textbox', { name: '告诉助手你的需求' }).fill(text)
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await page.waitForFunction((count) => window.agentHarness.calls.length === count, count)
  }
  await send('帮我排课，并记住周三不排课和周五下午不排课。', 1)
  await emit(0, [...start('reply-1'), { type: 'text-delta', id: 'reply-1-text', delta: '两条规则已准备，排课还需要选择学生。' }])
  await page.getByText('两条规则已准备，排课还需要选择学生。', { exact: true }).waitFor()
  assert(await page.getByRole('button', { name: '停止回复', exact: true }).isVisible(), 'text is visible before terminal event')
  const candidate = (id, title) => ({ kind: 'KNOWLEDGE_RULE', id, status: 'READY_FOR_CONFIRMATION', expiresAt: '2099-10-14T06:00:00Z', preview: { title, content: title } })
  const question = { questionId: '11111111-1111-4111-8111-111111111111', title: '这节课安排给哪位学生？', fields: [{ id: 'studentId', label: '选择学生', type: 'select', required: true, options: [{ value: 's1', label: '测试学生甲' }, { value: 's2', label: '测试学生乙' }] }] }
  await emit(0, [{ type: 'text-end', id: 'reply-1-text' }, { type: 'data-result', data: { answer: '两条规则已准备，排课还需要选择学生。', mode: 'QUERY_OR_CANDIDATE', traceId: 'fixture', candidates: [candidate('c1', '周三不排课'), candidate('c2', '周五下午不排课')], clarification: question } }, { type: 'finish', finishReason: 'stop' }, '[DONE]'], true)
  const form = page.locator('.agent-clarification')
  await form.getByRole('button', { name: '补充并继续' }).waitFor()
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const theme of ['A', 'B', 'C']) {
      await page.getByRole('button', { name: '主题' + theme, exact: true }).click()
      await form.getByRole('combobox', { name: '选择学生' }).click()
      const layout = await page.locator('.themed-select-content').evaluate((panel) => {
        const rect = panel.getBoundingClientRect()
        return { fits: rect.left >= 0 && rect.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth }
      })
      assert(layout.fits, width + ' theme ' + theme + ' clarification and expanded select fit the viewport')
      // Compare computed colors, allowing the browser to normalize CSS color notation.
      assert(await page.locator('.themed-select-content').evaluate((panel) => {
        const sample = document.createElement('span'); sample.style.backgroundColor = 'var(--surface)'; panel.append(sample)
        const matches = getComputedStyle(panel).backgroundColor === getComputedStyle(sample).backgroundColor
        sample.remove(); return matches
      }), width + ' theme ' + theme + ' expanded select inherits its theme')
      await page.screenshot({ path: 'output/playwright/agent-clarification-' + theme + '-' + width + '.png' })
      await page.keyboard.press('Escape')
      assert(await form.getByRole('combobox', { name: '选择学生' }).evaluate((node) => document.activeElement === node), 'closing clarification select returns keyboard focus ' + theme + ' ' + width)
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert(await page.locator('.agent-turn').first().evaluate((node) => {
    const style = getComputedStyle(node.querySelector('.agent-markdown')); return matchMedia('(prefers-reduced-motion: reduce)').matches && style.animationName === 'none' && style.transitionDuration === '0s'
  }), 'reduced motion disables reply animation and transitions')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await form.getByRole('button', { name: '补充并继续' }).click()
  assert(await page.evaluate(() => window.agentHarness.calls.length) === 1, 'required empty select does not submit clarification')
  await form.getByRole('combobox', { name: '选择学生' }).click()
  await page.getByRole('option', { name: '测试学生乙', exact: true }).click()
  await form.getByRole('button', { name: '补充并继续' }).click()
  await page.waitForFunction(() => window.agentHarness.calls.length === 2)
  const second = await page.evaluate(() => window.agentHarness.calls[1].body)
  assert(second.clarification.questionId === question.questionId && second.clarification.values.studentId === 's2', 'clarification submits stable question and resource identities')
  assert(await form.getByRole('button', { name: '补充并继续' }).isDisabled(), 'answered clarification cannot submit twice')
  assert(!(await page.locator('.agent-action').allTextContents()).some((text) => text.includes('正在保存')), 'unrelated running chat does not claim candidates are saving')
  await page.getByRole('button', { name: '暂不执行这项', exact: true }).first().click()
  assert(await page.locator('.agent-action').count() === 1 && (await page.locator('.agent-action').innerText()).includes('周五下午不排课'), 'skipping one candidate preserves the other candidate')
  await emit(1, [...start('reply-2'), { type: 'text-delta', id: 'reply-2-text', delta: '已保留两项规则和你选择的学生。' }, { type: 'text-end', id: 'reply-2-text' }, { type: 'data-result', data: { answer: '已保留两项规则和你选择的学生。', mode: 'QUERY_OR_CANDIDATE', traceId: 'fixture' } }, { type: 'finish', finishReason: 'stop' }, '[DONE]'], true)
  await page.getByRole('button', { name: '发送', exact: true }).waitFor()
  await send('再查一下本周课时。', 3)
  await emit(2, [...start('reply-3'), { type: 'text-delta', id: 'reply-3-text', delta: '已收到课时查询，正在核对。' }])
  await page.getByText('已收到课时查询，正在核对。', { exact: true }).waitFor()
  await emit(2, [{ type: 'data-failure', data: { code: 'AGENT_REQUEST_TIMEOUT', status: 504, traceId: 'fixture-timeout' } }, { type: 'error', errorText: 'Safe fallback' }, '[DONE]'], true)
  await page.getByRole('alert').waitFor()
  assert((await page.getByRole('alert').innerText()).includes('助手回复时间较长'), 'stream failure uses stable safe error mapping')
  assert(await page.getByText('已收到课时查询，正在核对。', { exact: true }).isVisible(), 'partial output survives failure')
  const recover = () => page.getByRole('button', { name: '核对并找回结果', exact: true }).click()
  const snapshot = async (index, value) => page.evaluate(({ index, value }) => {
    window.agentHarness.snapshots[window.agentHarness.calls[index].body.requestId] = value
  }, { index, value })
  await recover()
  await page.getByText('暂时无法确认是否结束。请先核对结果，避免重复安排。', { exact: true }).waitFor()
  assert(await page.getByRole('button', { name: '发送', exact: true }).count() === 0, 'unknown run blocks a new request')
  assert(await page.evaluate(() => window.agentHarness.calls.length) === 3, 'recovery queries status without resubmitting the chat')
  const recovered = { answer: '本周课时已核对完成，请查看课时记录。', mode: 'QUERY_OR_CANDIDATE', traceId: 'fixture-recovered' }
  await snapshot(2, { state: 'COMPLETED', response: recovered })
  await recover()
  await page.getByText(recovered.answer, { exact: true }).waitFor()
  assert(await page.getByText('已收到课时查询，正在核对。', { exact: true }).count() === 0, 'completed snapshot replaces partial output from this run')
  assert(await page.getByText('已保留两项规则和你选择的学生。', { exact: true }).count() === 1, 'recovery retains previous completed turns')
  await recover()
  await page.waitForFunction(() => document.querySelector('.agent-run-status')?.textContent === '回复已完成，请查看各项处理结果。')
  assert(await page.getByText(recovered.answer, { exact: true }).count() === 1, 'repeated recovery does not duplicate the reply')
  await send('再核对一下明天的课。', 4)
  await emit(3, [...start('reply-4'), { type: 'text-delta', id: 'reply-4-text', delta: '这段已收到的回复将保留。' }])
  await page.getByText('这段已收到的回复将保留。', { exact: true }).waitFor()
  await snapshot(3, { state: 'STOPPING' })
  await page.getByRole('button', { name: '停止回复', exact: true }).click()
  await page.waitForFunction(() => window.agentHarness.calls[3].aborted)
  assert(await page.getByText('这段已收到的回复将保留。', { exact: true }).isVisible(), 'stop propagates abort and keeps received text')
  await page.getByText('正在停止，请稍候确认结果…', { exact: true }).waitFor()
  assert(await page.getByRole('button', { name: '停止回复', exact: true }).isDisabled(), 'stopping waits for server confirmation and prevents duplicate cancel')
  assert(await page.getByRole('button', { name: '发送', exact: true }).count() === 0, 'stopping does not prematurely allow a new request')
  await snapshot(3, { state: 'CANCELLED' })
  await recover()
  await page.getByText('本次回复已停止，已收到的内容已保留，待确认操作没有自动执行。', { exact: true }).waitFor()
  assert(await page.getByRole('alert').count() === 0, 'intentional stop is not displayed as failure')
  await send('查询下个月的安排。', 5)
  await page.evaluate(() => { window.agentHarness.failCancel = true })
  await page.getByRole('button', { name: '停止回复', exact: true }).click()
  await page.getByRole('alert').waitFor()
  assert(await page.getByRole('button', { name: '发送', exact: true }).count() === 0, 'failed cancellation leaves the run unresolved')
  assert(!(await page.getByRole('alert').innerText()).includes('internal fixture detail'), 'internal cancellation errors are not shown to the user')
  const identity = await page.evaluate(() => {
    const conversationId = sessionStorage.getItem('teaching-workbench-agent-conversation:fixture')
    return JSON.parse(sessionStorage.getItem('teaching-workbench-agent-run:fixture:' + conversationId))
  })
  assert(Object.keys(identity).sort().join(',') === 'conversationId,requestId,workspaceId', 'recovery storage contains identity only')
  const streamCount = await page.evaluate(() => window.agentHarness.calls.length)
  const restoredQueries = []
  let restoredStreams = 0
  await page.route('**/api/agent/runs/status', async (route) => {
    const body = route.request().postDataJSON()
    restoredQueries.push(body)
    await route.fulfill({ json: { ...body, state: 'COMPLETED', response: { ...recovered, answer: '刷新后找回的处理结果。' } } })
  })
  await page.route('**/api/agent/chat/stream', async (route) => { restoredStreams++; await route.fulfill({ status: 501, body: 'Unexpected replay' }) })
  await page.reload()
  await page.getByText('刷新后找回的处理结果。', { exact: true }).waitFor()
  assert(restoredQueries.length > 0 && restoredQueries.every((query) => JSON.stringify(query) === JSON.stringify(identity)), 'refresh checks the original run identity')
  assert(restoredStreams === 0 && streamCount === 5, 'refresh never replays the original chat request')
  assert(page.dailyFlowFixture.errors.length === 0, 'no browser runtime errors across stream, clarification, failure, stop and refresh')
  assert(page.dailyFlowFixture.unknownRequests.length === 0, 'no unexpected business API calls')
  await page.unroute('**/api/agent/runs/status')
  await page.unroute('**/api/agent/chat/stream')
  return { checks, calls: streamCount, restoredQueries: restoredQueries.length, errors: page.dailyFlowFixture.errors }
}
