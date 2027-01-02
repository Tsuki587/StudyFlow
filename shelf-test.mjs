import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { demoData } from './model.js'
import { moveFolder, removeFolder, paths } from './folders.js'

// 旧备份可以只包含路径字符串。移动和删除保留引用，不合并同名子树。
const db = demoData()
db.folders = ['数学', '数学/习题', '习题', '数学史']
db.questions[0].folder = '数学/习题/模拟卷'
db.questions[1].folder = '数学'
db.questions[2].folder = '数学史'
assert.ok(paths(db).includes('数学/习题/模拟卷'))
removeFolder(db, '数学')
assert.equal(db.questions[0].folder, '习题 (2)/模拟卷')
assert.equal(db.questions[1].folder, '')
assert.equal(db.questions[2].folder, '数学史')
moveFolder(db, '习题 (2)', '第一学期/高数/期末')
assert.equal(db.questions[0].folder, '第一学期/高数/期末/模拟卷')
assert.ok(db.folders.includes('第一学期/高数'))
assert.equal(db.folders.length, new Set(db.folders).size)
assert.equal(db.folderInfo.length, 2)

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1340, height: 900 }, hasTouch: true, offline: true })
page.setDefaultTimeout(5500)
page.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
})
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const tap = (name) => button(name).tap()
async function answer(name, value) {
    await tap(name)
    const modal = page.locator('.sfModal')
    if (typeof value === 'string') await modal.locator('input').fill(value)
    await modal.locator(value === false ? 'button[type=button]' : 'button[type=submit]').tap()
}
async function backup() {
    await tap('设置')
    const [download] = await Promise.all([page.waitForEvent('download'), tap('导出备份')])
    const stream = await download.createReadStream()
    let json = ''
    stream.setEncoding('utf8')
    for await (const chunk of stream) json += chunk
    return JSON.parse(json).db
}
const shot = async (name) => {
    await page.waitForTimeout(360)
    await page.screenshot({ path: 'preview/' + name + '.png' })
}
// 使用真实触摸事件测试跨行长按和落点，普通点按走原打开逻辑。
const cdp = await page.context().newCDPSession(page)
async function drag(from, to, fraction = 0.5) {
    const src = await button(from).boundingBox()
    const dst = await button(to).boundingBox()
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
    const x = src.x + src.width / 2
    const y = src.y + src.height / 2
    await touch('touchStart', [{ x, y }])
    await page.locator('.shelf.sorting').waitFor()
    for (const t of [0.2, 0.55, 0.8, 1]) {
        await touch('touchMove', [
            { x: x + (dst.x + dst.width * fraction - x) * t, y: y + (dst.y + dst.height / 2 - y) * t },
        ])
    }
    await page.locator('[data-drop]').waitFor()
    if (fraction === 0.5) await page.screenshot({ path: 'preview/drag.png' })
    await touch('touchEnd', [])
    await page.locator('.shelf.sorting').waitFor({ state: 'detached' })
}
await mkdir('preview', { recursive: true })
try {
    await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
    const original = await backup()
    await tap('我的题库')
    const chapter = original.questions[0].chapter
    for (const name of ['复变函数', '大学英语', '高数', '电路', '线性代数', '期末复习']) {
        await answer('新建文件夹', name)
        await button(name).waitFor()
    }
    await tap('高数的操作')
    await tap('薄荷绿')
    await drag('高数', '复变函数', 0.1)
    assert.equal(await page.locator('.tileOpen').first().getAttribute('title'), '高数')
    await page.reload()
    await tap('我的题库')
    assert.equal(await page.locator('.tileOpen').first().getAttribute('title'), '高数')
    await drag(chapter, '大学英语', 0.1)
    assert.equal(await page.locator('.tileOpen').nth(2).getAttribute('title'), chapter)
    await drag(chapter, '高数')
    await button(chapter).waitFor({ state: 'hidden' })
    await button('高数').click()
    await drag(chapter, '所有题库')
    await button(chapter).waitFor({ state: 'hidden' })
    await button('所有题库').click()
    await drag('复变函数', '大学英语')
    await button('复变函数').waitFor({ state: 'hidden' })
    await button('大学英语').click()
    await drag('复变函数', '所有题库')
    await button('所有题库').click()
    await tap(chapter)
    await page.getByText('章节题目', { exact: true }).waitFor()
    await tap('管理')
    await page.locator('dialog select').first().selectOption({ label: '期末复习' })
    await tap('保存修改')
    await button(chapter).waitFor({ state: 'hidden' })
    const count = original.questions.filter((q) => q.chapter === chapter).length
    assert.equal(await button('期末复习').locator('.folderArt span').innerText(), String(count))
    // 文件夹的 SVG 要填满封面，不能被全局按钮图标尺寸覆盖。
    assert.ok(
        await page
            .locator('.folderArt svg')
            .first()
            .evaluate((el) => el.clientHeight > el.clientWidth * 0.75),
    )
    await shot('shelf')
    await tap('期末复习的操作')
    await shot('shelf-menu')
    await answer('重命名', '期末')
    await tap('期末的操作')
    await answer('移动文件夹', '高数')
    await tap('高数')
    await tap('期末')
    await tap(chapter + '的操作')
    await tap('练习')
    await button('开始练习').waitFor()
    await page.getByTitle('关闭', { exact: true }).tap()
    await tap('所有题库')
    await tap('高数的操作')
    await answer('删除文件夹', false)
    await tap('高数的操作')
    await answer('删除文件夹')
    await button('期末').waitFor()
    await tap('期末的操作')
    await answer('删除文件夹')
    await button(chapter).waitFor()
    await tap('列表视图')
    await button('管理').waitFor()
    await page.reload()
    await tap('我的题库')
    await tap('网格视图')
    await tap('深色模式')
    await page.setViewportSize({ width: 768, height: 1024 })
    await shot('shelf-portrait')
    assert.equal(await page.locator('.shelfGrid').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    const final = await backup()
    assert.deepEqual(
        final.questions.map((q) => q.id),
        original.questions.map((q) => q.id),
    )
    for (const key of ['logs', 'runs', 'unsure', 'stars']) assert.deepEqual(final[key], original[key])
    assert.equal(final.folders.length, 4)
    assert.equal(final.folderInfo.length, 4)
    console.log('文件夹网格、换色、改名、移动、同名目录、删除取消、记录保留与视图切换通过')
} catch (e) {
    await shot('shelf-error')
    throw e
} finally {
    await browser.close()
}
