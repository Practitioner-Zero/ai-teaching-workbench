// Isolated API fixture: no real model, account or database.
async (page) => {
  const checks = []
  const assert = (value, message) => { if (!value) throw new Error(message); checks.push(message) }
  const question = { questionId: '11111111-1111-4111-8111-111111111111', title: '补充一下这次安排', fields: [
    { id: 'kind', label: '授课形式', type: 'select', source: 'lessonType', required: true, options: [{ value: 'GROUP', label: '班课' }, { value: 'ONE_TO_ONE', label: '一对一' }] },
    { id: 'days', label: '每周上课日', type: 'multiselect', source: 'weekdays', required: true, options: [{ value: '1', label: '周一' }, { value: '3', label: '周三' }] },
    { id: 'hours', label: '每次几小时', type: 'number', required: true },
    { id: 'reason', label: '调整原因', type: 'select', source: 'suggestions', allowOther: true, required: true, options: [{ value: 'leave', label: '学生请假' }] },
  ] }
  const calls = []
  await page.unroute('**/api/agent/chat/stream')
  await page.route('**/api/agent/chat/stream', async (route) => {
    calls.push(route.request().postDataJSON())
    if (calls.length === 2) return route.fulfill({ status: 422, json: { code: 'AGENT_CLARIFICATION_INVALID', message: 'SQL private error', details: { fieldErrors: { hours: 'SQL internal detail' } } } })
    const answer = calls.length === 1 ? '还差一点信息，选好就继续。' : '已保留你的完整安排，等待确认。'
    const data = { answer, mode: 'QUERY_OR_CANDIDATE', traceId: 'fixture', ...(calls.length === 1 ? { clarification: question } : {}) }
    const events = [{ type: 'start', messageId: 'clarify-' + calls.length }, { type: 'text-start', id: 'text' }, { type: 'text-delta', id: 'text', delta: answer }, { type: 'text-end', id: 'text' }, { type: 'data-result', data }, { type: 'finish', finishReason: 'stop' }]
    const separator = String.fromCharCode(10, 10)
    return route.fulfill({ contentType: 'text/event-stream', headers: { 'x-vercel-ai-ui-message-stream': 'v1' }, body: events.map((event) => 'data: ' + JSON.stringify(event) + separator).join('') + 'data: [DONE]' + separator })
  })
  await page.evaluate(() => sessionStorage.removeItem('teaching-workbench-agent-run:fixture'))
  await page.getByRole('link', { name: '助手', exact: true }).click()
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).fill('排班课，并保留全部要求。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const form = page.locator('.agent-clarification')
  await form.getByRole('button', { name: '补充并继续' }).click()
  assert(calls.length === 1, 'empty required fields do not call the model')
  await form.getByRole('combobox', { name: '授课形式' }).click()
  await page.getByRole('option', { name: '班课', exact: true }).click()
  await form.getByRole('checkbox', { name: '周一', exact: true }).check()
  await form.getByRole('checkbox', { name: '周三', exact: true }).check()
  await form.getByRole('spinbutton', { name: '每次几小时' }).fill('1.5')
  await form.getByRole('combobox', { name: '调整原因' }).click()
  await page.getByRole('option', { name: '其他答案', exact: true }).click()
  await form.getByRole('textbox', { name: '调整原因：其他答案' }).fill('机构临时调整')
  const draftKey = await page.evaluate((questionId) => {
    const conversationId = sessionStorage.getItem('teaching-workbench-agent-conversation:fixture')
    return 'teaching-workbench-agent-clarification:fixture:' + conversationId + ':' + questionId
  }, question.questionId)
  const readDraft = () => page.evaluate((key) => sessionStorage.getItem(key), draftKey)
  assert(JSON.parse(await readDraft()).values.hours === '1.5', 'typed answer is stored as a draft before submit')
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const theme of ['A', 'B', 'C']) {
      await page.getByRole('button', { name: '主题' + theme, exact: true }).click()
      await form.scrollIntoViewIfNeeded()
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + ' theme ' + theme + ' has no horizontal overflow')
      await page.screenshot({ path: 'output/playwright/clarification-multiple-' + theme + '-' + width + '.png' })
    }
  }
  await form.getByRole('button', { name: '补充并继续' }).click()
  await page.getByText('还有几处需要补充，已填写的内容都在，改好就能继续。', { exact: true }).waitFor()
  assert(await form.getByRole('button', { name: '补充并继续' }).isEnabled(), '422 releases the form for retry')
  assert(await form.getByRole('spinbutton', { name: '每次几小时' }).inputValue() === '1.5', 'decimal survives rejected submission')
  assert(await form.getByRole('checkbox', { name: '周三', exact: true }).isChecked(), 'multiple choices survive rejected submission')
  assert(await form.getByRole('textbox', { name: '调整原因：其他答案' }).inputValue() === '机构临时调整', 'custom answer survives rejected submission')
  assert(!(await page.locator('body').innerText()).includes('SQL'), 'server technical field errors never reach the user')
  assert(JSON.parse(await readDraft()).values.reason === 'other:机构临时调整', 'rejected draft is kept for editing')
  await form.getByRole('button', { name: '补充并继续' }).click()
  await page.getByText('已保留你的完整安排，等待确认。', { exact: true }).waitFor()
  assert(calls.length === 3, 'retry submits exactly one new request')
  assert(calls[2].clarification.values.hours === '1.5' && calls[2].clarification.values.days === '["1","3"]' && calls[2].clarification.values.reason === 'other:机构临时调整', 'stable typed answer contract is preserved')
  assert(await form.getByRole('button', { name: '补充并继续' }).isDisabled(), 'successful clarification cannot be repeated')
  assert((await readDraft()) === null, 'accepted answer clears its stored draft')
  assert(page.dailyFlowFixture.errors.length === 0, 'no browser runtime errors')
  assert(page.dailyFlowFixture.unknownRequests.length === 0, 'no unexpected business calls')
  return { checks, requests: calls.length }
}
