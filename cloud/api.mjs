import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { check } from './db.mjs'
import { start, poll, authenticate } from './auth.mjs'
import { dashboard, profile, manage, redeem } from './members.mjs'
import { complete, recover } from './ai.mjs'
import { routing, models } from './models.mjs'
import { plans, tasks } from './plans.mjs'

import { builtIn, quoteDay } from './quotes.mjs'

async function quotes(q) {
    const [row] = await q('SELECT lines, start_day FROM daily_quotes WHERE id=1')
    return row ? { lines: row.lines.split('\n'), start: row.start_day } : builtIn
}

// 所有接口都用 JSON POST，鉴权只认 Bearer，不读取 Cookie 或客户端声明的账号。
async function dispatch(db, env, send, path, auth, data) {
    if (path === '/api/quotes') return quotes(db.q)
    if (path === '/api/auth/start') return start(db, data, env, send)
    if (path === '/api/auth/poll') return poll(db, data, env, send)
    const admin = path.startsWith('/api/admin/')
    const session = await authenticate(db.q, auth, admin)
    const uid = session.uid
    if (admin) {
        const action = path.slice('/api/admin/'.length)
        if (action === 'quotes') {
            const { lines } = data
            check(Array.isArray(lines) && lines.length >= 1 && lines.length <= 100, 400)
            check(lines.every(line => typeof line === 'string' && line.trim() &&
                !/[\r\n]/.test(line) && [...line].length <= 60), 400)
            await db.q(
                'INSERT INTO daily_quotes (id, lines, start_day) VALUES (1,$1,$2) ON CONFLICT (id) DO UPDATE SET lines=$1, start_day=$2',
                lines.map(line => line.trim()).join('\n'), quoteDay(),
            )
            return {}
        }
        if (action === 'overview')
            return { quotes: await quotes(db.q), ...(await dashboard(db.q, data)), ...(await routing(db.q, env)), plans, tasks }
        if (action === 'route') return routing(db.q, env, data)
        return manage(db, action, data)
    }
    if (path === '/api/logout') {
        await db.q('DELETE FROM sessions WHERE digest=$1', session.digest)
        return {}
    }
    if (path === '/api/me') {
        await recover(db, uid)
        return profile(db.q, uid)
    }
    if (path === '/api/redeem') return redeem(db, uid, data)
    if (path === '/api/ai') return complete(db, uid, data, env, send)
    check(false, 404)
}

async function read(req) {
    check(req.headers['content-type']?.split(';')[0] === 'application/json', 415)
    const parts = []
    let size = 0
    for await (const part of req) {
        size += part.length
        check(size <= (req.url === '/api/ai' ? 1800000 : 160000), 413)
        parts.push(part)
    }
    try {
        const data = JSON.parse(Buffer.concat(parts).toString())
        check(data && typeof data === 'object' && !Array.isArray(data), 400)
        return data
    } catch {
        check(false, 400)
    }
}

// FC Web 函数入口。离线 HTML 的 Origin 为 null，Android 通过原生 HTTPS 客户端访问。
export function service(db, env, send) {
    return createServer(async (req, res) => {
        const origin = req.headers.origin
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        try {
            if (req.method === 'GET' && ['/admin', '/admin/'].includes(req.url)) {
                res.setHeader('Content-Type', 'text/html; charset=utf-8')
                res.setHeader('X-Frame-Options', 'DENY')
                return res.end(readFileSync(new URL('./admin.html', import.meta.url)))
            }
            if (origin) {
                check(
                    [
                        'null',
                        'http://127.0.0.1:4173',
                        'https://appassets.androidplatform.net',
                        env.WEB_ORIGIN,
                    ].includes(origin),
                    403,
                )
                res.setHeader('Access-Control-Allow-Origin', origin)
                res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
                res.setHeader('Access-Control-Expose-Headers', 'X-StudyFlow-AI')
                res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
                res.setHeader('Vary', 'Origin')
            }
            if (req.method === 'OPTIONS') return res.writeHead(204).end()
            const configured = Boolean(env.PGHOST && env.PGDATABASE && env.PGUSER && env.PGPASSWORD)
            if (req.method === 'GET' && req.url === '/health') {
                if (configured) {
                    await db.init()
                    await db.q('SELECT 1')
                }
                return res.end(
                    JSON.stringify({
                        database: configured ? 'ok' : 'missing',
                        github: !!env.GITHUB_CLIENT_ID,
                        admin: env.ADMIN_SECRET?.length >= 20,
                        ai: models(env).length > 0,
                    }),
                )
            }
            check(req.method === 'POST', 405)
            check(configured, 503)
            await db.init()
            const data = await read(req)
            const result = await dispatch(db, env, send, req.url, req.headers.authorization, data)
            res.end(JSON.stringify(result))
        } catch (error) {
            const status = error.message === 'StudyFlow' ? error.status : 500
            if (status === 502 && error.reason) res.setHeader('X-StudyFlow-AI', error.reason)
            if (status === 500) console.error('请求失败', error.name, String(error.code || '').slice(0, 20))
            res.writeHead(status).end(JSON.stringify({ status }))
        }
    })
}
