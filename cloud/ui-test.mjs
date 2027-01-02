import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { PGlite } from '@electric-sql/pglite'
import { owner, queries, schema } from './db.mjs'
import { service } from './api.mjs'

// 在实际打包页面与服务端之间转发测试请求，仅替换外部 GitHub 和模型服务。
const sql = new PGlite()
await sql.exec(schema)
const db = { q: queries(sql), init: async () => {}, tx: (fn) => sql.transaction((tx) => fn(queries(tx))) }
const env = {
    PGHOST: 'test',
    PGDATABASE: 'test',
    PGUSER: 'test',
    PGPASSWORD: 'test',
    ADMIN_SECRET: randomUUID(),
    GITHUB_CLIENT_ID: 'client',
    AI_URL: 'https://example.org/chat',
    AI_KEY: randomUUID(),
    AI_PRESET: 'glm-free',
}
let user = { id: owner, login: 'Tsuki587' }
async function upstream(url, options) {
    if (url.endsWith('/device/code'))
        return Response.json({
            device_code: 'internal',
            user_code: 'TEST-1234',
            interval: 0.05,
            expires_in: 60,
        })
    if (url.endsWith('/access_token')) return Response.json({ access_token: 'github' })
    if (url.endsWith('/user')) return Response.json(user)
    const prompt = JSON.parse(options.body).messages[0].content
    let content = '已收到云端问题'
    if (prompt.includes('设计 '))
        content = JSON.stringify([
            { type: 4, text: '解释极限的含义', opts: [], answer: '无限趋近', why: '由定义可知' },
        ])
    if (prompt.includes('逐点批改'))
        content = JSON.stringify({ score: 85, feedback: '主要概念正确', suggestion: '补充条件' })
    return Response.json({ choices: [{ message: { content } }] })
}
const server = service(db, env, upstream).listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
page.on('pageerror', (err) => {
    console.error(err)
    process.exitCode = 1
})
page.setDefaultTimeout(6000)
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const show = (text) => page.getByText(text, { exact: true }).first().waitFor()
const visit = (name) => page.goto(pathToFileURL(resolve('dist/' + name + '.html')).href)
const snap = async (name) => {
    await page.waitForTimeout(300)
    await page.screenshot({ path: 'preview/' + name + '.png' })
}
async function proxy(url, body, auth) {
    if (url.endsWith('/health')) {
        assert.equal(auth, '')
        const response = await fetch(base + '/health')
        return {status: response.status, text: await response.text()}
    }
    const r = await fetch(base + new URL(url).pathname, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: auth || '',
            Origin: 'null',
        },
        body,
    })
    return { status: r.status, text: await r.text() }
}
// 用签名包内的管理页面测试 WebView 的 HTTPS 来源、系统另存为桥接和明码导出。
async function testAdminApk(path) {
    const files = unzipSync(await readFile(path))
    assert.deepEqual(Object.keys(files).filter(key => key.startsWith('assets/')), ['assets/StudyFlow-Admin.html'])
    const app = await browser.newPage({ viewport: { width: 390, height: 844 } })
    app.setDefaultTimeout(6000)
    const origin = 'https://appassets.androidplatform.net'
    const url = origin + '/admin.html'
    await app.addInitScript(() => {
        window.StudyAdmin = { exportExcel(name, content) { window.saved = { name, content } } }
    })
    await app.route('**/*', async route => {
        const req = route.request()
        if (req.url() === url) return route.fulfill({
            contentType: 'text/html; charset=utf-8', body: Buffer.from(files['assets/StudyFlow-Admin.html']),
            headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src https:; form-action 'none'" },
        })
        if (!req.url().startsWith('https://studyflow.test/')) return route.abort()
        const reply = await proxy(req.url(),req.postData(),req.headers().authorization || '')
        return route.fulfill({ status: reply.status, body: reply.text, headers: {'Access-Control-Allow-Origin':origin} })
    })
    await app.goto(url)
    await app.screenshot({path:'preview/admin-apk-login.png'})
    if (await app.locator('#editHost').isVisible()) await app.click('#editHost')
    await app.fill('#url','https://studyflow.test')
    await app.click('#check')
    await app.getByText(/FC 已连接/).waitFor()
    await app.fill('#password',env.ADMIN_SECRET)
    await app.getByRole('button', {name:'使用 GitHub 验证身份 →'}).click()
    await app.fill('#count','2')
    await app.click('#form button')
    await app.locator('#codes').waitFor()
    const codes = await app.locator('#codes').inputValue()
    await app.click('#download')
    await app.waitForFunction(() => window.saved)
    const saved = await app.evaluate(() => window.saved)
    assert.match(saved.name,/\.xlsx$/)
    const sheet = strFromU8(unzipSync(Buffer.from(saved.content,'base64'))['xl/worksheets/sheet1.xml'])
    assert.equal(codes.split('\n').length,2)
    for (const code of codes.split('\n')) assert(sheet.includes(code))
    await app.click('#logout')
    await app.locator('#login').waitFor()
    assert.equal(await app.inputValue('#url'), 'https://studyflow.test')
    await app.close()
    console.log('PASS 管理 APK 自带界面、模拟登录、制卡、Excel 桥接、退出及地址记忆')
}

