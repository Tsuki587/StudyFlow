import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'

// 拦截所有外发请求，仅用假密钥验证每个任务的接收方及请求内容。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true })
page.setDefaultTimeout(6500)
page.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
})
const file = pathToFileURL(resolve('dist/StudyFlow.html')).href
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const input = (name) => page.getByLabel(name, { exact: true })
const calls = []
const save = async (n) => {
    await click('保存服务设置')
    await page.getByText('已保存 ' + n + ' 个模型').waitFor()
}
const send = async (text) => {
    await page.locator('dialog textarea').fill(text)
    await click('发送')
}
const close = () => page.getByTitle('关闭', { exact: true }).click()
const settings = async () => {
    await click('设置')
    await click('AI 讲解')
}
const old = 'https://old.invalid/answer'
const deep = 'https://api.deepseek.com/chat/completions'
const silicon = 'https://api.siliconflow.cn/v1/chat/completions'
await mkdir('preview', { recursive: true })
await page.route('**/*', (route) => {
    const r = route.request()
    if (r.url() === file) return route.continue()
    const { model, messages } = r.postDataJSON()
    if (model === 'qwen3.7-flash') assert.equal(r.postDataJSON().enable_thinking, false)
    calls.push([r.url(), model, r.headers().authorization])
    if (model === 'deepseek-flash' && messages.at(-1).content === '限流')
        return route.fulfill({ status: 429, json: {} })
    const content = messages[0].content.includes('试卷录入员')
        ? JSON.stringify([{ id: 1, type: 0, text: '已识别', opts: ['甲', '乙'], answer: '', why: '' }])
        : messages[0].content.includes('为以下每题')
          ? JSON.stringify([{ id: 1, answer: 'B', why: '测试解析' }])
          : '收到 ' + model
    return route.fulfill({
        json: { choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 50 } },
    })
})
try {
    await page.goto(file)
    await click('设置')
    await page.evaluate(
        (endpoint) =>
            sessionStorage.setItem(
                'study.services',
                JSON.stringify({
                    endpoint,
                    model: 'old',
                    token: 'key-old',
                    dav: 'https://webdav.invalid/data',
                    user: 'dav',
                    password: 'dav-pass',
                    auto: false,
                }),
            ),
        old,
    )
    await page.reload()
    await settings()
    assert.equal(await input('API 密钥').inputValue(), 'key-old')
    await input('配置别名').fill('补全')
    await click('添加模型')
    await input('服务商').selectOption('硅基流动')
    assert.equal(await input('完整接口地址').inputValue(), silicon)
    await input('API 密钥').fill('key-read')
    await input('配置别名').fill('题库助手')
    await click('添加模型')
    await input('服务商').selectOption('智谱')
    await input('API 密钥').fill('key-other')
    await input('服务商').selectOption('DeepSeek')
    assert.equal(await input('API 密钥').inputValue(), '')
    await input('API 密钥').fill('key-chat')
    await input('配置别名').fill('高数助教')
    await input('默认模型').selectOption({ index: 2 })
    await input('题库识别').selectOption({ index: 2 })
    await input('出题与补全').selectOption({ index: 1 })
    await input('限流备用').selectOption({ index: 1 })
    await page.locator('.aiUsage summary').click()
    await input('输入单价（元 / 百万 Token）').fill('1')
    await input('输出单价（元 / 百万 Token）').fill('2')
    await page.locator('.aiUsage summary').click()
    await save(3)
    await page.waitForTimeout(420)
    await page.screenshot({ path: 'preview/models.png' })
    assert.equal(calls.length, 0)
    const savedLocal = await page.evaluate(() => JSON.stringify(localStorage))
    assert.match(savedLocal, /key-old/)
    assert.match(savedLocal, /key-read/)
    assert.match(savedLocal, /key-chat/)
    assert.doesNotMatch(savedLocal, /dav-pass/)
    await click('多设备同步')
    assert.equal(await input('应用密码').inputValue(), 'dav-pass')
    await click('保存服务设置')
    await page.reload()
    await click('AI 助手')
    await send('测试')
    await page.getByText('收到 deepseek-flash').waitFor()
    await send('限流')
    await page.locator('.sfModal button[type=button]').click()
    await page.getByText(/已取消切换/).waitFor()
    assert.equal(calls.length, 2)
    await click('发送')
    await page.locator('.sfModal .primary').click()
    await page.getByText('收到 old').waitFor()
    await input('助手与讲解').selectOption({ index: 1 })
    await send('手动')
    await page.getByText('收到 Qwen/Qwen3-8B').waitFor()
    await close()
    await click('我的题库')
    await click('导入题库')
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).click()
    await page.locator('.importSheet').waitFor()
    await page.locator('.importSheet').getByRole('button', { name: 'AI 识别', exact: true }).click()
    await page.locator('.importSheet').getByRole('button', { name: '关闭面板', exact: true }).click()
    await page
        .locator('input[multiple]')
        .setInputFiles({
            name: 'test.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('1. 题干 A. 甲 B. 乙'),
        })
    await page.getByRole('button', { name: 'AI 识别 1 题', exact: true }).click()
    await page.locator('.sfModal').getByRole('button', { name: '确认识别', exact: true }).click()
    await page.getByText(/AI 已整理/).waitFor()
    await click('批量操作')
    await click('批量生成缺失答案和解析')
    await page.locator('.sfModal').getByRole('button', { name: '确认生成', exact: true }).click()
    await page.getByText(/已标记 AI 生成内容/).waitFor()
    const chat = [deep, 'deepseek-flash', 'Bearer key-chat']
    const reader = [silicon, 'Qwen/Qwen3-8B', 'Bearer key-read']
    const writer = [old, 'old', 'Bearer key-old']
    assert.deepEqual(calls, [chat, chat, chat, writer, reader, reader, writer])
    await page.locator('.importBar').getByRole('button', { name: '返回导入首页', exact: true }).click()
    await page.locator('.importBar').getByRole('button', { name: '返回题库', exact: true }).click()
    await settings()
    await click('3 · 高数助教')
    await page.locator('.aiUsage summary').click()
    await page.getByText(/上次输入 100、输出 50 Token · 约 ¥0.0002/).waitFor()
    await input('完整接口地址').fill('http://invalid.test/chat')
    assert.equal(await input('API 密钥').inputValue(), '')
    await click('保存服务设置')
    await page.getByText(/请填写完整的 HTTPS 地址和模型名称/).waitFor()
    await click('移除当前模型')
    await page.locator('.sfModal .primary').click()
    await save(2)
    await page.evaluate(() => sessionStorage.clear())
    await page.reload()
    await settings()
    await click('2 · 题库助手')
    assert.equal(await input('API 密钥').inputValue(), 'key-read')
    assert.equal(await input('完整接口地址').inputValue(), silicon)
    await click('多设备同步')
    assert.equal(await input('应用密码').inputValue(), '')
    await click('AI 讲解')
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.waitForTimeout(400)
    await page.screenshot({ path: 'preview/models-portrait.png' })
    assert.equal(await page.locator('.aiModels').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    await click('添加模型')
    await input('服务商').selectOption('阿里云百炼')
    await input('北京业务空间 ID').fill('ws-example')
    const endpoint = 'https://ws-example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions'
    assert.equal(await input('完整接口地址').inputValue(), endpoint)
    await input('API 密钥').fill('temp')
    await input('北京业务空间 ID').fill('ws-next')
    assert.equal(await input('API 密钥').inputValue(), '')
    await input('北京业务空间 ID').fill('ws-example')
    await input('千问快捷选择').selectOption('qwen-vl-ocr')
    assert.equal(await input('模型名称').inputValue(),'qwen-vl-ocr')
    await input('千问快捷选择').selectOption('qwen3.7-flash')
    await input('API 密钥').fill('test-qwen')
    await input('题图识别').selectOption({index:3})
    await input('助手与讲解').selectOption({index:3})
    await save(3)
    await page.screenshot({path:'preview/qwen-081.png'})
    await click('AI 助手')
    await send('测试千问')
    await page.getByText('收到 qwen3.7-flash').first().waitFor()
    assert.deepEqual(calls.at(-1),[endpoint,'qwen3.7-flash','Bearer test-qwen'])
    console.log('PASS 百炼空间切换、图文配置和千问请求参数')
    console.log('旧版迁移、三个用途、备用确认、临时切换、用量计费、密钥本机持久化和 WebDAV 隔离通过')
} catch (e) {
    console.log((await page.locator('body').innerText()).slice(-420))
    await page.screenshot({ path: 'preview/models-error.png' })
    throw e
} finally {
    await browser.close()
}
