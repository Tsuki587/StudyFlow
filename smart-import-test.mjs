import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'

// 生成完全没有文字层的 PDF，验证智能识别会逐页判断并转到离线 OCR，同时验证可取消。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
await mkdir('preview', { recursive: true })

async function scannedPdf(pages) {
    const source = await browser.newPage({ viewport: { width: 1000, height: 320 } })
    await source.setContent(
        '<div style="font:56px/1.55 Arial;padding:28px 42px;background:white;color:#111">' +
            '1. 计算 123 + 456 = ?<br>A. 579 &nbsp; B. 789 &nbsp; 答案：A</div>',
    )
    const png = await source.screenshot()
    const src = 'data:image/png;base64,' + png.toString('base64')
    const sheets = Array.from(
        { length: pages },
        () =>
            '<section><img src="' +
            src +
            '" alt=""></section>',
    ).join('')
    await source.setContent(
        '<style>@page{size:A4;margin:0}html,body{margin:0}section{width:100vw;height:100vh;display:flex;align-items:center;justify-content:center;break-after:page}section:last-child{break-after:auto}img{width:94%}</style>' +
            sheets,
    )
    const pdf = await source.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: 0, bottom: 0, left: 0, right: 0 },
    })
    await source.close()
    return pdf
}

async function pageFor() {
    const context = await browser.newContext({
        offline: true,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
        console.error(error)
        process.exitCode = 1
    })
    await page.goto(url)
    await page.locator('.phoneNav').waitFor()
    await page.getByRole('button', { name: '我的题库', exact: true }).tap()
    await page.getByRole('button', { name: '导入题库', exact: true }).tap()
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).tap()
    await page.getByPlaceholder('选择或输入科目', { exact: true }).fill('扫描验收')
    await page.locator('.importSheet').getByRole('button', { name: '关闭面板', exact: true }).tap()
    return { context, page }
}

try {
    const one = await scannedPdf(1)
    const smart = await pageFor()
    await smart.page.locator('input[multiple]').setInputFiles({
        name: '扫描版智能识别.pdf',
        mimeType: 'application/pdf',
        buffer: one,
    })
    await smart.page.getByText('确认导入 1 题', { exact: true }).waitFor({ timeout: 45000 })
    await smart.page.locator('.questionView').waitFor()
    const text = await smart.page.locator('.questionView .questionText').innerText()
    assert.match(text, /123/)
    assert.match(text, /456/)
    assert.equal(await smart.page.locator('.questionView').count(), 1)
    assert.match(await smart.page.locator('.fileLog').textContent(), /扫描版智能识别\.pdf/)
    await smart.page.screenshot({ path: 'preview/v084-scanned-pdf-preview.png' })
    await smart.context.close()

    const many = await scannedPdf(4)
    const cancel = await pageFor()
    await cancel.page.locator('input[multiple]').setInputFiles({
        name: '扫描版四页用于取消.pdf',
        mimeType: 'application/pdf',
        buffer: many,
    })
    await cancel.page.locator('.intake.stage-processing').waitFor()
    await cancel.page.waitForTimeout(120)
    await cancel.page.screenshot({ path: 'preview/v084-processing-390.png' })
    await cancel.page.locator('.processActions').getByRole('button', { name: '取消导入', exact: true }).tap()
    await cancel.page.locator('.intake.stage-home').waitFor({ timeout: 60000 })
    assert.match(await cancel.page.locator('.importNotice').innerText(), /已取消导入/)
    assert.equal(await cancel.page.locator('.questionView').count(), 0)
    await cancel.context.close()
    console.log('扫描版 PDF 自动离线 OCR 与处理中取消导入测试通过')
} finally {
    await browser.close()
}
