import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'file:///D:/AI study plan/projects/05-ai-teaching-workbench/.cache/playwright-cli/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs'

const output = fileURLToPath(new URL('../../frontend/public/assets/sculpt/', import.meta.url))
const names = process.argv.slice(2)
const targets = names.length ? names : ['book', 'calendar', 'coins', 'orb', 'notes']

await mkdir(output, { recursive: true })
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 2 })
page.on('console', (message) => console.log('[page]', message.type(), message.text()))
page.on('pageerror', (error) => console.log('[pageerror]', error.message))

for (const name of targets) {
  await page.goto(`http://127.0.0.1:5181/scene.html?asset=${name}`)
  await page.waitForFunction(() => window.__assetReady === true, null, { timeout: 20000 })
  await page.locator('#stage canvas').screenshot({ path: `${output}${name}.png`, omitBackground: true })
  console.log('rendered', name)
}

await browser.close()
