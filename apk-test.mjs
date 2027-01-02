import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { readFile } from 'node:fs/promises'
import CFB from 'cfb'

// 直接加载 APK 里的资源并模拟原生桥，验证首次打开、文档预览和导出。
// 浏览器测试无法替代真实 Android 文件选择器与手写笔测试。
const files = unzipSync(await readFile('dist/StudyFlow.apk'))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const p = await browser.newPage({ viewport: { width: 1220, height: 762 }, hasTouch: true })
p.setDefaultTimeout(7500)
p.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
})
await p.addInitScript(() => {
    window.StudyDevice = {
        immersive() {},
        request(id, url, method, auth, body) {
            // 只在本地模拟设备授权和创建 Issue，取消或拒绝时不能对外发帖。
            const reply = (status, data) => window.studyReply(id, { status, text: JSON.stringify(data) })
            if (url === 'https://github.com/login/device/code') {
                window.scope = new URLSearchParams(body).get('scope')
                return reply(200, {
                    device_code: 'fake',
                    user_code: 'TEST-CODE',
                    expires_in: 300,
                    interval: 0.1,
                })
            }
            if (url === 'https://github.com/login/oauth/access_token') {
                return reply(
                    200,
                    window.granted ? { access_token: 'feedback-fake' } : { error: 'authorization_pending' },
                )
            }
            if (url === 'https://api.github.com/user' && auth === 'Bearer feedback-fake') {
                return reply(200, { id: 123, login: 'tester' })
            }
            if (url === 'https://api.github.com/repos/Tsuki587/StudyFlow/issues') {
                window.issue = { method, auth, ...JSON.parse(body) }
                return window.fail ? reply(403, {}) : reply(201, { number: 725 })
            }
            window.sent = [url, method, auth, JSON.parse(body).model]
            window.studyReply(id, {
                status: 200,
                text: JSON.stringify({ choices: [{ message: { content: '模拟原生回复' } }] }),
            })
        },
        openUrl(url) {
            window.opened = url
        },
        save(name, json) {
            window.exported = JSON.parse(json)
        },
    }
})
const url = 'https://appassets.androidplatform.net/StudyFlow.html'
await p.route('**/*', (route) =>
    route.request().url() === url
        ? route.fulfill({
              contentType: 'text/html; charset=utf-8',
              body: Buffer.from(files['assets/StudyFlow.html']),
          })
        : route.abort(),
)
await p.goto(url)
await p.getByText('个人空间', { exact: true }).first().waitFor()
await p.getByRole('button', { name: '导入题库' }).tap()
await p.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).tap()
await p.getByPlaceholder('选择或输入科目').fill('测试')
await p.locator('.importSheet').getByRole('button', { name: '关闭面板', exact: true }).tap()
const text = '1. 旧版试题\rA. 甲 B. 乙\r答案：B\r'
const word = Buffer.alloc(1024)
word.writeUInt32LE(text.length, 0x4c)
word.write(text, 512, 'utf16le')
const table = Buffer.alloc(24)
table[0] = 2
table.writeUInt32LE(16, 1)
table.writeUInt32LE(text.length, 9)
table.writeUInt32LE(512, 15)
const cfb = CFB.utils.cfb_new()
CFB.utils.cfb_add(cfb, 'WordDocument', word)
CFB.utils.cfb_add(cfb, '0Table', table)
const modern = zipSync({
    'word/document.xml': strToU8(
        '<w:document xmlns:w="test" xmlns:m="math"><w:p>1. 分式<m:oMath><m:f><m:num><m:t>1</m:t></m:num><m:den><m:t>2</m:t></m:den></m:f></m:oMath></w:p></w:document>',
    ),
})
await p.locator('input[multiple]').setInputFiles([
    { name: '示例.doc', mimeType: 'application/msword', buffer: CFB.write(cfb, { type: 'buffer' }) },
    { name: '公式.docx', mimeType: 'application/zip', buffer: Buffer.from(modern) },
])
await p.getByText('确认导入 2 题').waitFor()
await p.getByRole('button', { name: '编辑', exact: true }).tap()
assert.equal(await p.getByPlaceholder('题干', { exact: true }).inputValue(), '旧版试题')
assert.equal(await p.getByPlaceholder('参考答案，选择题填字母，留空则自评').inputValue(), 'B')
await p.getByRole('button', { name: '下一题', exact: true }).tap()
await p.getByRole('button', { name: '编辑', exact: true }).tap()
await p.locator('.edit .katex').first().waitFor()
await p.getByRole('button', { name: '确认导入 2 题' }).tap()
await p.getByText('已导入 2 道题目', {exact:true}).waitFor()
await p.getByRole('button', { name: '查看题库', exact: true }).tap()
await p.getByRole('button', { name: '设置', exact: true }).tap()
await p.getByRole('button', { name: '导出备份' }).tap()
console.log(
    '安装包网页资源测试',
    await p.evaluate(() => window.exported.db.questions.map((q) => [q.text, q.answer])),
)
const tap = (name) => p.getByRole('button', { name, exact: true }).tap()
await tap('问题反馈')
await p.locator('.feedbackBody').fill('测试反馈草稿')
await tap('赞赏作者')
await p.locator('.payCodes img').first().waitFor()
await p.waitForTimeout(550)
await p.screenshot({ path: 'preview/sponsor.png' })
for (const [name, file] of [
    ['微信支付', 'wechat'],
    ['支付宝', 'alipay'],
]) {
    await tap('放大' + name + '赞赏码')
    const image = p.locator('dialog .expandedCode')
    await image.evaluate((img) => img.decode())
    const src = await image.getAttribute('src')
    const original = await readFile('sponsor/' + file + '.jpg')
    assert.ok(Buffer.from(src.split(',')[1], 'base64').equals(original))
    await p.getByTitle('关闭', { exact: true }).tap()
}
await tap('问题反馈')
assert.equal(await p.locator('.feedbackBody').inputValue(), '测试反馈草稿')
await p.getByText(/反馈将作为公开 Issue/).waitFor()
await tap('授权 GitHub 发帖')
await p.getByText('TEST-CODE').waitFor()
assert.equal(await p.evaluate(() => window.scope), 'public_repo')
await p.evaluate(() => {
    window.granted = true
})
await p.getByText('@tester', { exact: true }).waitFor()
await tap('公开提交反馈')
await p.locator('.sfModal button[type=button]').click()
assert.equal(await p.evaluate(() => window.issue), undefined)
await p.evaluate(() => {
    window.fail = true
})
await tap('公开提交反馈')
await p.locator('.sfModal .primary').click()
await p.getByText(/草稿已保留/).waitFor()
assert.equal(await p.locator('.feedbackBody').inputValue(), '测试反馈草稿')
await p.evaluate(() => {
    window.fail = false
})
await tap('授权 GitHub 发帖')
await p.getByText('@tester', { exact: true }).waitFor()
await p.screenshot({ path: 'preview/feedback.png' })
await tap('公开提交反馈')
await p.locator('.sfModal .primary').click()
await tap('查看 Issue #725')
assert.equal(await p.evaluate(() => window.opened), 'https://github.com/Tsuki587/StudyFlow/issues/725')
const issue = await p.evaluate(() => window.issue)
assert.equal(issue.method, 'POST')
assert.equal(issue.auth, 'Bearer feedback-fake')
assert.match(issue.body, /^测试反馈草稿\n\nStudyFlow v/)
assert.doesNotMatch(await p.evaluate(() => JSON.stringify([localStorage, sessionStorage])), /feedback-fake/)
console.log('赞赏码原图、授权、取消发布、失败保留草稿和公开 Issue 成功回执通过')
await tap('AI 讲解')
await p.getByLabel('服务商', { exact: true }).selectOption('硅基流动')
await p.getByLabel('API 密钥').fill('first-test-key')
await tap('添加模型')
await p.getByLabel('服务商', { exact: true }).selectOption('DeepSeek')
await p.getByLabel('API 密钥').fill('second-test-key')
await p.getByLabel('助手与讲解', { exact: true }).selectOption({ index: 2 })
await tap('保存服务设置')
await tap('AI 助手')
await p.locator('dialog textarea').fill('测试讲解')
await tap('发送')
await p.getByText('模拟原生回复').waitFor()
assert.deepEqual(await p.evaluate(() => window.sent), [
    'https://api.deepseek.com/chat/completions',
    'POST',
    'Bearer second-test-key',
    'deepseek-flash',
])
await p.getByTitle('关闭', { exact: true }).tap()
await p.getByText('用量与费用 · 1 次').waitFor()
await tap('学习与备份')
await tap('导出备份')
assert.doesNotMatch(
    await p.evaluate(() => JSON.stringify(window.exported)),
    /test-key|api.deepseek.com|api.siliconflow.cn/,
)
console.log('安装包双模型路由、原生桥模拟及备份隔离通过')
await browser.close()
