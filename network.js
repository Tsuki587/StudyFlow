import { get, set } from 'idb-keyval'
import { newData, day } from './model'
import { preserve, valid } from './store'

// 个人服务设置只留在当前会话，不写入题库、日志、导出文件或同步内容。
export function config() {
    return (
        JSON.parse(sessionStorage.getItem('study.services')) || {
            endpoint: '',
            model: '',
            token: '',
            dav: '',
            user: '',
            password: '',
            auto: false,
        }
    )
}
const pending = new Map()
let sequence = Math.floor(Math.random() * 1000000000)
globalThis.studyReply = (id, result) => {
    pending.get(id)?.(result)
    pending.delete(id)
}

// 网页使用 fetch，Android 使用系统 HTTPS 客户端，二者都禁止重定向。
export async function request(url, method, auth, body, tag) {
    const dest = new URL(url)
    if (dest.protocol !== 'https:' || dest.username || dest.password) {
        throw Error('请提供 HTTPS 服务地址。')
    }
    if (globalThis.StudyDevice) {
        return new Promise((resolve) => {
            const id = ++sequence
            const timer = setTimeout(() => {
                pending.delete(id)
                resolve({ status: 0 })
            }, 110000)
            pending.set(id, (result) => {
                clearTimeout(timer)
                resolve(result)
            })
            globalThis.StudyDevice.request(id, dest.href, method, auth, body, tag)
        })
    }
    const headers = auth ? { Authorization: auth } : {}
    const deviceFlow = dest.origin === 'https://github.com' && !auth && method === 'POST'
    if (deviceFlow) {
        headers.Accept = 'application/json'
    }
    if (body) {
        headers['Content-Type'] = deviceFlow ? 'application/x-www-form-urlencoded' : 'application/json'
    }
    if (tag) {
        headers[tag === '*' ? 'If-None-Match' : 'If-Match'] = tag
    }
    const response = await fetch(deviceFlow ? dest.pathname : dest, {
        method,
        headers,
        body: body || undefined,
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
    })
    return { status: response.status, text: await response.text(), tag: response.headers.get('ETag') }
}
export async function ask(messages) {
    const { token, model, endpoint } = config()
    if (!endpoint || !model) {
        throw Error('请先在设置中填写接口地址和模型名称。')
    }
    const reply = await request(endpoint, 'POST', 'Bearer ' + token, JSON.stringify({ model, messages }), '')
    if (reply.status !== 200) {
        throw Error('模型请求失败，状态码 ' + reply.status)
    }
    return JSON.parse(reply.text).choices[0].message.content
}

// 以最后成功同步的数据为共同基线。独立增加的题和作答并集保留，
// 同一条记录双端修改时，先保留两份快照，再由用户决定冲突项的取舍。
export function merge(base, local, remote, preferRemote) {
    const out = newData()
    const conflicts = []
    function choose(key, a, b, c) {
        if (JSON.stringify(a) === JSON.stringify(b)) {
            return c
        }
        if (JSON.stringify(a) === JSON.stringify(c) || JSON.stringify(b) === JSON.stringify(c)) {
            return b
        }
        conflicts.push(key)
        return preferRemote ? c : b
    }
    for (const key of ['subjects', 'questions', 'logs', 'runs', 'stars', 'unsure', 'folders']) {
        function index(data) {
            return new Map(
                (data[key] || []).map((x) => [key === 'logs' ? x.run + '-' + x.id : (x.id ?? x), x]),
            )
        }
        const [a, b, c] = [base, local, remote].map(index)
        const ids = new Set([...c.keys(), ...b.keys()])
        out[key] = []
        for (const id of ids) {
            const value = choose(key, a.get(id), b.get(id), c.get(id))
            if (value !== undefined) {
                out[key].push(value)
            }
        }
    }
    out.goal = choose('goal', base.goal, local.goal, remote.goal)
    out.logs.sort((a, b) => a.time - b.time)
    out.runs.sort((a, b) => b.id - a.id)
    return { out, conflicts }
}
export async function sync(db, manual, unchanged, scope = 'user') {
    const { dav, user, password } = config()
    const auth =
        'Basic ' +
        btoa(
            Array.from(new TextEncoder().encode(user + ':' + password), (x) => String.fromCharCode(x)).join(
                '',
            ),
        )
    const path = (scope === 'user' ? '' : scope + '.') + 'sync:' + user + '@' + dav
    const base = (await get(path)) || newData()
    const result = await request(dav, 'GET', auth, '', '')
    let out = db
    let tag = '*'
    if (result.status === 200) {
        const copy = JSON.parse(result.text)
        if (copy.version !== 1 || !valid(copy.db)) {
            throw Error('远端文件无法识别，已停止同步。')
        }
        tag = result.tag
        if (!tag || tag.startsWith('W/')) {
            throw Error('此服务没有提供强 ETag，无法安全写入。')
        }
        const merged = merge(base, db, copy.db, false)
        out = merged.out
        if (merged.conflicts.length) {
            await preserve(scope, db, '同步前')
            await set('studyflow.' + scope + '.remote', { date: day(), db: copy.db, reason: '云端冲突副本' })
            if (!manual) {
                throw Error('有冲突，请点立即同步处理。')
            }
            const choice = prompt(
                merged.conflicts.length + ' 处冲突，已保存两端副本。输入「本地」或「云端」选择冲突项来源。',
            )
            if (!['本地', '云端'].includes(choice)) {
                throw Error('已取消同步。')
            }
            if (choice === '云端') {
                out = merge(base, db, copy.db, true).out
            }
        }
        if (!valid(out)) {
            throw Error('两端存在关联记录冲突，请检查备份。')
        }
    } else if (result.status !== 404) {
        throw Error('无法读取同步文件，状态码 ' + result.status)
    }
    if (!unchanged()) {
        throw Error('本地记录有变化，稍后再同步。')
    }
    const text = JSON.stringify({ version: 1, db: out })
    if (text !== result.text) {
        const reply = await request(dav, 'PUT', auth, text, tag)
        if (reply.status === 412) {
            throw Error('其他设备刚刚修改了数据，请重新同步。')
        }
        if (reply.status < 200 || reply.status >= 300) {
            throw Error('上传失败，状态码 ' + reply.status)
        }
    }
    if (!unchanged()) {
        throw Error('本地已更新，待下一轮合并。')
    }
    await set(path, out)
    return out
}
