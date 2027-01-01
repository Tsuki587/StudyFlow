import { update } from 'idb-keyval'
import { request } from './network'

export const hosted = 'studyflow-cloud'
export const defaultHost = STUDYFLOW_CLOUD_URL
let current

// 仅跟随本机登录会话，不进入个人资料、题库备份、同步和自配模型列表。
export function restoreCloud(identity) {
    const id = identity?.githubId || identity?.github?.githubId
    current = id && identity.cloud?.id === id ? identity.cloud : null
}

export function connected() {
    return current?.expires > Date.now() ? current : null
}

export async function rememberCloud(identity, value) {
    await update('identity.session', (record) => {
        if (
            !record ||
            record.id !== identity.id ||
            (record.githubId || record.github?.githubId) !== (identity.githubId || identity.github?.githubId)
        )
            throw Error('账号已切换，请重新授权。')
        return { ...record, cloud: value }
    })
    current = value
}

const errors = {
    400: '请检查提交的内容。',
    401: '会员授权已失效，请重新连接。',
    402: '云端 AI 次数不足，请兑换或使用自配模型。',
    403: '请先开通会员，再到个人中心刷新权益。',
    409: '兑换码无效、已过期或已使用。',
    410: '设备码已失效，请重新授权。',
    413: '内容过长，请缩短文本或减少题目。',
    429: '请求频繁或上一笔仍在处理，请稍后重试。',
    503: '云端服务尚未配置完成。',
}

// 原生和网页共用相同的状态码，云端令牌始终只发往登录时确认的 HTTPS 服务。
export async function cloudPost(session, path, payload = {}) {
    const auth = session.token ? 'Bearer ' + session.token : ''
    const res = await request(session.host + '/api/' + path, 'POST', auth, JSON.stringify(payload), '')
    if (res.status === 502)
        throw Error(path === 'ai' ? '模型请求失败或格式错误，本次已退回。' : 'GitHub 授权服务暂不可用。')
    if (res.status === 409 && path === 'ai') throw Error('本次请求已处理，请勿重复发送。')
    if (res.status !== 200) throw Error(errors[res.status] || '云端连接异常，请刷新会员中心核对结果。')
    return JSON.parse(res.text)
}

// 会员离线工具可离线使用三天，最长不超过会员和会话到期时间。AI 每次都由云端实时判权。
export function premium() {
    return connected()?.memberUntil > Date.now()
}

export function cloudAsk(messages, task, count) {
    if (messages.some((m) => Array.isArray(m.content))) throw Error('公式识图请选用支持图片的自配模型。')
    return cloudTask({ messages, task, count })
}

export async function cloudTask(payload) {
    const session = connected()
    if (!session) throw Error('请到个人中心连接云端会员。')
    const request = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
        n.toString(16).padStart(2, '0'),
    ).join('')
    const reply = await cloudPost(session, 'ai', { ...payload, request })
    if (connected()?.token !== session.token) throw Error('账号已切换。')
    return reply.content
}
