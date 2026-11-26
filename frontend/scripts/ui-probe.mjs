import { chromium } from 'file:///D:/AI study plan/projects/05-ai-teaching-workbench/.cache/playwright-cli/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs'

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
page.on('console', (message) => console.log('[console]', message.type(), message.text()))
page.on('pageerror', (error) => console.log('[pageerror]', error.message))
page.on('requestfailed', (request) => console.log('[failed]', request.url(), request.failure()?.errorText))
await page.goto('http://127.0.0.1:5179/', { waitUntil: 'networkidle' })
console.log('--- body ---')
console.log((await page.locator('body').innerText()).slice(0, 400))
await browser.close()
