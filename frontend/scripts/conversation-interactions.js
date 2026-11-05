// Isolated history and streaming fixture. No real model, account or database.
async (page) => {
  const checks = []
  const assert = (value, label) => { if (!value) throw new Error(label); checks.push(label) }
  const first = '11111111-1111-4111-8111-111111111111'
  const second = '22222222-2222-4222-8222-222222222222'
  const third = '55555555-5555-4555-8555-555555555555'
  const turn = (id, text, conversationId = first) => ({ requestId: id, conversationId, message: text, state: 'COMPLETED', createdAt: '2026-10-13T06:00:00Z', response: { answer: '已找回：' + text, mode: 'QUERY_OR_CANDIDATE', traceId: 'fixture' } })
  const rows = {
    [first]: [turn('33333333-3333-4333-8333-333333333333', '查询周课时')],
    [second]: [turn('44444444-4444-4444-8444-444444444444', '安排周五的课', second)],
  }
  const ruleSource = { ruleId: '99999999-9999-4999-8999-999999999999', title: '请假课时规则', content: '已批准的请假需要核对后再确认课时。', updatedAt: '2026-10-12T06:00:00Z', retrievedAt: '2026-10-13T06:00:00Z' }
  rows[first][0].response.knowledgeSources = [ruleSource]
  const question = (questionId, title) => ({ questionId, title, fields: [{ id: 'kind', label: '授课形式', type: 'select', required: true, options: [{ value: 'GROUP', label: '班课' }] }] })
  rows[first][0].response.clarification = question('66666666-6666-4666-8666-666666666666', '补充这次安排')
  const older = turn('77777777-7777-4777-8777-777777777777', '更早的课时查询')
  older.response.clarification = question('88888888-8888-4888-8888-888888888888', '上次的补充问题')
  older.response.candidates = [{ kind: 'KNOWLEDGE_RULE', id: 'saved-rule', status: 'READY_FOR_CONFIRMATION', expiresAt: '2099-10-14T06:00:00Z', preview: { title: '周三不排课', content: '周三不排课' } }]
  let failOlder = true
  const historyRequests = []
  const candidateRequests = []
  let failHistory = false
  await page.unroute('**/api/workspaces/fixture/agent/conversations**')
  await page.route('**/api/workspaces/fixture/agent/candidates/*/status', route => {
    candidateRequests.push(route.request().method())
    return route.fulfill({ json: { id: 'saved-rule', kind: 'KNOWLEDGE_RULE', status: 'EXECUTED', expiresAt: '2099-10-14T06:00:00Z' } })
  })
  await page.route('**/api/workspaces/fixture/agent/conversations**', async route => {
    const [path, query = ''] = route.request().url().split('?')
    const offset = Number(query.split('&').find(item => item.startsWith('offset='))?.slice(7) ?? 0)
    historyRequests.push({ path, offset, method: route.request().method() })
    if (failHistory && path.endsWith(second)) { failHistory = false; return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'SQL internal fixture failure' } }) }
    if (path.endsWith('/conversations')) return route.fulfill({ json: { items: offset ? [
      { conversationId: third, title: '上个月的安排', updatedAt: '2026-10-11T06:00:00Z' },
    ] : [
      { conversationId: first, title: '查询周课时', updatedAt: '2026-10-13T06:00:00Z' },
      { conversationId: second, title: '安排周五的课', updatedAt: '2026-10-12T06:00:00Z' },
    ], nextOffset: offset ? null : 2 } })
    const id = path.split('/').at(-1)
    if (id === first && offset && failOlder) { failOlder = false; return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'SQL pagination fixture failure' } }) }
    return route.fulfill({ json: { items: id === first && offset ? [rows[first][0], older] : rows[id] ?? [], nextOffset: id === first && !offset ? 1 : null } })
  })
  await page.evaluate(first => {
    sessionStorage.clear()
    sessionStorage.setItem('teaching-workbench-agent-conversation:fixture', first)
  }, first)
  await page.getByRole('link', { name: '助手', exact: true }).click()
  await page.getByText('已找回：查询周课时', { exact: true }).waitFor()
  const sources = page.locator('.agent-knowledge-sources')
  assert(await sources.count() === 1, 'historical reply retains its rule sources')
  await sources.locator('summary').click()
  await sources.getByText(ruleSource.title, { exact: true }).waitFor()
  assert(await sources.getByText(ruleSource.content, { exact: true }).isVisible(), 'historical source content is readable')
  assert((await sources.innerText()).includes('规则更新时间：') && (await sources.innerText()).includes('检索时间：'), 'historical sources display both freshness timestamps')
  assert((await sources.locator('small').innerText()).includes('2026') && !(await sources.innerText()).includes('Invalid Date'), 'source timestamps are valid')
  assert((await sources.innerText()).includes('规则可能已更新'), 'historical sources explain that rules may have changed')
  await page.screenshot({ path: 'output/playwright/conversation-rule-source-390.png' })
  await page.setViewportSize({ width: 320, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'expanded historical sources fit 320px viewport')
  await page.screenshot({ path: 'output/playwright/conversation-rule-source-320.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.getByRole('button', { name: '发送', exact: true }).isDisabled(), 'history restored without sending a model request')
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).fill('尚未发出的安排')
  const latestForm = page.locator('.agent-clarification').filter({ has: page.getByRole('heading', { name: '补充这次安排', exact: true }) })
  await latestForm.getByRole('combobox', { name: '授课形式' }).click()
  await page.getByRole('option', { name: '班课', exact: true }).click()
  await page.getByRole('button', { name: '查看更早的消息', exact: true }).click()
  await page.getByText('更早的消息暂时没能打开，当前对话和草稿都还在，可以再试一次。', { exact: true }).waitFor()
  assert(await page.getByRole('textbox', { name: '告诉助手你的需求' }).inputValue() === '尚未发出的安排', 'pagination failure keeps the current draft')
  assert((await latestForm.getByRole('combobox', { name: '授课形式' }).innerText()).includes('班课'), 'pagination failure retains clarification input')
  assert(!(await page.locator('body').innerText()).includes('SQL pagination'), 'pagination failure hides internal details')
  await page.getByRole('button', { name: '查看更早的消息', exact: true }).click()
  await page.getByText('已找回：更早的课时查询', { exact: true }).waitFor()
  const text = await page.locator('.agent-transcript').innerText()
  assert(text.indexOf('已找回：更早的课时查询') < text.indexOf('已找回：查询周课时'), 'older messages appear before newer messages')
  assert(await page.getByText('已找回：查询周课时', { exact: true }).count() === 1, 'overlapping history pages do not duplicate messages')
  const oldForm = page.locator('.agent-clarification').filter({ has: page.getByRole('heading', { name: '上次的补充问题', exact: true }) })
  assert(await oldForm.getByRole('button', { name: '补充并继续' }).isDisabled(), 'old clarification cannot be submitted again')
  assert(await latestForm.getByRole('button', { name: '补充并继续' }).isEnabled(), 'latest clarification remains available')
  await page.getByText('规则已保存', { exact: true }).waitFor()
  assert(await page.getByRole('button', { name: '确认保存规则', exact: true }).count() === 0, 'executed historical candidate cannot be executed again')
  assert(candidateRequests.length > 0 && candidateRequests.every(method => method === 'GET'), 'candidate recovery only queries its current status')
  await page.getByRole('button', { name: '历史对话', exact: true }).click()
  await page.getByRole('button', { name: '更早的对话', exact: true }).click()
  await page.getByRole('button', { name: /上个月的安排/ }).waitFor()
  assert(await page.getByRole('button', { name: /查询周课时/ }).count() === 1, 'conversation pagination retains earlier list entries')
  assert(historyRequests.some(item => item.offset === 2 && item.path.endsWith('/conversations')), 'conversation list requests the next page cursor')
  await page.getByRole('button', { name: /安排周五的课/ }).click()
  await page.getByText('已找回：安排周五的课', { exact: true }).waitFor()
  assert(await page.getByRole('textbox', { name: '告诉助手你的需求' }).inputValue() === '', 'draft does not leak to another conversation')
  assert(await page.getByText('已找回：查询周课时', { exact: true }).count() === 0, 'old conversation messages are isolated')
  assert(await sources.count() === 0, 'rule sources do not leak into another conversation')
  await page.getByRole('button', { name: '历史对话', exact: true }).click()
  await page.getByRole('button', { name: /查询周课时/ }).click()
  await page.getByText('已找回：查询周课时', { exact: true }).waitFor()
  assert(await sources.count() === 1 && await sources.getByText(ruleSource.content, { exact: true }).count() === 1, 'returning to a conversation restores its own sources once')
  assert(await page.getByRole('textbox', { name: '告诉助手你的需求' }).inputValue() === '尚未发出的安排', 'draft is restored when returning')
  failHistory = true
  await page.getByRole('button', { name: '历史对话', exact: true }).click()
  await page.getByRole('button', { name: /安排周五的课/ }).click()
  await page.getByRole('button', { name: '重新打开', exact: true }).waitFor()
  assert(!(await page.locator('body').innerText()).includes('SQL internal'), 'history failure does not expose internal error')
  await page.getByRole('button', { name: '重新打开', exact: true }).click()
  await page.getByText('已找回：安排周五的课', { exact: true }).waitFor()
  await page.getByRole('button', { name: '＋ 新对话', exact: true }).click()
  assert(await page.getByText('已找回：安排周五的课', { exact: true }).count() === 0, 'new conversation starts empty')
  assert(await sources.count() === 0, 'new conversation starts without historical sources')
  const selected = await page.evaluate(() => sessionStorage.getItem('teaching-workbench-agent-conversation:fixture'))
  assert(selected !== first && selected !== second, 'new conversation receives a new stable identity')
  await page.evaluate(() => {
    const original = window.fetch
    window.historyCalls = []
    window.fetch = async (input, init) => {
      if (!String(input).endsWith('/api/agent/chat/stream')) return original(input, init)
      window.historyCalls.push(JSON.parse(init.body))
      return new Response(new ReadableStream({ start(controller) { window.historyController = controller } }), { headers: { 'Content-Type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } })
    }
  })
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).fill('查查明天的安排')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.historyCalls.length === 1)
  assert(await page.getByRole('button', { name: '历史对话', exact: true }).isDisabled(), 'switching is blocked while a request is active')
  assert(await page.getByRole('button', { name: '＋ 新对话', exact: true }).isDisabled(), 'new conversation is blocked while a request is active')
  assert(await page.evaluate(id => window.historyCalls[0].conversationId === id, selected), 'request uses selected conversation identity')
  await page.evaluate(() => {
    const events = [{ type: 'start', messageId: 'new-reply' }, { type: 'text-start', id: 'text' }, { type: 'text-delta', id: 'text', delta: '明天的安排已整理好。' }, { type: 'text-end', id: 'text' }, { type: 'data-result', data: { answer: '明天的安排已整理好。', mode: 'QUERY_OR_CANDIDATE', traceId: 'fixture' } }, { type: 'finish', finishReason: 'stop' }]
    for (const event of events) window.historyController.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'))
    window.historyController.enqueue(new TextEncoder().encode('data: [DONE]\n\n')); window.historyController.close()
  })
  await page.getByText('明天的安排已整理好。', { exact: true }).waitFor()
  await page.waitForFunction(() => !document.querySelector('.agent-conversation-toolbar button').disabled)
  assert(true, 'terminal reply unlocks conversation switching')
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByRole('button', { name: '历史对话', exact: true }).click()
    for (const theme of ['A', 'B', 'C']) {
      await page.getByRole('button', { name: '主题' + theme, exact: true }).click()
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + ' theme ' + theme + ' history fits viewport')
      assert(await page.locator('.agent-conversation-toolbar').evaluate(toolbar => {
        const theme = document.querySelector('.theme-switcher').getBoundingClientRect()
        return [...toolbar.querySelectorAll('button')].every(button => {
          const rect = button.getBoundingClientRect()
          return rect.bottom <= theme.top || rect.top >= theme.bottom || rect.right <= theme.left || rect.left >= theme.right
        })
      }), width + ' theme ' + theme + ' toolbar is not covered by theme controls')
      await page.getByRole('button', { name: '历史对话', exact: true }).click()
      await page.getByRole('button', { name: '历史对话', exact: true }).click()
      await page.screenshot({ path: 'output/playwright/conversation-history-' + theme + '-' + width + '.png' })
    }
    await page.screenshot({ path: 'output/playwright/conversation-history-' + width + '.png' })
    await page.getByRole('button', { name: '历史对话', exact: true }).click()
  }
  assert(page.dailyFlowFixture.errors.length === 0, 'no runtime errors')
  assert(page.dailyFlowFixture.unknownRequests.length === 0, 'no unknown API calls')
  assert(historyRequests.every(item => item.method === 'GET'), 'history browsing never resubmits a previous request')
  return { checks }
}
