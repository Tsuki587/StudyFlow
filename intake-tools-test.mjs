import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'

// 首页快捷入口、批量改题型、按题干去重、撤销和未登录 AI 出题提示。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
await mkdir('preview', { recursive: true })
const browserContext = await browser.newContext({ offline: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
const page = await browserContext.newPage()
page.setDefaultTimeout(12000)
page.on('pageerror', (error) => {
    console.error(error)
    process.exitCode = 1
})
const tap = (name) => page.getByRole('button', { name, exact: true }).first().tap()
const sheet = () => page.locator('.importSheet')
try {
    await page.goto(url)
    await page.locator('.phoneNav').waitFor()
    await tap('我的题库')
    await tap('导入题库')
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).tap()
    await page.getByPlaceholder('选择或输入科目', { exact: true }).fill('快捷入口验收')
    await sheet().getByRole('button', { name: '关闭面板', exact: true }).tap()

    await tap('粘贴文本')
    await sheet().waitFor()
    await page
        .getByLabel('粘贴题目文本', { exact: true })
        .fill('1. 重复题 A. 甲 B. 乙\n答案：A\n2. 重复题 A. 甲 B. 乙\n答案：A\n3. 唯一题 A. 丙 B. 丁\n答案：B')
    await tap('生成预览')
    await page.getByText('确认导入 3 题', { exact: true }).waitFor()
    await page.locator('.questionView').waitFor()

    await tap('批量操作')
    await sheet().waitFor()
    assert.equal(await sheet().getByRole('button', { name: '按题干去重', exact: true }).isVisible(), true)
    await sheet().getByLabel('批量设置题型', { exact: true }).selectOption('2')
    await page.getByText('确认导入 3 题', { exact: true }).waitFor()
    assert.equal(await page.locator('.questionType').innerText(), '判断题')
    await tap('撤销上次批改')
    assert.equal(await page.locator('.questionType').innerText(), '单选题')

    await tap('批量操作')
    await sheet().getByRole('button', { name: '按题干去重', exact: true }).tap()
    await page.getByText('确认导入 2 题', { exact: true }).waitFor()
    await tap('撤销上次批改')
    await page.getByText('确认导入 3 题', { exact: true }).waitFor()

    await page.locator('.importBar').getByRole('button', { name: '返回导入首页', exact: true }).tap()
    await tap('手动录入')
    await page.getByText('确认导入 4 题', { exact: true }).waitFor()
    assert.match(await page.locator('.questionView .questionText').innerText(), /未识别到题干/)

    await page.locator('.importBar').getByRole('button', { name: '返回导入首页', exact: true }).tap()
    await tap('AI 出题')
    await sheet().waitFor()
    await sheet().getByText(/会员专享/).waitFor()
    await sheet().getByRole('button', { name: '关闭面板', exact: true }).tap()
    const choose = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: '选择 TXT 文件', exact: true }).tap()
    const chooser = await choose
    assert.equal(chooser.isMultiple(), false)
    assert.match(await page.locator('input[accept=".txt"]').getAttribute('accept'), /\.txt/)
    await chooser.setFiles({
        name: '格式入口.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('1. 格式入口 A. 甲 B. 乙'),
    })
    await page.getByText('确认导入 1 题', { exact: true }).waitFor()
    assert.equal(await page.locator('.questionView').count(), 1)
    console.log('粘贴文本、手动录入、格式图标、批量改题型、去重、撤销与 AI 出题入口测试通过')
} finally {
    await browser.close()
}
