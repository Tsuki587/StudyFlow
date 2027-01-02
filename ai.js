import { configure } from './cloud/qwen-body.mjs'
import { modal } from './feedback.js'
import { hosted, cloudAsk } from './cloud-client'
import { config, request } from './network'
import { randomToken } from './accounts'

// 服务商公开的 Chat Completions 示例，详见 README 的接口文档链接。
// 北京地域使用业务空间专属域名，不让用户把占位符当作实际地址提交。
export const providers = {
    自定义: ['', ''],
    硅基流动: ['https://api.siliconflow.cn/v1/chat/completions', 'Qwen/Qwen3-8B'],
    智谱: ['https://open.bigmodel.cn/api/paas/v4/chat/completions', 'glm-4.7-flash'],
    智谱视觉: ['https://open.bigmodel.cn/api/paas/v4/chat/completions', 'glm-4.6v-flash'],
    DeepSeek: ['https://api.deepseek.com/chat/completions', 'deepseek-flash'],
    阿里云百炼: [
        'https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions',
        'qwen3.7-flash',
    ],
}

// id 与模型名分开，同一服务可以有多个模型或多把密钥。
export function newModel() {
    return {
        id: randomToken(),
        name: '',
        provider: '自定义',
        endpoint: '',
        model: '',
        token: '',
        inputPrice: '',
        outputPrice: '',
    }
}

export function labelOf(p) {
    return p.name || (p.provider === '自定义' ? p.model : p.provider + ' · ' + p.model) || '新模型'
}

// 与 accounts.js 登录及退出时维护的账号一致，游客和已登录账号各用自己的配置。
function storageKey() {
    return 'studyflow.ai.' + (sessionStorage.getItem('study.account') || 'guest')
}

// 旧版单模型在本次会话中仍可用；保存时把模型配置和密钥都保存到当前账号的本机存储。
export function loadAI() {
    const saved = JSON.parse(localStorage.getItem(storageKey()))
    const session = config()
    if (!saved) {
        const profiles = []
        if (session.endpoint || session.model || session.token) {
            const { endpoint, model, token } = session
            profiles.push({ ...newModel(), id: 'original', endpoint, model, token })
        }
        return { profiles, routes: {} }
    }
    for (const p of saved.profiles) {
        const key = saved.keys?.[p.id] || session.keys?.[p.id]
        p.token = key?.endpoint === p.endpoint ? key.token : ''
    }
    return { profiles: saved.profiles, routes: saved.routes }
}

// 按真实发送地址绑定密钥，随账号保存在本机；题库备份/同步不包含这份配置。
export function saveAI({ profiles, routes }) {
    const { dav, user, password, auto } = config()
    const keys = {}
    const models = profiles.map(({ token, ...p }) => {
        if (!p.model.trim() || !/^https:\/\/[^/]+\/.+/.test(p.endpoint))
            throw Error(labelOf(p) + ' 请填写完整的 HTTPS 地址和模型名称。')
        const url = new URL(p.endpoint)
        if (url.username || url.password || url.search || url.hash || p.endpoint.includes('{WorkspaceId}'))
            throw Error(labelOf(p) + ' 请填实际接口地址，勿包含凭证、查询参数或占位符。')
        keys[p.id] = { endpoint: p.endpoint, token: token.trim() }
        return p
    })
    localStorage.setItem(storageKey(), JSON.stringify({ profiles: models, routes, keys }))
    sessionStorage.setItem('study.services', JSON.stringify({ dav, user, password, auto }))
}

// 任务未单独指定时跟随默认项，临时选择只影响当前弹窗。
export function assigned(ai, task) {
    return ai.routes[task] || ai.routes.main || ai.profiles[0]?.id
}

// 只保存次数和服务商返回的 token 数。未返回 usage 的请求不计入成本估算。
export function usageOf(p) {
    return (
        JSON.parse(localStorage.getItem(storageKey() + '.' + p.id)) || {
            calls: 0,
            measured: 0,
            input: 0,
            output: 0,
        }
    )
}

function record(p, usage) {
    const stats = usageOf(p)
    stats.calls++
    if (Number.isFinite(usage?.prompt_tokens) && Number.isFinite(usage?.completion_tokens)) {
        stats.measured++
        stats.last = { input: usage.prompt_tokens, output: usage.completion_tokens }
        stats.input += stats.last.input
        stats.output += stats.last.output
    } else {
        delete stats.last
    }
    localStorage.setItem(storageKey() + '.' + p.id, JSON.stringify(stats))
    window.dispatchEvent(new Event('studyflow:usage'))
}

export function forgetUsage(p) {
    localStorage.removeItem(storageKey() + '.' + p.id)
}

// 每次请求只使用当前模型自己的凭证。自定义的无鉴权服务可以留空。
async function complete(p, messages, task) {
    if (!p?.endpoint || !p.model) throw Error('请先到「设置 → AI 讲解」配置模型。')
    if (!p.token && p.provider !== '自定义')
        throw Error('请先为 ' + labelOf(p) + ' 填写 API 密钥。')
    const auth = p.token ? 'Bearer ' + p.token : ''
    const body = { model: p.model, messages }
    // GLM-4.6V 系列默认开启思考模式；识图转 JSON 不需要深度思考。
    // 按官方文档传入 thinking.type=disabled，响应更快、结构更稳定。
    const image = messages.some(
        (message) =>
            Array.isArray(message.content) && message.content.some((part) => part.type === 'image_url'),
    )
    if (image && /^glm-4\.6v/i.test(p.model)) body.thinking = { type: 'disabled' }
    // 自配 OCR 只发用户选择的单张原题图片。跨页不静默切换到其他收费模型。
    if (p.model === 'qwen-vl-ocr') {
        if (task !== 'formula') throw Error('Qwen-VL-OCR 仅用于题图转公式，请为文字任务选择 Flash。')
        if (messages.at(-1).content.length !== 2) throw Error('这道题包含多张图片，请在题图识别中切换到千问 Flash。')
        configure(body, task)
    } else if (/^qwen3\.(5|7)-flash$/i.test(p.model)) {
        configure(body, task)
    }
    return request(p.endpoint, 'POST', auth, JSON.stringify(body), '')
}

// 收到 429 后由用户决定是否把这一次请求发送给备用服务，授权不延续至下一批。
export async function ask(id, messages, task = 'chat', count = 0) {
    if (id === hosted) return cloudAsk(messages, task, count)
    const owner = storageKey()
    const { profiles, routes } = loadAI()
    let p = profiles.find((m) => m.id === id)
    let reply = await complete(p, messages, task)
    const backup = profiles.find((m) => m.id === routes.backup && m.id !== id)
    if (owner !== storageKey()) throw Error('账号已切换。')
    if (reply.status === 429 && backup) {
        const prompt =
            labelOf(p) +
            ' 已限流。将本次内容改发至 ' +
            labelOf(backup) +
            '（' +
            new URL(backup.endpoint).host +
            '）？可能产生费用，仅限本次。'
        if (!await modal('切换备用模型', prompt, '切换', 'info')) throw Error('已取消切换，未发送到备用模型。')
        p = backup
        reply = await complete(p, messages, task)
    }
    if (reply.status !== 200) throw Error(labelOf(p) + ' 请求失败，状态码 ' + reply.status)
    const data = JSON.parse(reply.text)
    if (owner !== storageKey()) throw Error('账号已切换。')
    record(p, data.usage)
    return data.choices[0].message.content
}
