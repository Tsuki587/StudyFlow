import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'

// 使用两个互不共享本地数据库的浏览器上下文和拦截的 HTTPS 请求，绝不访问真实账号。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
await mkdir('preview', { recursive: true })
let remote
let serial = 0
const button = (page, name) => page.getByRole('button', { name, exact: true }).first().click()
async function device() {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const p = await context.newPage()
    p.setDefaultTimeout(8000)
    p.on('pageerror', (e) => {
        console.error(e)
        process.exitCode = 1
    })
    await p.route('**/*', async (route) => {
        const request = route.request()
        if (request.url() === url) {
            return route.continue()
        }
        if (request.url() === 'https://model.invalid/test') {
            return route.fulfill({ json: { choices: [{ message: { content: '模型回复测试' } }] } })
        }
        if (request.url() !== 'https://dav.invalid/test') {
            return route.abort()
        }
        const tag = '"' + serial + '"'
        if (request.method() === 'PUT') {
            const condition = remote
                ? request.headers()['if-match'] === tag
                : request.headers()['if-none-match'] === '*'
            if (!condition) {
                return route.fulfill({ status: 412 })
            }
            remote = request.postData()
            serial++
            return route.fulfill({ status: 201 })
        }
        return remote
            ? route.fulfill({ body: remote, headers: { etag: tag, 'access-control-expose-headers': 'ETag' } })
            : route.fulfill({ status: 404 })
    })
    await p.goto(url)
    await button(p, '设置')
    await button(p, '个人空间')
    await button(p, 'AI 讲解')
    await p.getByLabel('完整接口地址').fill('https://model.invalid/test')
    await p.getByLabel('模型名称').fill('test')
    await button(p, '保存服务设置')
    await button(p, '多设备同步')
    await p.getByLabel('文件地址').fill('https://dav.invalid/test')
    await button(p, '保存服务设置')
    return p
}
async function add(p, name) {
    await button(p, '我的题库')
    await button(p, '导入题库')
    await p.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).click()
    await p.getByPlaceholder('选择或输入科目').fill(name)
    await p.locator('.importSheet').getByRole('button', { name: '关闭面板', exact: true }).click()
    await p
        .locator('input[multiple]')
        .setInputFiles({
            name: name + '.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('1. ' + name + ' $x^2$ = ?\nA. 1 B. 2\n答案：B'),
        })
    await button(p, '确认导入 1 题')
    await button(p, '查看题库')
    await button(p, '设置')
}
async function sync(p) {
    await button(p, '多设备同步')
    await button(p, '立即同步')
    await p.getByText(/同步完成 · /).waitFor()
    console.log(
        '同步',
        serial,
        JSON.parse(remote).db.subjects.map((x) => x.name),
    )
}
const a = await device()
const b = await device()
await add(a, '科目甲')
await sync(a)
await add(b, '科目乙')
await sync(b)
await sync(a)
await button(a, '我的题库')
await button(a, '列表视图')
await a.locator('h3').filter({ hasText: '科目乙' }).waitFor()
await button(a, '新建文件夹')
await a.locator('.sfModal input').fill('第四学期')
await a.locator('.sfModal .primary').click()
await button(a, '第四学期的操作')
await button(a, '丁香紫')
await button(a, '管理')
await a.locator('dialog select').first().selectOption({ label: '第四学期' })
await button(a, '保存修改')
await button(a, '第四学期')
await button(a, '打印 / PDF')
await a.locator('.printBook .katex').waitFor()
await a.emulateMedia({ media: 'print' })
await a.screenshot({ path: 'preview/print.png' })
await a.pdf({ path: 'preview/print.pdf' })
await a.emulateMedia({ media: 'screen' })
await a.getByTitle('关闭').click()
await button(a, 'AI 助手')
await a.locator('dialog textarea').fill('测试')
await button(a, '发送')
await a.getByText('模型回复测试').waitFor()
await a.getByTitle('关闭').click()
await button(a, '新建练习')
await button(a, '开始练习')
await a.getByLabel('绘图工具').selectOption({ label: '圆形' })
await a.mouse.move(844, 344)
await a.mouse.down()
await a.mouse.move(918, 391, { steps: 5 })
await a.mouse.up()
await button(a, '加页')
await button(a, '上一页')
await a.screenshot({ path: 'preview/tools.png' })
await button(a, '保存并退出')
await button(a, '设置')
await sync(a)
await sync(b)
await button(b, '我的题库')
await b.locator('.folderArt.tone5').filter({ hasText: '1' }).waitFor()
await button(b, '继续刷题')
await b.locator('.pager').filter({ hasText: '1/2' }).waitFor()
await b.screenshot({ path: 'preview/restored.png' })
console.log('跨设备恢复进行中练习和多页草稿成功')
await button(b, '保存并退出')
await button(b, '设置')
await button(a, '学习与备份')
await a.getByLabel('每日目标').fill('23')
await b.getByLabel('每日目标').fill('41')
await sync(a)
await Promise.all([sync(b), b.locator('.sfModal').getByText('云端', {exact:true}).click()])
await button(b, '学习与备份')
await b.getByLabel('每日目标').evaluate((e) => e.value)
console.log('冲突处理完成，云端目标', JSON.parse(remote).db.goal)
await browser.close()
