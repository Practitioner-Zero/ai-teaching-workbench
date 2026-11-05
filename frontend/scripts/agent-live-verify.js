// Read-only checks for the explicitly authorized, isolated live workspace.
async (page) => {
  const h = page.liveHarness
  const origin = await page.evaluate(() => location.origin)
  if (!h?.bootstrap?.workspace?.id) throw new Error('Live test workspace is missing')
  const range = 'from=' + encodeURIComponent('2026-10-23T00:00:00+08:00') + '&to=' + encodeURIComponent('2026-10-24T00:00:00+08:00')
  const response = await page.request.get(origin + '/api/workspaces/' + h.bootstrap.workspace.id + '/lessons?' + range)
  if (!response.ok()) throw new Error('Lesson verification failed: ' + response.status())
  const lessons = await response.json()
  h.verifiedLessons = lessons
  const snapshot = await page.evaluate(workspaceId => {
    const conversationId = sessionStorage.getItem('teaching-workbench-agent-conversation:' + workspaceId)
    const key = conversationId ? 'teaching-workbench-agent-run:' + workspaceId + ':' + conversationId : null
    return key ? JSON.parse(sessionStorage.getItem(key)) : null
  }, h.bootstrap.workspace.id)
  let run
  if (snapshot) {
    const result = await page.request.post(origin + '/api/agent/runs/status', { headers: { 'X-Requested-With': 'XMLHttpRequest' }, data: snapshot })
    run = { status: result.status(), body: await result.json() }
    h.verifiedRun = run
  }
  return { lessons, run: run ? { status: run.status, state: run.body.state, candidates: run.body.response?.candidates } : null, streams: h.responses.map(response => ({ status: response.status, deltaCount: response.events.filter(event => event.type === 'text-delta').length, types: [...new Set(response.events.map(event => event.type))] })), errors: h.errors }
}
