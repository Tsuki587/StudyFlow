import { chromium } from 'playwright-core'
import { exercise } from './check.mjs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'

// 在离线的 Chromium 中打开交付文件，保留可对照的静止和运动帧。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, offline: true })
const page = await context.newPage()
page.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
})
page.on('console', (e) => {
    if (e.type() === 'error') {
        console.error(e.text())
    }
})
page.setDefaultTimeout(4000)
await mkdir('preview', { recursive: true })
const shot = (name) => page.screenshot({ path: 'preview/' + name + '.png' })
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const title = (name) => page.getByTitle(name, { exact: true }).first().click()
await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
await page.locator('#launch').waitFor({ state: 'detached' })
await shot('home')
await page.setViewportSize({ width: 1024, height: 640 })
await page.waitForTimeout(160)
await shot('compact')
await page.setViewportSize({ width: 1280, height: 800 })
await title('切换主题')
await page.getByText('青柠', { exact: true }).first().click()
await page.waitForTimeout(155)
await shot('transition')
await page.waitForTimeout(450)
await shot('lime')
for (const name of ['墨白', '灵动', '纸上时光', '青柠']) {
    await click(name)
    await page.waitForTimeout(60)
}
await page.getByText('极简白', { exact: true }).first().click()
await title('关闭')
await click('继续刷题')
await page.waitForTimeout(500)
await shot('practice')
await exercise(page, click, title, shot)
await browser.close()
