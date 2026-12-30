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
await p.locator('.edit .katex').first().waitFor()
await p.getByRole('button', { name: '确认导入 2 题' }).tap()
await p.getByRole('button', { name: '设置', exact: true }).tap()
await p.getByRole('button', { name: '导出备份' }).tap()
console.log(
    '安装包网页资源测试',
    await p.evaluate(() => window.exported.db.questions.map((q) => [q.text, q.answer])),
)
await browser.close()
