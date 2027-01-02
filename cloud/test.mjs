import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { owner, queries, schema, day } from './db.mjs'
import { requestQwen, qwenModels, rates } from './qwen.mjs'
import { service } from './api.mjs'

// 使用真正的 PostgreSQL WASM 引擎执行建表与事务。只有外部网络服务使用模拟响应。
const sql = new PGlite()
await sql.exec(schema)
const db = { q: queries(sql), init: async () => {}, tx: (fn) => sql.transaction((tx) => fn(queries(tx))) }
const aiKey = randomUUID()
const env = {
    PGHOST: 'test',
    PGDATABASE: 'test',
    PGUSER: 'test',
    PGPASSWORD: 'test',
    ADMIN_SECRET: randomUUID(),
    GITHUB_CLIENT_ID: 'client',
    AI_URL: 'https://example.org/chat',
    AI_KEY: aiKey,
    AI_MODEL: 'demo',
    AI_EXTRA: JSON.stringify([{ name: 'glm-4.6v-flash', url: 'https://example.org/chat', key: aiKey }]),
    INPUT_PRICE: '2',
    OUTPUT_PRICE: '4',
    FREE_CALLS: '1',
}
let user
let answer = '正确'
let count = 0
let last
const attempts = []
const statuses = []
async function upstream(url, options) {
    if (url.endsWith('/device/code'))
        return Response.json({ device_code: 'internal', user_code: 'TEST', interval: 0.001, expires_in: 60 })
    if (url.endsWith('/access_token')) return Response.json({ access_token: 'github' })
    if (url.endsWith('/user')) return Response.json(user)
    if (env.AI_PRESET === 'qwen') {
        assert.equal(url, 'https://ws-test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions')
        assert.equal(options.headers.Authorization, 'Bearer ' + env.QWEN_KEY)
        last = JSON.parse(options.body)
        attempts.push(last.model)
        const status = statuses.shift()
        if (status) return new Response(null, { status })
        return Response.json({
            choices: [{ message: { content: answer } }],
            usage: { prompt_tokens: 100, completion_tokens: 10 },
        })
    }
    assert.equal(url, env.AI_PRESET ? 'https://open.bigmodel.cn/api/paas/v4/chat/completions' : env.AI_URL)
    assert.equal(options.headers.Authorization, 'Bearer ' + env.AI_KEY)
    const body = JSON.parse(options.body)
    last = body
    const image = body.messages.some(
        (message) =>
            Array.isArray(message.content) && message.content.some((part) => part.type === 'image_url'),
    )
    assert.equal(body.thinking?.type, body.model === 'demo' ? undefined : 'disabled')
    if (env.AI_PRESET) assert.equal(image, body.model === 'glm-4.6v-flash')
    count++
    await sleep(40)
    if (answer === 'fail') throw Error(env.AI_KEY)
    if (typeof answer === 'number') return Response.json({ message: env.AI_KEY }, { status: answer })
    return Response.json({
        choices: [{ message: { content: answer } }],
        usage: { prompt_tokens: 100, completion_tokens: 10 },
    })
}
const server = service(db, env, upstream).listen(0, '127.0.0.1')
await once(server, 'listening')
const host = 'http://127.0.0.1:' + server.address().port
async function call(path, token, data = {}, status = 200, origin = 'null') {
    const res = await fetch(host + '/api/' + path, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(data),
    })
    const text = await res.text()
    assert.equal(res.status, status, path + ' ' + text.slice(0, 100))
    assert(!text.includes(env.AI_KEY) && !text.includes(env.ADMIN_SECRET) && !text.includes('internal'))
    return JSON.parse(text)
}
async function login(id, admin = false, status = 200) {
    user = { id, login: id === owner ? 'Tsuki587' : 'student' + id }
    const { handle } = await call('auth/start', '', { admin, password: env.ADMIN_SECRET })
    await sleep(5)
    return (await call('auth/poll', '', { handle }, status)).token
}
try {
    assert.equal((await (await fetch(host + '/health')).json()).database, 'ok')
    await call('auth/start', '', { admin: true, password: 'wrong' }, 403)
    await login(7, true, 403)
    const admin = await login(owner, true)
    const member = await login(7)
    const other = await login(8)
    await call('admin/overview', member, {}, 403)
    const { todayQuote } = await import('./quotes.mjs')
    const lines = ['第一天', '第二天']
    assert.deepEqual([5,6,7].map(d => todayQuote({ lines, start: 5 }, d)), [...lines, lines[0]])
    await call('admin/quotes', member, { lines }, 403)
    for (const invalid of [[], [' '], ['长'.repeat(61)], Array(101).fill('多')])
        await call('admin/quotes', admin, { lines: invalid }, 400)
    await call('admin/quotes', admin, { lines })
    assert.deepEqual((await call('quotes', '')).lines, lines)
    await call('admin/overview', await login(owner), {}, 403)
    await call('admin/overview', admin, {}, 403, 'https://example.org')
    await call('me', 'garbage', {}, 401)
    await call('admin/route', admin, { task: 'chat', model: 'bad' }, 400)
    await call('admin/route', admin, { task: 'chat', model: 'demo' })
    await call('admin/route', admin, { task: 'grade', model: 'glm-4.6v-flash' })
    const ai = () => ({ request: randomUUID(), messages: [{ role: 'user', content: '测试' }], task: 'chat' })
    const me = () => call('me', member)
    answer = 'fail'
    await call('ai', member, ai(), 502)
    answer = '[]'
    await call('ai', member, { ...ai(), task: 'recognize', count: 2 }, 502)
    assert.equal((await me()).balance, 1)
    answer = '正确'
    const msg = ai()
    const first = call('ai', member, msg)
    await sleep(15)
    await call('ai', member, ai(), 429)
    assert.equal((await first).content, answer)
    await call('ai', member, msg, 409)
    await call('ai', member, ai(), 402)
    assert.equal(count, 3)
    const bank = () => ({ ...ai(), task: 'bank', source: '函数极限', count: 1, kind: 0, difficulty: '标准' })
    const grade = () => ({ ...ai(), task: 'grade', source: '解法与作答' })
    await call('ai', other, bank(), 403)
    const second = await login(7)
    assert.equal((await call('me', second)).balance, 0)
    const batch = await call('admin/issue', admin, { plan: 'month', valid: 30, count: 4 })
    const [code, unused, expired] = batch.codes
    await call('redeem', member, { code })
    await call('redeem', other, { code }, 409)
    assert.equal((await call('me', second)).balance, 500)
    answer = '[{"text":"缺少答案"}]'
    await call('ai', member, bank(), 502)
    answer = '{"score":150,"feedback":"越界","suggestion":"无"}'
    await call('ai', member, grade(), 502)
    assert.equal((await me()).balance, 500)
    answer = '正确'
    await call('admin/void', admin, { id: 1 }, 409)
    await call('admin/void', admin, { id: 2 })
    await call('redeem', member, { code: unused }, 409)
    await db.q('UPDATE codes SET deadline=0 WHERE id=3')
    await call('redeem', other, { code: expired }, 409)
    const race = await Promise.all(
        [member, other].map((token) =>
            fetch(host + '/api/redeem', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
                body: JSON.stringify({ code: batch.codes[3] }),
            }),
        ),
    )
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
    const old = await me()
    await call('admin/grant', admin, { id: 7, plan: 'year' })
    assert.equal((await me()).expiry, old.expiry + 365 * day)
    assert.equal((await me()).balance, 500)
    await call('admin/grant', admin, { id: 7, plan: 'extra' })
    await call('admin/cancel', admin, { id: 7 })
    assert.equal((await me()).balance, 500)
    await call('admin/grant', admin, { id: 7, plan: 'permanent' })
    assert((await me()).permanent)
    await call('admin/grant', admin, { id: 7, plan: 'year' })
    const annual = await me()
    assert.equal(annual.balance, 1300)
    assert.equal(annual.next.total, 800)
    await call('admin/grant', admin, { id: 7, plan: 'custom', days: 0, quota: 9 })
    await call('ai', member, ai())
    await db.q(
        "UPDATE calls SET state='pending',created=0 WHERE uid=7 AND state='success' AND credit IN (SELECT id FROM credits WHERE total=800)",
    )
    assert.equal((await me()).balance, 1309)
    answer = '[{"text":"2+2","type":0,"opts":["3","4"],"answer":"B","why":"加法"}]'
    assert.equal((await call('ai', member, bank())).content[0].answer, 'B')
    answer = '{"score":75,"feedback":"思路正确","suggestion":"写出定义"}'
    assert.equal((await call('ai', member, grade())).content.score, 75)
    assert.equal((await me()).balance, 1307)
    const summary = await call('admin/overview', admin)
    assert.equal(summary.totals.redeemed, 2)
    assert(!JSON.stringify(summary).includes(code))
    assert(summary.stats.some((r) => r.cost > 0))
    answer = '{"score":88,"feedback":"步骤正确","suggestion":"补充常数"}'
    const imageGrade = await call('ai', member, {
        ...grade(),
        picture: 'data:image/jpeg;base64,/9j/AA==',
    })
    assert.equal(imageGrade.content.score, 88)
    // 模拟从旧单模型配置切换到智谱预设。旧 grade 选择不能让纯文字流入视觉模型。
    env.AI_PRESET = 'glm-free'
    delete env.AI_URL
    delete env.AI_MODEL
    assert.equal((await (await fetch(host + '/health')).json()).ai, true)
    const config = await call('admin/overview', admin)
    assert.equal(config.routes.grade, 'glm-4.7-flash')
    assert.equal(config.routes.handwriting, 'glm-4.6v-flash')
    assert.equal(config.routes.recognize, 'glm-4.5-flash')
    await call('admin/route', admin, { task: 'chat', model: 'glm-4.6v-flash' }, 400)
    await call('admin/route', admin, { task: 'formula', model: 'glm-4.7-flash' }, 400)
    await call('ai', admin, grade())
    assert.equal(last.model, 'glm-4.7-flash')
    const picture = 'data:image/jpeg;base64,/9j/AA=='
    await call('ai', admin, { ...grade(), picture })
    assert.equal(last.model, 'glm-4.6v-flash')
    assert.equal(last.messages.at(-1).content[0].image_url.url, '/9j/AA==')
    assert.equal(last.messages.at(-1).content.at(-1).text, '解法与作答')
    answer = '[{"id":1,"text":"加法","type":0,"opts":["3","4"],"answer":"B","why":"加法"}]'
    await call('ai', admin, bank())
    assert.equal(last.model, 'glm-4.7-flash')
    for (const task of ['generate', 'recognize']) {
        await call('ai', admin, { ...ai(), task, count: 1 })
        assert.equal(last.model, config.routes[task])
    }
    const formula = () => ({ task: 'formula', request: randomUUID(), images: [picture], type: 0, options: 2 })
    await call('ai', admin, { ...formula(), images: ['https://example.org/image'] }, 400)
    const before = (await me()).balance
    answer = '{"type":0,"text":"题目","opts":["1"]}'
    await call('ai', member, formula(), 502)
    assert.equal((await me()).balance, before)
    answer = JSON.stringify({ type: 0, text: '题目', opts: ['1', '2'], answer: 'A' })
    assert.deepEqual((await call('ai', member, formula())).content, {
        type: 0,
        text: '题目',
        opts: ['1', '2'],
        ai: true,
    })
    assert.equal(last.model, 'glm-4.6v-flash')
    assert.equal((await me()).balance, before - 1)
    answer = '测试成功'
    await call('ai', admin, ai())
    assert.equal(last.model, 'glm-4.7-flash')
    await call('admin/route', admin, { task: 'chat', model: 'glm-4.5-flash' })
    await call('ai', admin, ai())
    assert.equal(last.model, 'glm-4.5-flash')
    for (const [status, reason] of [
        [401, 'auth'],
        [429, 'limit'],
        [504, 'timeout'],
    ]) {
        answer = status
        const reply = await fetch(host + '/api/ai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + admin },
            body: JSON.stringify(ai()),
        })
        assert.equal(reply.status, 502)
        assert.equal(reply.headers.get('X-StudyFlow-AI'), reason)
        assert(!(await reply.text()).includes(aiKey))
    }
    console.log('PASS 智谱三模型、旧分配迁移、图文分流、题图退款与错误分类')
    env.AI_PRESET = 'qwen'
    env.QWEN_WORKSPACE = 'ws-test'
    assert.equal((await (await fetch(host + '/health')).json()).ai, false)
    env.QWEN_KEY = randomUUID()
    const qwen = await call('admin/overview', admin)
    assert(!JSON.stringify(qwen).includes(env.QWEN_KEY))
    assert.equal(qwen.routes.chat, 'qwen3.7-flash')
    assert.equal(qwen.routes.formula, 'qwen-vl-ocr')
    await call('admin/route', admin, { task: 'grade', model: 'qwen-vl-ocr' }, 400)
    await db.q("DELETE FROM limits WHERE key LIKE 'ai:%'")
    const balance = (await me()).balance
    answer = '收到'
    statuses.push(429,429)
    const chat = ai()
    await call('ai', member, chat)
    assert.deepEqual(attempts, ['qwen3.7-flash','qwen3.7-flash','qwen3.5-flash'])
    assert.equal(last.enable_thinking, false)
    const [bill] = await db.q('SELECT model,cost FROM calls WHERE request=$1', chat.request)
    assert.equal(bill.model, 'qwen3.5-flash')
    assert.equal(bill.cost, 0.00004)
    assert.equal((await me()).balance, balance - 1)
    statuses.push(503,503)
    await call('ai', member, ai(), 502)
    assert.equal((await me()).balance, balance - 1)
    answer = '{"score":75,"feedback":"思路正确","suggestion":"写出定义"}'
    await call('ai', member, { ...grade(), picture })
    assert.equal(last.enable_thinking,true)
    assert.equal(last.model,'qwen3.7-flash')
    answer = '{"type":0,"text":"题目","opts":["1","2"]}'
    await call('ai', member, formula())
    assert.equal(last.model,'qwen-vl-ocr')
    assert.equal(last.messages[0].content[0].image_url.url,picture)
    assert.equal(last.enable_thinking,undefined)
    await call('ai', member, {...formula(),images:[picture,picture]})
    assert.equal(last.model,'qwen3.7-flash')
    assert.equal(last.enable_thinking,false)
    assert.equal(last.messages.at(-1).content.length,3)
    assert((await call('admin/overview',admin)).daily[0].cost > 0)
    const [primary] = qwenModels(env)
    assert.equal(rates(primary, 32769).output, 2.4)
    assert.equal(rates(primary, 262145).input, 1.2)
    let active = 0
    let peak = 0
    const order = []
    await Promise.all(Array.from({length: 9}, (_, i) => requestQwen(env, primary, ai(), async () => {
        order.push(i)
        peak = Math.max(peak, ++active)
        await sleep(15)
        active--
        return new Response(null)
    })))
    assert.equal(peak, 4)
    assert.deepEqual(order, [0,1,2,3,4,5,6,7,8])
    console.log('PASS 每实例 4 并发、队列顺序与阶梯计价')
    console.log('PASS 千问路由、OCR、手写、跨页、429 重试、备用模型计价与失败退款')
    await call('logout', member)
    await call('me', member, {}, 401)
    await db.q('UPDATE sessions SET expires=0')
    await call('me', second, {}, 401)
    console.log('PASS PostgreSQL · GitHub 身份、后台权限、跨设备、并发兑换、续期、撤销、AI 扣次与退款')
} finally {
    server.close()
    await sql.close()
}
