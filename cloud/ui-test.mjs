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
    AI_MODEL: 'demo',
}
let user = { id: owner, login: 'Tsuki587' }
async function upstream(url) {
    if (url.endsWith('/device/code'))
        return Response.json({
            device_code: 'internal',
            user_code: 'TEST-1234',
            interval: 0.05,
            expires_in: 60,
        })
    if (url.endsWith('/access_token')) return Response.json({ access_token: 'github' })
    if (url.endsWith('/user')) return Response.json(user)
    return Response.json({ choices: [{ message: { content: '已收到云端问题' } }] })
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
try {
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
    await page.selectOption('#plan', 'month')
    await page.fill('#count', '2')
    await click('生成兑换码')
    await page.locator('#codes').waitFor()
    const code = (await page.inputValue('#codes')).split('\n')[0]
    const download = page.waitForEvent('download')
    await click('下载 Excel')
    const xlsx = await readFile(await (await download).path())
    assert(strFromU8(unzipSync(xlsx)['xl/worksheets/sheet1.xml']).includes(code))
    await snap('admin-cards')
    await click('会员管理')
    await page.locator('td').getByText('永久会员', { exact: true }).waitFor()
    await click('云端 AI')
    await show('助手与讲解')
    await click('退出登录')
    await page.locator('#login').waitFor()
    user = { id: 123456, login: 'student' }
    await page.exposeFunction('memberRequest', proxy)
    await page.addInitScript(() => {
        window.StudyDevice = {
            immersive() {},
            github() {},
            async request(id, url, method, auth, body) {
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
    await click('连接云端 AI')
    await show('云端 AI · 10 次可用')
    await page.getByLabel('兑换码', { exact: true }).fill(code)
    await click('确认兑换')
    await show('云端 AI · 510 次可用')
    await snap('member')
    await page.reload()
    await click('AI 助手')
    await page.getByPlaceholder('输入问题或粘贴课件…').fill('测试')
    await click('发送')
    await show('已收到云端问题')
    await page.getByTitle('关闭', { exact: true }).click()
    await click('个人中心')
    await click('查看权益')
    await show('云端 AI · 509 次可用')
    await click('断开连接')
    await show('连接云端 AI')
    console.log('PASS 管理员登录、制卡、Excel、App 授权、兑换、重启、云端问答、扣次与断开')
} finally {
    await browser.close()
    server.close()
    await sql.close()
}
