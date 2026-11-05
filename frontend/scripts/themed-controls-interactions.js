// Isolated fixture; exercise visible controls and their actual expanded layers.
async (page) => {
  const checks = []
  const assert = (condition, message) => { if (!condition) throw new Error(message); checks.push(message) }
  const fits = async (selector) => page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect()
    return box.left >= 0 && box.right <= window.innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1
  })
  await page.getByRole('link', { name: '今日', exact: true }).click()
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const theme of ['A', 'B', 'C']) {
      await page.getByRole('button', { name: '主题' + theme, exact: true }).click()
      await page.getByRole('button', { name: '＋ 排一节课', exact: true }).click()
      const sheet = page.locator('.bottom-sheet')
      await sheet.evaluate(async (element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))
      const trigger = sheet.getByRole('button', { name: '打开日期选择', exact: true })
      await trigger.click()
      await page.locator('.themed-date-popover').waitFor()
      assert(await fits('.themed-date-popover'), width + ' theme ' + theme + ' expanded calendar fits viewport and contents')
      assert(await page.locator('.themed-date-popover').evaluate((element) => getComputedStyle(element).backgroundColor === getComputedStyle(document.querySelector('.bottom-sheet')).backgroundColor), 'calendar uses theme surface ' + theme)
      assert(await page.locator('.themed-date-popover').evaluate((element) => {
        const focused = element.querySelector('.rdp-day_button:focus')
        if (!focused) return false
        const style = getComputedStyle(focused)
        const selected = element.querySelector('.rdp-selected .rdp-day_button')
        return selected && style.outlineStyle === 'solid' && style.outlineColor === getComputedStyle(selected).backgroundColor && getComputedStyle(selected).borderColor === style.outlineColor
      }), 'calendar autofocus ring uses theme accent ' + theme + ' ' + width)
      await page.screenshot({ path: 'output/playwright/calendar-' + theme + '-' + width + '.png' })
      await page.keyboard.press('Escape')
      assert(await sheet.isVisible() && await page.locator('.themed-date-popover').count() === 0, 'calendar Escape does not close scheduling sheet')
      assert(await trigger.evaluate((element) => element === document.activeElement), 'calendar closing restores focus')
      const select = sheet.locator('.themed-select-trigger').first()
      await select.click()
      await page.getByRole('option', { name: '数学', exact: true }).waitFor()
      assert(await fits('.themed-select-content'), width + ' theme ' + theme + ' expanded select fits viewport')
      await page.screenshot({ path: 'output/playwright/select-' + theme + '-' + width + '.png' })
      await page.keyboard.press('Escape')
      assert(await sheet.isVisible() && await page.locator('.themed-select-content').count() === 0, 'select Escape does not close scheduling sheet')
      assert(await select.evaluate((element) => element === document.activeElement), 'select closing restores focus')
      await sheet.getByRole('button', { name: '打开时间选择', exact: true }).click()
      await page.getByRole('combobox', { name: '小时', exact: true }).click()
      await page.getByRole('option', { name: '12 时', exact: true }).click()
      await page.getByRole('combobox', { name: '分钟', exact: true }).click()
      await page.getByRole('option', { name: '30 分', exact: true }).click()
      await page.locator('.themed-time-picker').getByRole('button', { name: '完成', exact: true }).click()
      assert(await sheet.getByRole('textbox', { name: '开始时间', exact: true }).inputValue() === '12:30', 'time picker commits exact selected time ' + theme + ' ' + width)
      await sheet.getByRole('button', { name: '关闭', exact: true }).click()
    }
  }
  assert(page.dailyFlowFixture.errors.length === 0, 'expanded controls have no runtime errors')
  assert(page.dailyFlowFixture.unknownRequests.length === 0, 'expanded controls make no unexpected business calls')
  return { checks, errors: page.dailyFlowFixture.errors }
}
