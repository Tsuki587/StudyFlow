import { get, set, del, update } from 'idb-keyval'
import { request } from './network'
import { mail } from './mail'
import { loadSpace, store } from './store'

const sessionKey = 'identity.session'
const profileKey = (id) => 'identity.profile.' + id
const lifetime = 30 * 86400000 // 本机保持登录三十天，会员期限和登录期限分开。
export const clientId = GITHUB_CLIENT_ID
const localKey = (email) => 'identity.email.' + email.trim().toLowerCase()
let sessionListener = null

export function setSessionListener(fn) {
    sessionListener = fn
}

function randomToken() {
    return typeof crypto?.randomUUID === 'function'
        ? crypto.randomUUID()
        : Date.now() + '-' + Math.random().toString(36).slice(2)
}

export function refreshSession() {
    try {
        localStorage.setItem('studyflow.loginChange', randomToken())
    } catch {
        // 忽略存储限制，仍继续切换当前窗口的会话状态。
    }
    if (sessionListener) {
        return sessionListener()
    }
    location.reload()
}

// 使用 Web Crypto 的 PBKDF2 作为本机口令校验。账号记录不进入学习备份。
async function derive(password, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
        'deriveBits',
    ])
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
        key,
        256,
    )
    return new Uint8Array(bits)
}

async function verifier(password) {
    if (password.length < 8) {
        throw Error('请设置至少 8 位的本机密码。')
    }
    const salt = crypto.getRandomValues(new Uint8Array(16))
    return { salt, digest: await derive(password, salt), fails: 0, until: 0 }
}

// 登录名与会员身份分开存放。即使本地昵称与站主相同也只有体验权限。
async function registrationAddress(email) {
    const address = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
        throw Error('请输入完整邮箱。')
    }
    if (await get(localKey(address))) throw Error('此邮箱在本机已有账号，请直接登录。')
    return address
}

export async function sendCode(email) {
    const address = await registrationAddress(email)
    await mail('code', { email: address })
    return address
}

export async function register(email, password, code) {
    const address = await registrationAddress(email)
    const credentials = await verifier(password)
    await mail('verify', { email: address, code })
    const record = {
        ...credentials,
        verifiedAt: Date.now(),
        id: 'local-' + crypto.randomUUID(),
        provider: 'local',
        address,
    }
    await update(localKey(address), (current) => {
        if (current) {
            throw Error('此邮箱在本机已有账号，请直接登录。')
        }
        return record
    })
    return { id: record.id, provider: 'local', address }
}

export async function authenticate(email, password, replacement) {
    const key = localKey(email)
    const record = await get(key)
    if (!record) {
        throw Error('本机没有这个账号，请先注册。')
    }
    if (record.until > Date.now()) {
        throw Error('连续输错 5 次，请在一分钟后重试。')
    }
    const supplied = await derive(password, record.salt)
    let difference = 0
    supplied.forEach((x, i) => {
        difference |= x ^ record.digest[i]
    })
    if (difference) {
        record.fails++
        if (record.fails === 5) {
            record.until = Date.now() + 60000
            record.fails = 0
        }
        await set(key, record)
        throw Error('本机密码错误，请重新输入。')
    }
    const changed = replacement === undefined ? { fails: 0, until: 0 } : await verifier(replacement)
    await set(key, { ...record, ...changed })
    return {
        id: record.id,
        provider: record.provider,
        address: record.address,
        ...(record.github ? { github: record.github } : {}),
    }
}

export async function bindGithub(identity, gh) {
    if (identity?.provider !== 'local' || !identity.address) {
        throw Error('当前账号不支持绑定 GitHub。')
    }
    if (gh?.provider !== 'github' || !Number.isSafeInteger(gh.githubId) || !gh.login) {
        throw Error('无法确认 GitHub 身份。')
    }
    const github = { githubId: gh.githubId, login: gh.login, boundAt: Date.now() }
    const key = localKey(identity.address)
    await update(key, (current) => {
        if (!current || current.id !== identity.id) {
            throw Error('本机账号不存在，请重新登录。')
        }
        return { ...current, github }
    })
    const currentSession = await get(sessionKey)
    if (currentSession && currentSession.id === identity.id) {
        await set(sessionKey, { ...currentSession, github })
    }
    await refreshSession()
}

export async function unbindGithub(identity) {
    if (identity?.provider !== 'local' || !identity.address) {
        return
    }
    const key = localKey(identity.address)
    await update(key, (current) => {
        if (!current || current.id !== identity.id) return current
        const next = { ...current }
        delete next.github
        return next
    })
    const currentSession = await get(sessionKey)
    if (currentSession && currentSession.id === identity.id) {
        const next = { ...currentSession }
        delete next.github
        await set(sessionKey, next)
    }
    await refreshSession()
}

