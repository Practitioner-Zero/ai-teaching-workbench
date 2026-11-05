// Authorized verification: replay only candidates already confirmed in this live test.
async (page) => {
  const h = page.liveHarness
  const candidates = h?.verifiedRun?.body?.response?.candidates
  if (!candidates || candidates.length !== 2 || h.verifiedLessons?.length !== 2) throw new Error('Confirm and inspect both isolated lessons before replay')
  const headers = { 'X-Requested-With': 'XMLHttpRequest' }
  const origin = await page.evaluate(() => location.origin)
  const workspace = '/api/workspaces/' + h.bootstrap.workspace.id
  const checks = []
  for (const candidate of candidates) {
    const preview = candidate.preview
    const matching = h.verifiedLessons.filter(lesson => lesson.subject.id === preview.subject.id
      && lesson.plannedStartAt === preview.plannedStartAt
      && lesson.plannedDurationMinutes === preview.plannedDurationMinutes
      && lesson.lessonType === preview.lessonType
      && lesson.participants.length === preview.participants.length
      && lesson.participants.every(student => preview.participants.some(item => item.id === student.id)))
    if (matching.length !== 1) throw new Error('Saved lesson does not match its approved candidate')
    const responses = await Promise.all([0, 1].map(() => page.request.post(origin + workspace + '/agent/lesson-candidates/' + candidate.id + '/execute', { headers })))
    for (const response of responses) {
      if (!response.ok()) throw new Error('Approved replay failed: ' + response.status())
      const result = await response.json()
      if (result.status !== 'EXECUTED' || result.executedLesson?.id !== matching[0].id) throw new Error('Replay did not return the existing lesson')
    }
    checks.push('Approved candidate matches saved lesson; two concurrent replays return the same lesson')
  }
  const range = 'from=' + encodeURIComponent('2026-10-23T00:00:00+08:00') + '&to=' + encodeURIComponent('2026-10-24T00:00:00+08:00')
  const response = await page.request.get(origin + workspace + '/lessons?' + range)
  if (!response.ok()) throw new Error('Could not verify final lessons')
  const lessons = await response.json()
  if (lessons.length !== 2) throw new Error('Duplicate lesson detected')
  checks.push('Exactly two lessons after all replays')
  const executed = await page.getByRole('heading', { name: '排课已创建', exact: true }).count()
  if (executed !== 2) throw new Error('Both successful confirmations are not visible')
  checks.push('Both confirmations visibly completed')
  h.idempotencyChecks = checks
  return { checks, lessonCount: lessons.length }
}
