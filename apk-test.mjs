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
        compose(subject, body) {
            window.draft = { subject, body }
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
await p.getByPlaceholder('选择或输入科目').fill('测试')
await p.getByText('确认导入 2 题').waitFor()
assert.equal(await p.getByPlaceholder('题干', { exact: true }).inputValue(), '旧版试题')
assert.equal(await p.getByPlaceholder('参考答案，选择题填字母，留空则自评').inputValue(), 'B')
await p.getByRole('button', { name: '下一题', exact: true }).tap()
await p.locator('.edit .katex').first().waitFor()
await p.getByRole('button', { name: '确认导入 2 题' }).tap()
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
await tap('打开邮件应用')
assert.equal(await p.evaluate(() => window.draft.body), '测试反馈草稿')
console.log('两张赞赏码与原文件一致，放大查看与反馈草稿通过')
await browser.close()
