// Run after daily-flow-browser.js. All requests remain inside the isolated fixture.
async (page) => {
  const fixture = page.dailyFlowFixture
  if (!fixture) throw new Error('Load daily-flow-browser.js first')
  const check = (condition, message) => { if (!condition) throw new Error(message) }
  let signedIn = true
  let username = '交互验证'
  let logoutFails = true
  let bootstrapMode = 'failure'
  let logoutCount = 0
  let releaseOld
  let oldStarted
  const oldRequestStarted = new Promise(resolve => { oldStarted = resolve })
  const oldRequestReleased = new Promise(resolve => { releaseOld = resolve })
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  await page.context().route('**/api/auth/**', async route => {
    const path = route.request().url().split('?')[0]
    if (path.endsWith('/logout')) {
      logoutCount++
      if (logoutFails) return json(route, { code: 'INTERNAL_ERROR', message: 'SQL internal diagnostic must stay hidden' }, 500)
      signedIn = false
      return route.fulfill({ status: 204 })
    }
    if (path.endsWith('/login')) {
      username = route.request().postDataJSON().username
      signedIn = true
    }
    return signedIn
      ? json(route, { user: { id: username, username }, workspaces: [{ id: 'fixture' }] })
      : json(route, { code: 'UNAUTHENTICATED', message: 'expired' }, 401)
  })
  await page.context().route('**/api/workspaces/fixture/bootstrap', async route => {
    const mode = bootstrapMode
    if (mode === 'failure') return json(route, { code: 'INTERNAL_ERROR', message: 'SQL internal diagnostic must stay hidden' }, 500)
    if (mode === 'expired') { signedIn = false; return json(route, { code: 'UNAUTHENTICATED', message: 'expired' }, 401) }
    if (mode === 'delayed') {
      bootstrapMode = 'success'
      oldStarted()
      await oldRequestReleased
      return json(route, { code: 'UNAUTHENTICATED', message: 'old session expired' }, 401).catch(() => {})
    }
    return json(route, fixture.bootstrap)
  })
  await page.goto('http://127.0.0.1:5179/settings')
  const account = page.getByRole('region', { name: '账号与工作区' })
  await account.getByText('交互验证', { exact: true }).waitFor()
  await account.getByRole('combobox', { name: '当前工作区' }).click()
  await page.getByRole('option', { name: '个人工作区', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  check(!(await account.innerText()).includes('fixture'), 'Internal workspace ID leaked')
  await account.getByRole('button', { name: '退出登录', exact: true }).click()
  await account.getByRole('alert').waitFor()
  check(!(await page.locator('body').innerText()).includes('SQL'), 'Raw diagnostic leaked')
  check(await account.isVisible(), 'Failed logout removed the current session')
  logoutFails = false
  await account.getByRole('button', { name: '退出登录', exact: true }).click()
  await page.getByRole('heading', { name: '今天的课，清楚记下。' }).waitFor()
  check(logoutCount === 2, 'Unexpected logout requests')
  async function login(name) {
    await page.getByRole('textbox', { name: '账号名称' }).fill(name)
    await page.getByLabel('登录密码', { exact: false }).first().fill('fixture-password')
    await page.getByRole('button', { name: '进入工作台', exact: true }).click()
    await account.getByText(name, { exact: true }).waitFor()
  }
  bootstrapMode = 'success'
  await login('另一位教师')
  check(!(await account.innerText()).includes('交互验证'), 'Previous identity survived login')
  await page.screenshot({ path: 'output/playwright/auth-settings-390.png', fullPage: true })
  await page.setViewportSize({ width: 320, height: 740 })
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Settings overflow at 320px')
  await page.screenshot({ path: 'output/playwright/auth-settings-320.png', fullPage: true })
  bootstrapMode = 'expired'
  await page.reload()
  await page.getByRole('heading', { name: '今天的课，清楚记下。' }).waitFor()
  check(await account.count() === 0, 'Expired account is still mounted')
  bootstrapMode = 'delayed'
  await login('请求延迟教师')
  await oldRequestStarted
  await account.getByRole('button', { name: '退出登录', exact: true }).click()
  await page.getByRole('heading', { name: '今天的课，清楚记下。' }).waitFor()
  await login('新会话教师')
  const oldResponse = page.waitForResponse(response => response.url().endsWith('/bootstrap') && response.status() === 401)
  releaseOld()
  await oldResponse
  await account.getByText('新会话教师', { exact: true }).waitFor()
  // A newly logged-in user with no workspaces can also sign out.
  await page.context().route('**/api/auth/me', route => json(route, { user: { id: 'empty', username: '新教师' }, workspaces: [] }))
  await page.reload()
  await account.getByText('新教师', { exact: true }).waitFor()
  await account.getByRole('button', { name: '退出登录', exact: true }).click()
  await page.getByRole('heading', { name: '今天的课，清楚记下。' }).waitFor()
  check(fixture.errors.length === 0, JSON.stringify(fixture.errors))
  check(fixture.unknownRequests.length === 0, JSON.stringify(fixture.unknownRequests))
  return { passed: ['workspace labels', 'logout after workspace failure', 'friendly logout failure', 'logout and second login', 'expired session', 'late old-session 401', 'no-workspace logout', '320px layout'], runtimeErrors: fixture.errors }
}
