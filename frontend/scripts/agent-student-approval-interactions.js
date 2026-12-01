async (page) => {
  const studentCandidateId = '11111111-1111-4111-8111-111111111111'
  const questionId = '22222222-2222-4222-8222-222222222222'
  const expiry = '2099-01-01T00:00:00Z'
  const candidate = { id: studentCandidateId, kind: 'CATALOG', status: 'READY_FOR_CONFIRMATION', expiresAt: expiry,
    preview: { type: 'CREATE_STUDENT', entityLabel: '学生', afterDisplay: '测试新同学', afterStatus: 'ACTIVE' } }
  const question = { questionId, title: '确认新增学生后，继续原来的排课', fields: [
    { id: 'student_approval', label: '学生新增后继续排课', required: true, type: 'select', source: 'suggestions',
      options: [{ value: 'CONTINUE', label: '继续排课' }, { value: 'CANCEL', label: '取消这项排课' }],
      studentResolution: { type: 'WAIT_FOR_STUDENT', candidateId: studentCandidateId, name: '测试新同学' } },
  ] }
  const lessonCandidate = { id: '33333333-3333-4333-8333-333333333333', kind: 'LESSON', status: 'READY_FOR_CONFIRMATION', expiresAt: expiry,
    preview: { subject: { id: 'subject1', name: '数学' }, participants: [{ id: 'new-student', displayName: '测试新同学' }],
      lessonType: 'ONE_TO_ONE', plannedStartAt: '2098-01-01T06:00:00Z', plannedDurationMinutes: 60 } }
  let approvals = 0
  const requests = []
  await page.route('**/api/workspaces/fixture/agent/candidates/*/status', route => {
    const id = route.request().url().split('/').at(-2)
    const catalog = id === studentCandidateId
    return route.fulfill({ json: { id, kind: catalog ? 'CATALOG' : 'LESSON',
      status: catalog && approvals > 0 ? 'EXECUTED' : 'READY_FOR_CONFIRMATION', expiresAt: expiry } })
  })
  await page.route(`**/api/workspaces/fixture/agent/catalog-mutation-candidates/${studentCandidateId}/execute`, route => {
    approvals++
    return route.fulfill({ json: { ...candidate, status: 'EXECUTED' } })
  })
  await page.route('**/api/agent/chat/stream', route => {
    const request = route.request().postDataJSON()
    requests.push(request)
    const base = { mode: 'QUERY_OR_CANDIDATE', traceId: 'fixture' }
    const events = [{ type: 'start', messageId: `fixture-${requests.length}` }]
    if (requests.length === 1) {
      events.push({ type: 'data-result', data: { ...base, answer: '请先确认新增学生。', clarification: question, candidates: [candidate] } })
      events.push({ type: 'finish', finishReason: 'stop' })
    } else {
      if (request.clarification?.questionId !== questionId || request.clarification?.values.student_approval !== 'CONTINUE')
        throw new Error('The reply must continue the original pending question')
      if (!approvals) {
        events.push({ type: 'data-failure', data: { code: 'AGENT_STUDENT_APPROVAL_REQUIRED', status: 409, traceId: 'fixture' } })
        events.push({ type: 'error', errorText: '请先确认新增学生' })
      } else {
        events.push({ type: 'data-result', data: { ...base, answer: '已准备好原来的排课。', candidates: [lessonCandidate] } })
        events.push({ type: 'finish', finishReason: 'stop' })
      }
    }
    return route.fulfill({ headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
      body: events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n' })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('link', { name: '助手', exact: true }).click()
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).fill('给测试新同学安排数学课')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('button', { name: '继续排课', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '学生可用后就能继续排课' }).waitFor()
  await page.locator('button:enabled').filter({ hasText: /^继续排课$/ }).waitFor()
  if (await page.getByRole('button', { name: '核对并找回结果', exact: true }).count()) throw new Error('Known rejection entered uncertain recovery')
  await page.getByRole('button', { name: '确认新增', exact: true }).click()
  await page.getByRole('button', { name: '确认创建排课', exact: true }).waitFor()
  if (requests.length !== 3 || approvals !== 1 || requests.some(request => request.conversationId !== requests[0].conversationId))
    throw new Error('Approval must resume exactly once in the same conversation')
  if (page.dailyFlowFixture.errors.length || page.dailyFlowFixture.unknownRequests.length)
    throw new Error(JSON.stringify({ errors: page.dailyFlowFixture.errors, unexpected: page.dailyFlowFixture.unknownRequests }))
  return { requests: requests.length, approvals, final: '排课仍待确认' }
}
