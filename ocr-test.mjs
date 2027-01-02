import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

// 直接把浏览器生成的双语试题截图送入离线识别路径。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const context = await browser.newContext({ offline: true, viewport: { width: 1200, height: 720 } })
const page = await context.newPage()
page.on('pageerror', console.error)
page.on('console', (m) => console.log(m.text().slice(0, 250)))
await page.setContent(
    '<div style="font:45px/2 Arial;padding:40px">1. 计算 123 + 456 = ?<br>A. 579<br>B. 789<br>答案：A</div>',
)
const buffer = await page.screenshot()
await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
await page.getByRole('button', { name: '我的题库' }).click()
await page.getByRole('button', { name: '导入题库' }).click()
await page.locator('input[multiple]').setInputFiles({ name: '试卷.png', mimeType: 'image/png', buffer })
await page.locator('.questionView').first().waitFor({ timeout: 25000 })
await page.getByRole('button', { name: '编辑', exact: true }).click()
await page.locator('.edit textarea').first().waitFor()
console.log(
    await page.locator('.edit textarea,.edit input').evaluateAll((nodes) => nodes.map((n) => n.value)),
)
assert.equal(await page.getByPlaceholder('参考答案，选择题填字母，留空则自评').inputValue(), 'A')
assert.equal(await page.getByPlaceholder('每行填写一个选项，不含 A、B 等序号').inputValue(), '579\n789')
await page.getByText('从原页截取插图或公式').click()
await page.locator('.crop').scrollIntoViewIfNeeded()
const rect = await page.locator('.crop').boundingBox()
await page.mouse.move(rect.x + 16, rect.y + 25)
await page.mouse.down()
await page.mouse.move(rect.x + 250, rect.y + 70, { steps: 5 })
await page.mouse.up()
await page.getByRole('button', { name: '将选区附到此题' }).click()
await page.locator('img.figure').nth(1).waitFor()
await browser.close()
