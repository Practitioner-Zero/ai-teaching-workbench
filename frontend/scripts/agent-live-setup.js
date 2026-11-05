// Authorized live check: creates only a new isolated account and workspace.
async (page) => {
  const origin = await page.evaluate(() => location.origin)
  const checks = []
  const assert = (ok, label) => { if (!ok) throw new Error(label); checks.push(label) }
  const uuid = () => page.evaluate(() => crypto.randomUUID())
  const username = 'harness_' + Date.now()
  const password = await uuid()
  const headers = { 'X-Requested-With': 'XMLHttpRequest' }
  const registered = await page.request.post(origin + '/api/auth/register', { headers, data: { username, password } })
  assert(registered.ok(), 'Isolated live account registered')
  const seed = {
    teacherExternalId: username, timezone: 'Asia/Shanghai', weekStartsOn: 1,
    students: [{ displayName: '联调学生甲' }, { displayName: '联调学生乙' }],
    subjects: [{ name: '联调数学' }, { name: '联调英语' }],
    compensationRule: { effectiveFrom: '2026-10-01', monthlyBaseSalaryFen: 300000, monthlyObligationMinutes: 60,
      bottomSalaryStrategy: 'FULL', shortfallDeductionPerHourFen: 0, durationBasis: 'ACTUAL',
      thresholdStrategy: 'SPLIT_BY_MINUTE', headcountBasis: 'ACTUAL_ATTENDANCE', oneToOneHourlyRateFen: 10000,
      groupRateBands: [{ minHeadcount: 2, maxHeadcount: 10, hourlyRateFen: 15000 }],
      outcomePolicies: ['CANCELLED', 'LEAVE', 'ABSENT', 'TRIAL', 'MAKEUP'].map(outcomeCode => ({ outcomeCode, countsTowardObligation: false, eligibleForPerformance: false })) },
  }
  const response = await page.request.post(origin + '/api/workspaces/bootstrap', { headers: { ...headers, 'Idempotency-Key': await uuid() }, data: seed })
  assert(response.ok(), 'Isolated live workspace created')
  page.liveHarness = { bootstrap: await response.json(), responses: [], errors: [], checks }
  page.on('pageerror', error => page.liveHarness.errors.push(error.message))
  page.on('response', async response => {
    if (!response.url().endsWith('/api/agent/chat/stream')) return
    try {
      const body = await response.text()
      const events = body.split('\n').filter(line => line.startsWith('data: ') && line !== 'data: [DONE]').map(line => JSON.parse(line.slice(6)))
      page.liveHarness.responses.push({ status: response.status(), events, request: response.request().postDataJSON() })
    } catch { page.liveHarness.errors.push('Stream response could not be inspected') }
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.getByRole('link', { name: '助手', exact: true }).click()
  await page.getByRole('textbox', { name: '告诉助手你的需求' }).fill('请处理以下两件事：给联调学生甲安排2026年10月23日09:00的一对一课60分钟，给联调学生乙安排2026年10月23日11:00的一对一课90分钟。两节课都还没有确定科目，请先让我选择，不要自行决定。补充科目后请保留两件事，分别生成待确认排课。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  return { checks, state: 'Real model request sent; waiting for clarification' }
}
