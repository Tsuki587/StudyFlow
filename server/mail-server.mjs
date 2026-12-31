import { createServer } from 'node:http'
import { randomInt } from 'node:crypto'
import { isIP } from 'node:net'

// 单进程服务。验证码只驻留内存，重启后需重新申请。
const recipient = 'guo.bin.ee@outlook.com'
const types = ['功能异常', '使用建议', '其他问题']
const minute = 60000
const validEmail = (value) =>
    typeof value === 'string' && value.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value)

// send 和 now 可由离线测试提供，生产入口不开放调试验证码或测试收件箱。
export function mailServer({ send, now, proxy }) {
    const codes = new Map()
    const limits = new Map()
    function allow(key, count, duration) {
        const time = now()
        let slot = limits.get(key)
        if (!slot || slot.until <= time) {
            slot = { until: time + duration, used: 0 }
            limits.set(key, slot)
        }
        if (slot.used >= count) return false
        slot.used++
        return true
    }
    function sweep() {
        const time = now()
        for (const [key, entry] of codes) if (entry.until <= time) codes.delete(key)
        for (const [key, slot] of limits) if (slot.until <= time) limits.delete(key)
    }
    async function issue(email, ip) {
        if (
            !allow('send:' + ip, 10, 10 * minute) ||
            !allow('email:' + email, 1, minute) ||
            !allow('daily:' + email, 12, 24 * 60 * minute) ||
            !allow('outgoing', 100, 60 * minute)
        )
            return 429
        const code = String(randomInt(1000000)).padStart(6, '0')
        await send({
            to: [email],
            subject: 'StudyFlow 注册验证码',
            text:
                '你的 StudyFlow 注册验证码是 ' +
                code +
                '，10 分钟内有效，仅限使用一次。如果你没有申请注册，请忽略此邮件。',
        })
        codes.set(email, { code, until: now() + 10 * minute, attempts: 0 })
        return 200
    }
    function verify(email, code, ip) {
        if (!allow('verify:' + ip, 40, 10 * minute)) return 429
        const entry = codes.get(email)
        if (!entry || entry.until <= now()) return 400
        // 在返回成功前同步消费，两个并发请求只能有一个通过。
        if (code === entry.code) {
            codes.delete(email)
            return 200
        }
        if (++entry.attempts >= 5) codes.delete(email)
        return 400
    }
    async function feedback({ type, body, reply, version }, ip) {
        if (
            !types.includes(type) ||
            typeof body !== 'string' ||
            !body.trim() ||
            body.length > 2000 ||
            typeof version !== 'string' ||
            !/^\d+\.\d+\.\d+$/.test(version) ||
            (reply !== '' && !validEmail(reply))
        )
            return 400
        if (!allow('feedback:' + ip, 3, 10 * minute) || !allow('feedback-total', 50, 60 * minute)) return 429
        // 客户端不能更改收件人，正文一律按纯文本发送。
        await send({
            to: [recipient],
            subject: 'StudyFlow · ' + type + ' · v' + version,
            text: body.trim() + (reply ? '\n\n用户填写的回复邮箱：' + reply : ''),
        })
        return 200
    }
    const server = createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
        function finish(status) {
            res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: status === 200 }))
        }
        if (req.method === 'OPTIONS') return res.writeHead(204).end()
        if (req.method !== 'POST' || !['/code', '/verify', '/feedback'].includes(req.url)) return finish(404)
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') return finish(415)
        // 仅在配置为本机反向代理时采用由代理覆盖的请求头。
        const ip = proxy ? req.headers['x-real-ip'] : req.socket.remoteAddress
        if (!isIP(ip)) return finish(400)
        if (!allow('request:' + ip, 90, minute)) return finish(429)
        let data
        try {
            let size = 0
            const chunks = []
            for await (const chunk of req) {
                size += chunk.length
                if (size > 16384) return finish(413)
                chunks.push(chunk)
            }
            data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            if (!data || typeof data !== 'object') return finish(400)
        } catch {
            return finish(400)
        }
        try {
            if (req.url === '/feedback') return finish(await feedback(data, ip))
            if (!validEmail(data.email)) return finish(400)
            const email = data.email.toLowerCase()
            if (req.url === '/verify') return finish(verify(email, data.code, ip))
            finish(await issue(email, ip))
        } catch {
            finish(502)
        }
    })
    const timer = setInterval(sweep, minute)
    timer.unref()
    server.once('close', () => clearInterval(timer))
    return server
}