try {
    if (process.argv[2]) await testAdminApk(process.argv[2])
    await page.route('https://studyflow.test/**', async (route) => {
        const r = route.request()
        if (r.method() === 'GET')
            return route.fulfill({
                json: await (await fetch(base + '/health')).json(),
                headers: { 'Access-Control-Allow-Origin': 'null' },
            })
        const result = await proxy(r.url(), r.postData(), r.headers().authorization)
        await route.fulfill({
            status: result.status,
            body: result.text,
            headers: { 'Access-Control-Allow-Origin': 'null' },
        })
    })
    await visit('StudyFlow-Admin')
    await page.fill('#url', 'https://studyflow.test')
    await click('检查部署')
    await show('FC 已连接 · 数据库正常 · GitHub 已填写 · 管理口令 已填写 · AI 已填写')
    await page.fill('#password', env.ADMIN_SECRET)
    await click('使用 GitHub 验证身份 →')
    await page.setViewportSize({ width: 375, height: 812 })
    await page.selectOption('#plan', 'month')
    await page.fill('#count', '2')
    await click('生成兑换码')
    await page.locator('#codes').waitFor()
    const code = (await page.inputValue('#codes')).split('\n')[0]
    const download = page.waitForEvent('download')
    await click('下载 Excel')
    const xlsx = await readFile(await (await download).path())
    assert(strFromU8(unzipSync(xlsx)['xl/worksheets/sheet1.xml']).includes(code))
    await snap('admin-mobile')
    await click('每日语录')
    await page.fill('#lines', '每一次认真思考，都在为明天积蓄力量。\n今天也在进步。')
    await click('发布语录')
    await page.locator('#currentQuote').getByText('每一次认真思考，都在为明天积蓄力量。').waitFor()
    await page.locator('output').waitFor({ state: 'hidden' })
    await snap('admin-quote')
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await click('会员管理')
    await page.locator('td').getByText('永久会员', { exact: true }).waitFor()
    await snap('admin-members')
    await click('开通 / 续期')
    await page.selectOption('#gift', 'extra')
    await click('确认开通')
    await show('操作已保存')
    await click('云端 AI')
    await show('助手与讲解')
    await click('测试云端问答')
    await show('模型已回复 · 已收到云端问题')
    await show('手写批改')
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await snap('admin-glm')
    Object.assign(env,{AI_PRESET:'qwen',QWEN_WORKSPACE:'ws-test',QWEN_KEY:randomUUID()})
    await click('刷新数据')
    await show('每日模型成本')
    await page.locator('#note').getByText(/千问/).waitFor()
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await snap('admin-qwen')
    await click('退出登录')
    await page.locator('#login').waitFor()
    await page.setViewportSize({ width: 1280, height: 800 })
    user = { id: 123456, login: 'student' }
    await page.exposeFunction('memberRequest', proxy)
    await page.addInitScript(() => {
        window.StudyDevice = {
            immersive() {},
            github() {},
            async request(id, url, method, auth, body) {
                if (window.offlineQuotes && url.endsWith('/api/quotes')) {
                    window.studyReply(id, { status: 0 })
                    return
                }
                if (url.startsWith('https://studyflow.test/')) {
                    window.studyReply(id, await window.memberRequest(url, body, auth))
                    return
                }
                const reply = url.endsWith('/device/code')
                    ? { device_code: 'mock', user_code: 'LOCAL', expires_in: 600, interval: 0.05 }
                    : url.endsWith('/access_token')
                      ? { access_token: 'mock-test' }
                      : { id: 123456, login: 'student' }
                window.studyReply(id, { status: 200, text: JSON.stringify(reply) })
            },
        }
    })
    await visit('StudyFlow')
    await click('个人中心')
    await click('登录 / 注册')
    await click('使用 GitHub 登录')
    await page.locator('dialog').waitFor({ state: 'detached' })
    await click('个人中心')
    await click('查看权益')
    await page.getByLabel('会员服务地址').fill('https://studyflow.test')
    await click('检查服务')
    await show('服务在线，已配置 AI。连接后发送问题可验证模型。')
    await click('连接云端 AI')
    await show('云端 AI · 10 次可用')
    await page.getByLabel('兑换码', { exact: true }).fill(code)
    await click('确认兑换')
    await show('云端 AI · 510 次可用')
    await snap('member')
    await page.reload()
    const quote = page.getByText('每一次认真思考，都在为明天积蓄力量。')
    await quote.waitFor()
    await snap('home-quote')
    await page.addInitScript(() => { window.offlineQuotes = true })
    await page.reload()
    await quote.waitFor()
    await click('AI 助手')
    await page.getByPlaceholder('输入问题或粘贴课件…').fill('测试')
    await click('发送')
    await show('已收到云端问题')
    await page.getByTitle('关闭', { exact: true }).click()
    await click('个人中心')
    await click('查看权益')
    await show('云端 AI · 509 次可用')
    await click('我的题库')
    await click('手写笔记')
    await click('新建笔记')
    await page.getByLabel('笔记标题').fill('极限总结')
    const note = page.getByLabel('笔记正文')
    const markdown = '先变形再计算 **要点：**$\\frac{1}{2}$'
    await note.fill(markdown)
    await click('排版预览')
    await page.locator('.notePreview .katex').waitFor()
    await click('继续编辑')
    assert.equal(await note.inputValue(), markdown)
    await note.fill('先变形再计算')
    const box = await page.locator('.noteSheet').boundingBox()
    await page.mouse.move(box.x + 70, box.y + 20)
    await page.mouse.down()
    await page.mouse.move(box.x + 150, box.y + 90, { steps: 8 })
    await page.mouse.up()
    await click('隐藏讲解自测')
    await click('显示讲解')
    await snap('notebook')
    await page.reload()
    await click('我的题库')
    await click('手写笔记')
    await show('极限总结')
    await show('先变形再计算 · 1 笔')
    await page.getByTitle('关闭', { exact: true }).click()
    await click('导入题库')
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).click()
    await page.getByPlaceholder('选择或输入科目').fill('高等数学')
    await page.locator('.importSheet').getByRole('button', { name: '关闭面板', exact: true }).click()
    await page.locator('.aiStatusMain').getByText('AI 剩余 509 次', { exact: true }).waitFor()
    await click('AI 出题')
    await page.getByLabel('出题知识点').fill('极限')
    await page.getByLabel('生成题型').selectOption('4')
    await page.getByLabel('生成数量').selectOption('1')
    await click('一键生成并预览')
    const prompt = await page.locator('.sfModal').innerText()
    assert.match(prompt, /当前剩余额度：509 次/)
    assert.match(prompt, /预计额度：1 次云端请求/)
    await page.locator('.sfModal').getByRole('button', { name: '确认生成', exact: true }).click()
    await click('确认导入 1 题')
    await click('查看题库')
    await click('智能期末冲刺')
    const future = new Date(Date.now() + 86400000 * 5)
    await page.getByLabel('冲刺考试日期').fill(future.toISOString().slice(0, 10))
    assert(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    await snap('sprint')
    await click('开始今日冲刺')
    await page.getByPlaceholder('输入答案或在草稿区手写作答').fill('无限趋近')
    const draft = await page.locator('.paper canvas').first().boundingBox()
    await page.mouse.move(draft.x + 60, draft.y + 40)
    await page.mouse.down()
    await page.mouse.move(draft.x + 140, draft.y + 120, { steps: 10 })
    await page.mouse.up()
    await click('查看答案')
    await page.getByText('AI 主观题批改 · 会员', { exact: true }).click()
    await page.getByLabel('选择批改草稿').selectOption('0')
    await page.getByAltText('待发送的手写答案').waitFor()
    await click('提交 AI 批改')
    await show('建议得分 85 / 100')
    await snap('assessment')
    await click('采纳建议分数')
    await show('回答正确')
    await page.getByTitle('保存并退出').click()
    await click('个人中心')
    await click('查看权益')
    await show('云端 AI · 507 次可用')
    await click('断开连接')
    await show('连接云端 AI')
    await click('我的题库')
    await click('手写笔记')
    await page.getByText('极限总结', { exact: true }).click()
    assert(await page.getByLabel('笔记正文').evaluate((el) => el.readOnly))
    await page.getByTitle('关闭', { exact: true }).click()
    await click('智能期末冲刺')
    await page.getByText(/会员专享 · 请在/).waitFor()
    console.log('PASS 管理员登录、制卡、Excel、App 授权、兑换、重启、云端问答、扣次与断开')
} catch (e) {
    await snap('cloud-error')
    throw e
} finally {
    await browser.close()
    server.close()
    await sql.close()
}
