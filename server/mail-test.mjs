import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mailServer } from './mail-server.mjs'

let time = Date.now()
const messages = []
const server = mailServer({
    now: () => time,
    proxy: false,
    send: async (message) => {
        if (message.to[0] === 'fail@example.org') throw Error('模拟退信')
        messages.push(message)
    },
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
async function post(path, data) {
    const res = await fetch(origin + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    })
    assert.deepEqual(await res.json(), { ok: res.status === 200 })
    return res.status
}
const lastCode = () => messages.at(-1).text.match(/\d{6}/)[0]
const email = 'test@example.org'
const minute = 60000
try {
    assert.equal(await post('/code', { email: 'bad' }), 400)
    assert.equal(await post('/code', { email: 'fail@example.org' }), 502)
    assert.equal(await post('/code', { email }), 200)
    assert.equal(await post('/code', { email }), 429)
    const code = lastCode()
    assert.equal(await post('/verify', { email: 'different@example.org', code }), 400)
    assert.deepEqual(
        (await Promise.all([post('/verify', { email, code }), post('/verify', { email, code })])).sort(),
        [200, 400],
    )
    time += minute
    assert.equal(await post('/code', { email }), 200)
    time += minute * 10
    assert.equal(await post('/verify', { email, code: lastCode() }), 400)
    assert.equal(await post('/code', { email }), 200)
    for (let i = 0; i < 5; i++) assert.equal(await post('/verify', { email, code: 'incorrect' }), 400)
    assert.equal(await post('/verify', { email, code: lastCode() }), 400)
    const feedback = {
        type: '使用建议',
        body: '显示剩余题量',
        reply: email,
        version: '0.4.0',
        to: ['other@example.org'],
    }
    assert.equal(await post('/feedback', { ...feedback, body: 'a'.repeat(2001) }), 400)
    for (let i = 0; i < 3; i++) assert.equal(await post('/feedback', feedback), 200)
    assert.deepEqual(messages.at(-1).to, ['guo.bin.ee@outlook.com'])
    assert.equal(await post('/feedback', feedback), 429)
    console.log('验证码限频、过期、错误次数、单次消费、发信失败和反馈收件人测试通过')
} finally {
    server.close()
}
