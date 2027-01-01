import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { formatText } from './format.js'

assert.equal(formatText('1. 计算 ____ + ____', false), '1. 计算 ____ + ____')
assert.equal(formatText('价格 $5 和 $10', false), '价格 $5 和 $10')
assert.match(formatText('**重点：**复习', true), /strong>重点：<\/strong>/)
assert.match(formatText('\\frac{a}{b}', false), /class="mfrac"/)
assert.match(formatText('H<sub>2</sub>O<br>x<sup>2</sup>', false), /<sub>2<\/sub>O<br>x<sup>2<\/sup>/)
assert.doesNotMatch(formatText('[链接](https://example.com)', false, true), /<a /)
assert.match(formatText('$$\\badcommand{x}$$', true), /texSource/)
assert.match(formatText('推导\n$$\nx\n- y\n= 1\n$$', true), /katex-display/)
assert.equal(formatText('未结束的 \\(x', false), '未结束的 \\(x')
assert.doesNotMatch(formatText('$\\href{https://example.org}{abc}$', true), /<a /)

// 在离线包里模拟一条完整回复，验证代码、公式、表格和不可信内容互不干扰。
const reply = [
    '## 如何求导分式？',
    '**商法则：**先对分子和分母分别求导，再通分。',
    '',
    '$$\\left(\\frac{u}{v}\\right)\\prime = \\frac{u\\prime v - u v\\prime}{v^2}$$',
    '',
    '| 步骤 | 分子 $u$ | 分母 $v$ |',
    '| :--- | :---: | :---: |',
    '| 原函数 | $x^2 + 1$ | $x$ |',
    '| 求导后 | $2x$ | $1$ |',
    '',
    '### 代入与化简',
    '1. 先把上表代入，得到 \\(\\frac{2x^2-(x^2+1)}{x^2}\\)。',
    '2. 合并同类项，答案是 **$1-\\frac{1}{x^2}$**。',
    '',
    '> 注意定义域，分母不能为零。',
    '',
    '~~~python',
    'def derivative(x):',
    '    return 1 - 1 / x**2  # $x$',
    '~~~',
    '行内代码 ' + String.fromCharCode(96) + '$x$' + String.fromCharCode(96),
    '\\[\\begin{pmatrix}1 & 2 \\\\ 3 & 4\\end{pmatrix}\\]',
    '[参考资料](https://example.org) ![示意图](https://example.org/new.png)',
    '<script>throw Error(1)</script><img src="https://example.org/tag.png">',
    '[危险](javascript:alert(1)) [旧站](http://example.org)',
].join('\n')
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true })
page.setDefaultTimeout(6500)
const file = pathToFileURL(resolve('dist/StudyFlow.html')).href
const calls = []
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await mkdir('preview', { recursive: true })
// 首帧冻结到截图完成，避免测试机载入离线语言包时动画已结束。
await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
        if (!document.head) return
        observer.disconnect()
        const style = document.createElement('style')
        style.textContent = '#launch * { animation-play-state: paused !important }'
        document.head.append(style)
    })
    observer.observe(document, { subtree: true, childList: true })
})
await page.route('https://**/*', (route) => {
    calls.push(route.request().url())
    return route.fulfill({ json: { choices: [{ message: { content: reply } }] } })
})
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
try {
    await page.goto(file)
    const intro = page.locator('#launch')
    await intro.waitFor()
    await intro.evaluate((el) => {
        for (const a of el.getAnimations({ subtree: true })) {
            a.pause()
            a.currentTime = 820
        }
    })
    await page.screenshot({ path: 'preview/launch.png' })
    await intro.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.play()))
    await intro.waitFor({ state: 'detached' })
    await page.evaluate(() => {
        sessionStorage.setItem(
            'study.services',
            JSON.stringify({
                endpoint: 'https://ai.invalid/chat',
                model: 'demo',
                token: 'mock',
            }),
        )
    })
    await click('AI 助手')
    await page.locator('dialog textarea').fill('能用例题讲一下商法则吗？')
    await click('发送')
    const message = page.locator('.chatMessage.assistant')
    await message.locator('table').waitFor()
    assert.equal(await message.locator('h2').innerText(), '如何求导分式？')
    assert.equal(await message.locator('ol li').count(), 2)
    assert.equal(await message.locator('blockquote').count(), 1)
    assert.equal(await message.locator('.katex-display').count(), 2)
    assert.equal(await message.locator('pre .katex, .texSource, script, img, iframe').count(), 0)
    const links = await message.locator('a').evaluateAll((items) => items.map((link) => link.href))
    assert(links.includes('https://example.org/'))
    assert(links.every((href) => href.startsWith('https://')))
    assert.match(await message.locator('pre code').innerText(), /x\*\*2  # \$x\$/)
    assert.deepEqual(calls, ['https://ai.invalid/chat'])
    await page.screenshot({ path: 'preview/ai-format.png' })
    await page.setViewportSize({ width: 390, height: 844 })
    assert(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
    await page.reload()
    await page.locator('.app').waitFor()
    await intro.waitFor({ state: 'detached', timeout: 600 })
    assert.deepEqual(errors, [])
    console.log('PASS 启动动画与减少动态效果、AI 富文本、窄屏、公式、原文保留和外部内容隔离')
} finally {
    await browser.close()
}
