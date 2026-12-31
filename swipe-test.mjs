import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

// 使用 Chromium 输入事件，走真实的滚动、指针取消和合成点击流程。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ hasTouch: true, viewport: { width: 1280, height: 800 }, offline: true })
const input = await page.context().newCDPSession(page)
page.setDefaultTimeout(4500)
page.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
})
const tap = (name) => page.getByRole('button', { name, exact: true }).first().click()
const touch = (type, touchPoints) => input.send('Input.dispatchTouchEvent', { type, touchPoints })
const scroll = page.locator('.problem .scroll')
const option = page.locator('.option').first()
const heading = page.locator('.question h3')
const current = async (n) =>
    assert.ok((await heading.innerText()).startsWith(n + '. '), await heading.innerText())

// 以元素中心为起点，模拟单指、双指和系统中断。
async function slide(el, dx, dy = 0, kind = 'single') {
    const rect = await el.boundingBox()
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    const points = (t) => {
        const p = { x: x + dx * t, y: y + dy * t, id: 0 }
        return kind === 'double' ? [p, { ...p, id: 2, y: p.y + 30 }] : [p]
    }
    await touch('touchStart', points(0))
    for (const t of [0.2, 0.5, 0.8, 1]) await touch('touchMove', points(t))
    await touch(kind === 'cancel' ? 'touchCancel' : 'touchEnd', [])
    await page.waitForTimeout(220)
}

try {
    await mkdir('preview', { recursive: true })
    await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
    await tap('继续刷题')
    await current(6)
    await page.setViewportSize({ width: 1100, height: 480 })
    await slide(scroll, 8, -115)
    await current(6)
    assert.ok(await scroll.evaluate((el) => el.scrollTop > 0))
    await scroll.evaluate((el) => (el.scrollTop = 0))
    await page.setViewportSize({ width: 1280, height: 800 })
    await slide(heading, -20)
    await slide(page.locator('.pad canvas'), -140)
    await current(6)
    await tap('批注')
    await slide(page.locator('.question canvas'), -160)
    await current(6)
    await tap('批注')
    await slide(option, -165)
    await current(7)
    assert.equal(await page.locator('.chosen').count(), 0)
    await slide(heading, 170)
    await current(6)
    assert.equal(await page.locator('.chosen').count(), 0)
    const choice = await page.locator('.option').nth(1).boundingBox()
    await touch('touchStart', [{ x: choice.x + 30, y: choice.y + 20, id: 0 }])
    await touch('touchEnd', [])
    await page.locator('.chosen').waitFor()
    await slide(heading, -145)
    await page.reload()
    await tap('继续刷题')
    await current(7)
    await slide(heading, 155)
    await current(6)
    assert.equal(await page.locator('.chosen').count(), 1)
    await tap('提交答案')
    await slide(option, -155)
    await current(7)
    await tap('全屏')
    await slide(heading, 200)
    await current(6)
    await page.getByText('回答正确', { exact: true }).waitFor()
    await tap('6 / 12')
    await tap('1')
    await slide(heading, 150)
    await current(1)
    await tap('1 / 12')
    await tap('12')
    await slide(heading, -160)
    await current(12)
    await tap('分屏')
    await page.setViewportSize({ width: 800, height: 1100 })
    await page.locator('.workspace.portrait').waitFor()
    await slide(heading, 160)
    await current(11)
    await page.getByTitle('保存并退出').click()
    await tap('设置')
    await tap('外观与书写')
    await page.getByLabel('左右滑动切题').uncheck()
    await page.reload()
    await tap('继续刷题')
    await slide(heading, -160)
    await current(11)
    await page.getByTitle('保存并退出').click()
    await tap('设置')
    await tap('外观与书写')
    await page.getByLabel('左右滑动切题').check()
    await page.setViewportSize({ width: 1280, height: 800 })
    await tap('我的题库')
    await tap('新建练习')
    await tap('模拟考试')
    await page.getByPlaceholder(/全部.*题/).fill('2')
    await tap('开始练习')
    await slide(heading, -180)
    await current(2)
    await slide(heading, -180)
    await current(2)
    await slide(heading, 150, 0, 'cancel')
    await current(2)
    await slide(heading, 150, 0, 'double')
    await current(2)
    await page.getByRole('button', { name: '交卷', exact: true }).click()
    await page
        .getByText(/还没有|未填写/)
        .first()
        .waitFor()
    console.log('触屏横滑、误触隔离、答案恢复、横竖屏、边界与模考不自动交卷通过')
} catch (e) {
    console.log((await scroll.innerText().catch(() => '')).slice(0, 140))
    await page.screenshot({ path: 'preview/swipe-error.png' })
    throw e
} finally {
    await browser.close()
}
