import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, hasTouch: true })
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', e => errors.push(e.message))
const tap = name => page.getByRole('button', { name, exact: true }).first().tap()
const modal = page.locator('.sfModal')
const shot = async (selector, name) => {
    const node = page.locator(selector)
    await node.waitFor()
    await node.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
    await page.screenshot({ path: 'preview/' + name + '.png' })
}
try {
    await mkdir('preview', { recursive: true })
    await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
    await tap('我的题库')
    await tap('新建文件夹')
    await modal.locator('input').fill('微积分')
    await shot('.sfModal', 'modal')
    await page.keyboard.press('Enter')
    await shot('.sfToast', 'toast')
    assert.match(await page.locator('.sfToast').innerText(), /微积分/)
    await tap('收起提示')
    await tap('微积分的操作')
    await shot('.sfPopover', 'popover')
    assert(await page.evaluate(() => window.studyBack()))
    await page.locator('.sfPopover').waitFor({ state: 'detached' })
    await page.getByTitle('深色模式').click()
    await tap('微积分的操作')
    await tap('删除文件夹')
    await shot('.sfModal', 'modal-dark')
    assert(await page.evaluate(() => window.studyBack()))
    await modal.waitFor({ state: 'detached' })
    await tap('微积分的操作')
    await page.keyboard.press('Escape')
    await page.locator('.sfPopover').waitFor({ state: 'detached' })
    await page.setViewportSize({width:390,height:820})
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await tap('新建文件夹')
    assert(await modal.evaluate(el => el.scrollWidth === el.clientWidth && !el.getAnimations().length))
    await tap('取消')
    await page.evaluate(() => sessionStorage.setItem('study.services', JSON.stringify({
        endpoint: 'https://ai.invalid/chat', model:'demo', token:'mock'
    })))
    const pending = Promise.withResolvers()
    await page.route('https://ai.invalid/chat', route => pending.resolve(route))
    await tap('AI 助手')
    await page.locator('dialog textarea').fill('分式如何求导？')
    await tap('发送')
    await shot('.sfSkeleton','skeleton')
    await (await pending.promise).fulfill({json:{choices:[{message:{content:'使用商法则。'}}]}})
    await page.getByText('使用商法则。').waitFor()
    assert.equal(await page.locator('.sfSkeleton').count(),0)
    assert.deepEqual(errors,[])
    console.log('PASS 提示、弹窗、操作菜单、返回键、窄屏与 AI 加载骨架')
} finally {
    await browser.close()
}
