import { check, day, digest, limit, owner, secret } from './db.mjs'
import { grant } from './members.mjs'
import { timingSafeEqual } from 'node:crypto'

// GitHub Device Flow 协议同 App accounts.js。服务端独立发起，客户端看不到 GitHub 令牌。
// https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
async function github(send, url, body, token) {
    const headers = { Accept: 'application/json', 'User-Agent': 'StudyFlow' }
    if (token) headers.Authorization = 'Bearer ' + token
    const reply = await send(url, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body ? new URLSearchParams(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
    })
    check(reply.ok, 502)
    return reply.json()
}

// 管理员二次验证与普通登录分开。普通会话即使属于站长也不能直接管理站点。
export async function start(db, data, env, send) {
    check(env.GITHUB_CLIENT_ID, 503)
    const admin = Number(data.admin === true)
    await limit(db.q, admin ? 'admin-login' : 'login', admin ? 10 : 60)
    if (admin) {
        check(env.ADMIN_SECRET?.length >= 20, 503)
        check(
            timingSafeEqual(
                Buffer.from(digest(String(data.password))),
                Buffer.from(digest(env.ADMIN_SECRET)),
            ),
            403,
        )
    }
    const now = Date.now()
    await db.q('DELETE FROM devices WHERE expires<=$1', now)
    await db.q('DELETE FROM sessions WHERE expires<=$1', now)
    await db.q('DELETE FROM limits WHERE until_ms<=$1', now)
    const device = await github(send, 'https://github.com/login/device/code', {
        client_id: env.GITHUB_CLIENT_ID,
        scope: '',
    })
    check(device.device_code && device.user_code && device.interval > 0 && device.expires_in > 0, 502)
    const handle = secret()
    const delay = device.interval * 1000
    await db.q(
        'INSERT INTO devices VALUES($1,$2,$3,$4,$5,$6)',
        digest(handle),
        device.device_code,
        now + device.expires_in * 1000,
        now + delay,
        delay,
        admin,
    )
    return { handle, code: device.user_code, delay }
}

export async function poll(db, data, env, send) {
    check(typeof data.handle === 'string', 400)
    const key = digest(data.handle)
    const now = Date.now()
    // 多个实例同一时间只能有一个取得本轮轮询权。
    const [device] = await db.q(
        `UPDATE devices SET poll=$2+delay WHERE digest=$1
        AND expires>$2 AND poll<=$2 RETURNING *`,
        key,
        now,
    )
    if (!device) {
        const [pending] = await db.q('SELECT delay FROM devices WHERE digest=$1 AND expires>$2', key, now)
        check(pending, 410)
        return { delay: pending.delay }
    }
    const result = await github(send, 'https://github.com/login/oauth/access_token', {
        client_id: env.GITHUB_CLIENT_ID,
        device_code: device.secret,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    })
    if (result.error === 'authorization_pending') return { delay: device.delay }
    if (result.error === 'slow_down') {
        const delay = device.delay + 5000
        await db.q('UPDATE devices SET delay=$1,poll=$2 WHERE digest=$3', delay, Date.now() + delay, key)
        return { delay }
    }
    await db.q('DELETE FROM devices WHERE digest=$1', key)
    check(result.access_token, 410)
    const user = await github(send, 'https://api.github.com/user', null, result.access_token)
    check(Number.isSafeInteger(user.id) && user.login && (!device.admin || user.id === owner), 403)
    return login(db, user, device.admin, env)
}

// 新人额度只在首次写入账号时发放。改名、换设备和重复登录均不会再送。
async function login(db, user, admin, env) {
    const now = Date.now()
    const token = secret()
    const expires = now + (admin ? day / 12 : 30 * day)
    const quota = Number(env.FREE_CALLS ?? 10)
    check(Number.isSafeInteger(quota) && quota >= 0 && quota <= 100000, 503)
    await db.tx(async (q) => {
        const fresh = await q(
            'INSERT INTO users VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
            user.id,
            user.login,
            now,
        )
        if (!fresh.length) await q('UPDATE users SET login=$1 WHERE id=$2', user.login, user.id)
        if (fresh.length && user.id !== owner && quota)
            await grant(q, user.id, { label: '新人体验', days: 0, quota }, '首次登录')
        await q('INSERT INTO sessions VALUES($1,$2,$3,$4)', digest(token), user.id, expires, admin)
    })
    return { id: user.id, login: user.login, token, expires }
}

export async function authenticate(q, header, admin) {
    check(header?.startsWith('Bearer '), 401)
    const [session] = await q(
        'SELECT * FROM sessions WHERE digest=$1 AND expires>$2',
        digest(header.slice(7)),
        Date.now(),
    )
    check(session, 401)
    check(!admin || (session.admin && session.uid === owner), 403)
    return session
}
