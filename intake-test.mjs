import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'

// 不访问真实模型或云端账号：验证离线导入、AI 确认取消、单文件失败保留和宽屏/窄屏布局。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
await mkdir('preview', { recursive: true })

async function mobile({ offline = false } = {}) {
    const context = await browser.newContext({
        offline,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => {
        console.error(error)
        process.exitCode = 1
    })
    await page.goto(url)
    await page.locator('.phoneNav').waitFor()
    return { context, page }
}

const panel = (page) => page.locator('.importSheet')
async function openImport(page) {
    await page.getByRole('button', { name: '我的题库', exact: true }).tap()
    await page.getByRole('button', { name: '导入题库', exact: true }).tap()
}
async function setupSubject(page, name) {
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).tap()
    await panel(page).waitFor()
    await page.getByPlaceholder('选择或输入科目', { exact: true }).fill(name)
    await panel(page).getByRole('button', { name: '关闭面板', exact: true }).tap()
}
async function fit(page) {
    const overflow = await page.locator('.intake').evaluate((el) => {
        const nodes = [el, ...el.querySelectorAll('.importHero, .quickRow, .previewPage, .summaryCard, .questionCompare, .previewDock')]
        return nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.className)
    })
    assert.deepEqual(overflow, [])
}
try {
    // 一、未登录、离线就绪时，AI 确认取消不发送任何内容，随后仍可本地导入。
    const { context, page } = await mobile()
    await page.evaluate(() => {
        sessionStorage.setItem(
            'study.services',
            JSON.stringify({
                endpoint: 'https://model.invalid/test',
                model: 'offline-test',
                token: 'fake-local-token',
                auto: false,
            }),
        )
    })
    await page.reload()
    await page.locator('.phoneNav').waitFor()
    await openImport(page)
    for (const width of [320, 360, 375, 390, 412, 430, 600]) {
        await page.setViewportSize({ width, height: 844 })
        await page.waitForTimeout(80)
        await fit(page)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: 'preview/v084-home-390.png' })
    const status = await page.locator('.aiStatus').innerText()
    assert.match(status, /自定义 API/)
    await setupSubject(page, '离线验收')
    let calls = 0
    await page.route('https://model.invalid/**', (route) => {
        calls++
        return route.abort()
    })
    await page.locator('input[multiple]').setInputFiles({
        name: '离线智能导入测试.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('1. 离线时 $x^2$ 是多少？ A. 甲 B. 乙'),
    })
    await page.getByText('确认导入 1 题', { exact: true }).waitFor({ timeout: 15000 })
    await page.locator('.questionView').waitFor()
    for (const width of [320, 360, 375, 390, 412, 430, 600]) {
        await page.setViewportSize({ width, height: 844 })
        await page.waitForTimeout(80)
        await fit(page)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: 'preview/v084-preview-390.png' })
    await page.locator('.suggestion').getByRole('button', { name: 'AI 识别 1 题', exact: true }).tap()
    const prompt = await page.locator('.sfModal').innerText()
    assert.match(prompt, /处理数量：1 道题的文字/)
    assert.match(prompt, /发送范围：/)
    assert.match(prompt, /模型\/服务：/)
    assert.match(prompt, /预计额度：/)
    assert.match(prompt, /当前剩余额度：/)
    await page.screenshot({ path: 'preview/v084-ai-confirm.png' })
    await page.locator('.sfModal').getByRole('button', { name: '暂不使用', exact: true }).tap()
    await page.locator('.sfModal').waitFor({ state: 'detached' })
    assert.equal(calls, 0)
    assert.equal(await page.locator('.questionView').count(), 1)
    await page.getByRole('button', { name: '确认导入 1 题', exact: true }).tap()
    await page.getByText('导入成功', { exact: true }).waitFor()
    await page.getByText('已导入 1 道题目', { exact: true }).waitFor()
    await page.waitForTimeout(600)
    await page.screenshot({ path: 'preview/v084-done-390.png' })
    await page.getByRole('button', { name: '查看题库', exact: true }).tap()
    await context.close()

    // 二、完全离线、未登录时，一份坏文件不能丢掉同一批中已完成的结果。
    const offline = await mobile({ offline: true })
    await openImport(offline.page)
    await setupSubject(offline.page, '部分成功')
    await offline.page.locator('input[multiple]').setInputFiles([
        {
            name: '这一批里正常的第一份.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('1. 第一题 A. 甲 B. 乙\n答案：A\n2. 第二题 A. 丙 B. 丁\n答案：B'),
        },
        {
            name: '损坏的超长文件名用于检查失败状态和布局不会横向溢出的试卷.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from('not a pdf'),
        },
    ])
    await offline.page.getByText('确认导入 2 题', { exact: true }).waitFor({ timeout: 20000 })
    const notice = await offline.page.locator('.importNotice').last().innerText()
    assert.match(notice, /1 个文件读取失败/)
    assert.match(notice, /已完成的结果已保留/)
    assert.equal(await offline.page.locator('.fileLogRow.status-failed').count(), 1)
    assert.equal(await offline.page.locator('.fileLogRow.status-done').count(), 1)
    await fit(offline.page)
    await offline.page.screenshot({ path: 'preview/v084-partial-failure.png' })
    await offline.context.close()

    // 三、大量题目一次进入预览时，只渲染当前题，不堆叠高清图和公式。
    const many = await mobile({ offline: true })
    await openImport(many.page)
    await setupSubject(many.page, '大量题目')
    const questions = Array.from(
        { length: 80 },
        (_, i) => i + 1 + '. 第 ' + (i + 1) + ' 题的计算 $' + (i + 1) + '+1$ 是多少？ A. ' + (i + 2) + ' B. ' + (i + 3) + '\n答案：A\n',
    ).join('\n')
    await many.page.locator('input[multiple]').setInputFiles({
        name: '80题压力测试.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(questions),
    })
    await many.page.getByText('确认导入 80 题', { exact: true }).waitFor({ timeout: 30000 })
    assert.equal(await many.page.locator('.questionView').count(), 1)
    assert.equal(await many.page.locator('.compare img.figure').count(), 0)
    assert.equal(await many.page.locator('.questionNav option').count(), 80)
    await many.page.getByRole('button', { name: '下一题', exact: true }).tap()
    await many.page.locator('.questionView .questionText').filter({ hasText: '第 2 题' }).waitFor()
    await many.page.screenshot({ path: 'preview/v084-many-questions.png' })
    await many.context.close()
    console.log('手机多尺寸、离线导入、AI 确认取消、单文件失败保留和 80 题预览测试通过')
} finally {
    await browser.close()
}
