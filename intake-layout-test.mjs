import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'

// 平板横竖屏切换不丢进度；手机深色模式、原文对照和按钮布局均可操作。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
await mkdir('preview', { recursive: true })

async function samplePdf() {
    const page = await browser.newPage({ viewport: { width: 900, height: 1200 } })
    await page.setContent(
        '<div style="font:26px/2 Arial;padding:56px;background:white;color:#111">' +
            '<b>一、单项选择题</b><br>1. 计算定积分，选择正确结果。<br>' +
            'A. 1 &nbsp;&nbsp; B. 2 &nbsp;&nbsp; C. 3 &nbsp;&nbsp; D. 4<br>' +
            '<span>答案：B</span><br><span>解析：先求原函数，再代入上下限。</span></div>',
    )
    await page.screenshot({ path: 'preview/v084-tablet-source.png' })
    const pdf = await page.pdf({ format: 'A4', printBackground: true })
    await page.close()
    return pdf
}

async function fit(page) {
    const overflow = await page.evaluate(() => {
        const dialog = document.querySelector('dialog:has(.intake)')
        const intake = document.querySelector('.intake')
        return {
            dialog: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
            intake: intake ? intake.scrollWidth - intake.clientWidth : 0,
            body: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
    })
    assert.ok(overflow.dialog <= 1, 'dialog horizontal overflow ' + JSON.stringify(overflow))
    assert.ok(overflow.intake <= 1, 'intake horizontal overflow ' + JSON.stringify(overflow))
    assert.ok(overflow.body <= 1, 'body horizontal overflow ' + JSON.stringify(overflow))
}

async function setSubject(page, name) {
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).click()
    await page.locator('.importSheet').waitFor()
    await page.getByPlaceholder('选择或输入科目', { exact: true }).fill(name)
    await page.locator('.importSheet').getByRole('button', { name: '关闭面板', exact: true }).click()
}

async function openImport(page) {
    await page.getByRole('button', { name: '我的题库', exact: true }).first().click()
    await page.getByRole('button', { name: '导入题库', exact: true }).first().click()
}

try {
    const pdf = await samplePdf()
    const tablet = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true })
    const page = await tablet.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => {
        console.error(error)
        process.exitCode = 1
    })
    await page.goto(url)
    await openImport(page)
    await setSubject(page, '平板验收')
    await fit(page)
    await page.screenshot({ path: 'preview/v084-tablet-home.png' })
    await page.locator('input[multiple]').setInputFiles({
        name: '平板原文对照.pdf',
        mimeType: 'application/pdf',
        buffer: pdf,
    })
    await page.getByText('确认导入 1 题', { exact: true }).waitFor({ timeout: 20000 })
    await page.locator('.questionView').waitFor()
    assert.equal(await page.locator('.paneTabs').evaluate((el) => getComputedStyle(el).display), 'none')
    await page
        .locator('.questionCompare .original summary')
        .filter({ hasText: '从原页截取插图或公式' })
        .click()
    await page.locator('.questionCompare').scrollIntoViewIfNeeded()
    await fit(page)
    await page.screenshot({ path: 'preview/v084-tablet-compare.png' })

    await page.setViewportSize({ width: 1024, height: 768 })
    await page.waitForTimeout(200)
    await fit(page)
    assert.equal(await page.locator('.paneTabs').evaluate((el) => getComputedStyle(el).display), 'none')
    assert.ok((await page.locator('.compare').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)) >= 2)
    assert.equal(await page.locator('.questionView').count(), 1)

    await page.setViewportSize({ width: 768, height: 1024 })
    await page.waitForTimeout(200)
    await fit(page)
    assert.equal(await page.locator('.paneTabs').evaluate((el) => getComputedStyle(el).display), 'flex')
    assert.equal(await page.locator('.questionView').count(), 1)
    await page.locator('.paneTabs').getByRole('button', { name: '原文对照', exact: true }).click()
    await page.locator('.compare .original').waitFor()
    assert.equal(await page.locator('.compare .original').isVisible(), true)
    assert.equal(await page.locator('.compare .result').isVisible(), false)
    await fit(page)
    await tablet.close()

    const dark = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
    })
    const phone = await dark.newPage()
    phone.setDefaultTimeout(12000)
    await phone.goto(url)
    await phone.locator('.phoneNav').waitFor()
    await phone.getByRole('button', { name: '更多', exact: true }).tap()
    await phone.getByRole('button', { name: '深色模式', exact: true }).tap()
    await phone.locator('.app.dark').waitFor()
    await phone.getByRole('button', { name: '我的题库', exact: true }).tap()
    await phone.getByRole('button', { name: '导入题库', exact: true }).tap()
    await fit(phone)
    await phone.screenshot({ path: 'preview/v084-dark-home-390.png' })
    await setSubject(phone, '深色验收')
    await phone.locator('input[multiple]').setInputFiles({
        name: '深色预览.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('1. 深色模式下，计算 $x^2+1$ 并选择。 A. 2 B. 3\n答案：B'),
    })
    await phone.getByText('确认导入 1 题', { exact: true }).waitFor()
    await phone.locator('.questionView').waitFor()
    await fit(phone)
    await phone.screenshot({ path: 'preview/v084-dark-preview-390.png' })
    await dark.close()
    console.log('平板横竖屏、原文/识别分栏、手机深色模式与多尺寸无横向溢出通过')
} finally {
    await browser.close()
}