// 已注册 OAuth App 使用 GitHub Device Flow，只申请公开身份，不持久化访问令牌。
// 接口和轮询协议 https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
async function github(path, payload, token) {
    const host = token ? 'https://api.github.com' : 'https://github.com'
    const response = await request(
        host + path,
        token ? 'GET' : 'POST',
        token ? 'Bearer ' + token : '',
        token ? '' : new URLSearchParams(payload).toString(),
        '',
    )
    if (response.status !== 200) {
        throw Error('无法连接 GitHub，请检查网络和应用 Client ID。')
    }
    return JSON.parse(response.text)
}

export async function githubLogin(client, notify, signal) {
    if (!/^[A-Za-z0-9_-]{10,48}$/.test(client)) {
        throw Error('请先填写公开的 OAuth Client ID。')
    }
    const device = await github('/login/device/code', { client_id: client, scope: '' })
    if (!device.user_code) {
        throw Error('请确认 Client ID 正确且已启用 Device Flow。')
    }
    const expires = Date.now() + device.expires_in * 1000
    let interval = device.interval * 1000
    signal.throwIfAborted()
    notify(device.user_code)
    while (Date.now() < expires) {
        const nextPoll = Date.now() + interval
        await new Promise((resolve) => {
            let timer
            function wake() {
                clearTimeout(timer)
                if (!signal.aborted && Date.now() < nextPoll) {
                    timer = setTimeout(wake, nextPoll - Date.now())
                    return
                }
                document.removeEventListener('visibilitychange', wake)
                window.removeEventListener('focus', wake)
                window.removeEventListener('studyflow:github-check', wake)
                signal.removeEventListener('abort', wake)
                resolve()
            }
            document.addEventListener('visibilitychange', wake)
            window.addEventListener('focus', wake)
            window.addEventListener('studyflow:github-check', wake)
            signal.addEventListener('abort', wake)
            wake()
        })
        signal.throwIfAborted()
        if (Date.now() >= expires) break
        const response = await github('/login/oauth/access_token', {
            client_id: client,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            device_code: device.device_code,
        })
        if (response.error === 'authorization_pending') {
            continue
        }
        if (response.error === 'slow_down') {
            interval = Math.max(interval + 5000, (response.interval || 0) * 1000)
            continue
        }
        if (response.error === 'access_denied') throw Error('GitHub 授权已被拒绝，请重新发起并点击确认授权。')
        if (response.error === 'expired_token') break
        if (!response.access_token) {
            throw Error('授权已取消或失效，请重新登录。')
        }
        const user = await github('/user', null, response.access_token)
        signal.throwIfAborted()
        if (!Number.isSafeInteger(user.id) || !user.login) {
            throw Error('无法确认 GitHub 身份。')
        }
        return { id: 'github-' + user.id, provider: 'github', githubId: user.id, login: user.login }
    }
    throw Error('设备码已过期，请重新登录。')
}

export function spaceName(identity, space) {
    return identity ? identity.id + '.' + space : space
}

export async function session() {
    const current = await get(sessionKey)
    if (sessionStorage.getItem('study.account') !== (current?.id || '')) {
        sessionStorage.removeItem('study.services')
        sessionStorage.setItem('study.account', current?.id || '')
    }
    if (!current) {
        return null
    }
    if (Date.now() >= current.expires) {
        await del(sessionKey)
        sessionStorage.removeItem('study.services')
        return null
    }
    return current
}

// 仅在第一次登录时提供复制选择，避免自动把旧版学习资料分配给任意注册者。
export async function enter(identity) {
    const key = profileKey(identity.id)
    if (!(await get(key))) {
        const nickname = identity.login || identity.address.split('@')[0]
        const old = await loadSpace('user')
        if (
            (old.questions.length || old.subjects.length) &&
            confirm('首次登录，是否把本机游客空间的个人题库和学习记录复制到此账号？原记录会保留。')
        ) {
            await store(spaceName(identity, 'user'), old)
        }
        await set(key, { nickname, created: Date.now() })
    }
    await set(sessionKey, { ...identity, expires: Date.now() + lifetime })
    sessionStorage.removeItem('study.services')
    sessionStorage.setItem('study.account', identity.id)
    await refreshSession()
}

export async function signOut() {
    await del(sessionKey)
    sessionStorage.removeItem('study.services')
    sessionStorage.removeItem('study.account')
    await refreshSession()
}

export async function loadProfile(identity) {
    return (await get(profileKey(identity?.id || 'guest'))) || { nickname: '学习者' }
}
export function saveProfile(identity, profile) {
    return set(profileKey(identity?.id || 'guest'), profile)
}
