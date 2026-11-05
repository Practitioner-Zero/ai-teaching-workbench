// Isolated staged-stream fixture; no real model, account or business writes.
async (page) => {
  const checks = []
  const assert = (condition, label) => { if (!condition) throw new Error(label); checks.push(label) }
  await page.evaluate(() => { for (const key of Object.keys(sessionStorage)) if (key.startsWith('teaching-workbench-agent-run:fixture')) sessionStorage.removeItem(key) })
  await page.getByRole('link', { name: '助手', exact: true }).click()
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).waitFor()
  await page.evaluate(() => {
    const originalFetch = window.fetch
    window.fetch = async (input, init) => {
      if (!String(input).endsWith('/api/agent/chat/stream')) return originalFetch(input, init)
      return new Response(new ReadableStream({ start(controller) { window.scrollStream = controller } }), { headers: { 'Content-Type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } })
    }
  })
  const emit = events => page.evaluate(events => {
    for (const event of events) window.scrollStream.enqueue(new TextEncoder().encode('data: ' + (event === '[DONE]' ? event : JSON.stringify(event)) + '\n\n'))
  }, events)
  const bottom = () => page.waitForFunction(() => { const p = document.querySelector('.agent-transcript'); return p.scrollHeight - p.scrollTop - p.clientHeight < 3 })
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).fill('帮我整理本月课程安排。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => !!window.scrollStream)
  await emit([{ type: 'start', messageId: 'scroll-reply' }, { type: 'text-start', id: 'scroll-text' }, { type: 'text-delta', id: 'scroll-text', delta: '课程安排\n\n' + '这是本周需要核对的课程安排，请确认时间和学生。\n\n'.repeat(25) }])
  await bottom()
  assert(await page.getByRole('button', { name: '停止回复', exact: true }).isVisible(), 'long reply follows the bottom before stream completion')
  await page.locator('.agent-transcript').hover()
  await page.mouse.wheel(0, -1000)
  await page.waitForFunction(() => { const p = document.querySelector('.agent-transcript'); return p.scrollHeight - p.scrollTop - p.clientHeight > 500 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const before = await page.locator('.agent-transcript').evaluate(p => p.scrollTop)
  await emit([{ type: 'text-delta', id: 'scroll-text', delta: '又补充了一些安排。\n\n'.repeat(8) }])
  await page.getByRole('button', { name: '查看新回复 ↓', exact: true }).waitFor()
  assert(Math.abs(await page.locator('.agent-transcript').evaluate(p => p.scrollTop) - before) < 2, 'streaming does not pull the reader away from older content')
  await page.getByRole('button', { name: '查看新回复 ↓', exact: true }).click()
  await bottom()
  const clarification = { questionId: '22222222-2222-4222-8222-222222222222', title: '请补充这些课程的安排', fields: Array.from({ length: 5 }, (_, i) => ({ id: 'choice' + i, label: '第' + (i + 1) + '节课的学生', type: 'select', required: true, options: [{ value: 's1', label: '测试学生甲' }, { value: 's2', label: '测试学生乙' }] })) }
  await emit([{ type: 'text-end', id: 'scroll-text' }, { type: 'data-result', data: { answer: '请补充课程安排。', mode: 'QUERY_OR_CANDIDATE', traceId: 'scroll-fixture', clarification } }, { type: 'finish', finishReason: 'stop' }, '[DONE]'])
  await page.evaluate(() => window.scrollStream.close())
  await page.locator('.agent-clarification').waitFor()
  await bottom()
  assert(true, 'dynamic clarification height remains in the followed transcript')
  for (const size of [{ width: 320, height: 844 }, { width: 390, height: 844 }, { width: 390, height: 460 }, { width: 900, height: 700 }]) {
    await page.setViewportSize(size)
    await bottom()
    for (const theme of ['A', 'B', 'C']) {
      await page.getByRole('button', { name: '主题' + theme, exact: true }).click()
      const layout = await page.evaluate(() => {
        const rect = name => document.querySelector(name).getBoundingClientRect()
        const transcript = rect('.agent-transcript'), composer = rect('.agent-composer'), input = rect('.agent-input-bar'), nav = rect('.bottom-nav')
        return { separated: transcript.bottom <= composer.top + 1 && input.bottom <= nav.top + 1 && nav.bottom <= innerHeight + 1, room: transcript.height > 80, fits: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1 }
      })
      assert(layout.separated && layout.room && layout.fits, size.width + 'x' + size.height + ' theme ' + theme + ': transcript, composer and navigation are separated without page overflow')
    }
    await page.screenshot({ path: 'output/playwright/agent-scroll-' + size.width + '-' + size.height + '.png' })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  // ResizeObserver must follow late child growth even without a new chat event.
  await page.locator('.agent-clarification').evaluate(p => { p.style.paddingBottom = '220px' })
  await bottom()
  assert(true, 'late child resize follows the bottom without a new message')
  await page.locator('.agent-transcript').hover()
  await page.mouse.wheel(0, -1000)
  await page.waitForFunction(() => { const p = document.querySelector('.agent-transcript'); return p.scrollHeight - p.scrollTop - p.clientHeight > 500 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const resizePosition = await page.locator('.agent-transcript').evaluate(p => p.scrollTop)
  await page.locator('.agent-clarification').evaluate(p => { p.style.paddingBottom = '400px' })
  await page.getByRole('button', { name: '查看新回复 ↓', exact: true }).waitFor()
  assert(Math.abs(await page.locator('.agent-transcript').evaluate(p => p.scrollTop) - resizePosition) < 2, 'late child resize also respects the reader position')
  await page.getByRole('button', { name: '查看新回复 ↓', exact: true }).click()
  await bottom()
  assert(page.dailyFlowFixture.errors.length === 0 && page.dailyFlowFixture.unknownRequests.length === 0, 'no runtime errors or unexpected business calls')
  return { checks }
}
