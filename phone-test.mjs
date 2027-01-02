import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'

await mkdir('preview', { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const errors = []
    p.on('pageerror', err => errors.push(err.message))
    p.setDefaultTimeout(5000)
    const tap = name => p.getByRole('button', { name, exact: true }).first().tap()
    const shot = async name => {
        await p.waitForTimeout(350)
        await p.screenshot({ path: 'preview/m-' + name + '.png' })
    }
    async function fits(selector) {
        const wide = await p.locator(selector).evaluateAll(nodes =>
            nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className))
        assert.deepEqual(wide, [])
    }
    await p.goto(pathToFileURL('dist/StudyFlow.html').href)
    await p.locator('.phoneNav').waitFor()
    await p.waitForTimeout(1100)
    await shot('home')
    await tap('我的题库')
    await shot('bank')
    await tap('更多操作')
    await p.getByText('手写笔记', { exact: true }).waitFor()
    await p.keyboard.press('Escape')
    await tap('更多')
    await tap('深色模式')
    await p.locator('.app.dark').waitFor()
    await tap('智能复习')
    await shot('review-dark')
    await tap('更多')
    await tap('浅色模式')
    for (const width of [320, 360, 390, 430, 600]) {
        await p.setViewportSize({ width, height: 800 })
        for (const name of ['我的题库', '智能复习', '错题本', '学习首页']) {
            await tap(name)
            await fits('main, main > header, .phoneNav, .chapterPanel .row, .hero')
        }
    }
    await p.setViewportSize({ width: 390, height: 844 })
    await tap('继续刷题')
    await p.locator('.practice').waitFor()
    assert.equal(await p.locator('.paper').count(), 0)
    await shot('practice')
    for (const width of [320, 360, 390, 430]) {
        await p.setViewportSize({ width, height: 800 })
        await fits('.practice header, .practice footer')
    }
    await tap('分屏')
    await p.locator('.paper').waitFor()
    await tap('全屏')
    await p.locator('.paper').waitFor({ state: 'detached' })
    await p.setViewportSize({ width: 1280, height: 850 })
    await p.locator('.paper').waitFor()
    await p.setViewportSize({ width: 390, height: 844 })
    await p.locator('.paper').waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    console.log('PASS 手机导航、工具菜单、深浅色、窄屏排版与平板分屏偏好隔离')
} finally {
    await browser.close()
}
