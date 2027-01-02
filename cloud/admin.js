import { builtIn, quoteDay, todayQuote } from './quotes.mjs'
import { workbook } from './excel.js'
import { reasons } from './reasons.mjs'

const el = (id) => document.getElementById(id)
const nav = [...document.querySelectorAll('nav button')]
const date = (t) => (t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : '—')
const main = document.querySelector('main')
const dialog = document.querySelector('dialog')
let host,
    token,
    tab = 0,
    batch,
    target,
    timer
// 本地 APK 用 HTTPS 虚拟域加载页面，只有服务器直接托管的页面才锁定当前域名。
const android = window.StudyAdmin
const online = !android && location.protocol === 'https:'
el('url').value = online ? location.origin : localStorage.getItem('studyflow.adminHost') || document.querySelector('meta[name=admin-host]')?.content || ''
el('url').readOnly = online

// 窄屏上完整显示目标域名，避免输入框截断地址末尾。
if (android && el('url').value) {
    el('domain').textContent = el('url').value
    el('urlLabel').hidden = true
    el('destination').hidden = false
    el('editHost').onclick = () => {
        el('destination').hidden = true
        el('urlLabel').hidden = false
        el('url').focus()
    }
}

function notice(text) {
    const out = document.querySelector('output')
    out.textContent = text
    out.hidden = false
    clearTimeout(timer)
    timer = setTimeout(() => (out.hidden = true), 5500)
}

async function post(path, data = {}) {
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = 'Bearer ' + token
    const res = await fetch(host + '/api/' + path, {
        method: 'POST',
        headers,
        body: JSON.stringify(data),
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(path === 'ai' ? 90000 : 30000),
    })
    if (path === 'ai' && res.status === 502) {
        throw Error(reasons.get(res.headers.get('X-StudyFlow-AI')) || '模型请求失败（502），请查看函数日志。')
    }
    if (res.status === 401) location.reload()
    if (!res.ok)
        throw Error(
            {
                400: '请核对输入值',
                403: '管理口令或 GitHub 身份不匹配',
                409: '该兑换码已使用或已作废',
                410: '设备码已失效，请重新登录',
                429: '请求频繁，请稍后重试',
                502: '请检查 GitHub 网络与 Client ID',
                503: '请检查 FC 环境变量和管理口令长度',
            }[res.status] || '服务异常，请检查部署与数据库连接',
        )
    return res.json()
}

// 锁定触发按钮直至完成，避免在弱网下重复操作。
function run(action) {
    return async (event) => {
        event.preventDefault()
        const button = event.submitter || event.currentTarget
        button.disabled = true
        try {
            await action()
        } catch (e) {
            notice(e.message)
        } finally {
            button.disabled = false
        }
    }
}

function address() {
    const url = new URL(el('url').value.trim())
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.pathname !== '/' ||
        url.search ||
        url.hash
    )
        throw Error('请输入完整的 HTTPS 域名，末尾不加路径')
    return url
}

el('check').onclick = run(async () => {
    const out = el('health')
    out.textContent = '正在检查…'
    try {
        const res = await fetch(address().origin + '/health', {
            redirect: 'error',
            credentials: 'omit',
            signal: AbortSignal.timeout(30000),
        })
        if (!res.ok) throw Error('HTTP ' + res.status + '，请检查 RDS 白名单、数据库权限和 FC 日志。')
        const data = await res.json()
        out.textContent = [
            'FC 已连接',
            data.database === 'ok' ? '数据库正常' : '数据库未配置',
            ...[
                ['GitHub', data.github],
                ['管理口令', data.admin],
                ['AI', data.ai],
            ].map(([key, ok]) => key + ' ' + (ok ? '已填写' : '待检查')),
        ].join(' · ')
    } catch (e) {
        out.textContent = '检查失败，请核对 HTTPS 地址和 HTTP 触发器。' + e.message
    }
})

el('copyDevice').onclick = run(async () => {
    await navigator.clipboard.writeText(el('device').textContent)
    notice('已复制设备码')
})

el('login').onsubmit = run(async () => {
    const url = address()
    host = url.origin
    const password = el('password').value
    el('password').value = ''
    const code = await post('auth/start', { admin: true, password })
    el('device').textContent = code.code
    el('auth').hidden = false
    el('auth').scrollIntoView({ block: 'nearest' })
    let result = code
    try {
        while (!result.token) {
            await new Promise((resolve) => setTimeout(resolve, result.delay))
            result = await post('auth/poll', { handle: code.handle })
        }
    } finally {
        el('auth').hidden = true
    }
    token = result.token
    localStorage.setItem('studyflow.adminHost', host)
    el('host').textContent = url.host
    main.hidden = false
    el('access').hidden = true
    await refresh()
})

el('logout').onclick = run(async () => {
    try {
        await post('logout')
    } finally {
        location.reload()
    }
})

// 所有外部值只经 textContent 渲染，避免把账号、模型名等作为 HTML。
function node(tag, value) {
    const item = document.createElement(tag)
    item.textContent = value
    return item
}
function button(label, action) {
    const b = node('button', label)
    b.onclick = run(action)
    return b
}
function table(id, labels, rows) {
    const t = document.createElement('table')
    const tr = t.createTHead().insertRow()
    for (const name of labels) tr.append(node('th', name))
    const body = t.createTBody()
    for (const row of rows) {
        const line = body.insertRow()
        row.forEach((value, i) => {
            const cell = line.insertCell()
            cell.dataset.label = labels[i]
            cell.append(value)
        })
    }
    el(id).replaceChildren(rows.length ? t : node('p', '暂无记录'))
}

async function change(action, body) {
    await post('admin/' + action, body)
    notice('操作已保存')
    await refresh()
}

function cards(data) {
    const rows = data.codes.map((c) => {
        const status = c.uid ? '已兑换' : c.voided ? '已作废' : c.deadline <= Date.now() ? '已过期' : '可用'
        const b = button('作废', async () => {
            if (confirm('作废尾号 ' + c.hint + ' 的未使用兑换码？')) await change('void', { id: c.id })
        })
        return [
            c.batch,
            c.hint,
            JSON.parse(c.plan).label,
            status,
            date(c.deadline),
            c.login || '—',
            date(c.redeemed),
            status === '可用' ? b : '',
        ]
    })
    table('list', ['批号', '尾号', '套餐', '状态', '兑换截止', '使用人', '兑换时间', '操作'], rows)
}

function people(data) {
    const rows = data.users.map((u) => {
        const owner = u.id === data.owner
        const expiry =
            owner || u.expiry === 253402300799999
                ? '永久会员'
                : u.expiry > Date.now()
                  ? date(u.expiry)
                  : '普通用户'
        const cell = document.createElement('div')
        cell.append(
            button('开通 / 续期', () => {
                target = u.id
                el('target').textContent = '@' + u.login + ' · ' + target
                dialog.showModal()
            }),
        )
        if (!owner && u.expiry > Date.now())
            cell.append(
                button('取消会员', async () => {
                    if (
                        confirm(
                            '立即取消 @' + u.login + ' 的全部当前及待生效会员与附带额度？独立加量包保留。',
                        )
                    )
                        await change('cancel', { id: u.id })
                }),
            )
        return [u.login, u.id, expiry, owner ? '不限' : u.balance || 0, u.calls, cell]
    })
    table('list', ['GitHub', '数字 ID', '会员到期', 'AI 剩余', '累计成功', '管理'], rows)
}
el('close').onclick = () => dialog.close()
el('grant').onsubmit = run(async () => {
    dialog.close()
    await change('grant', { id: target, plan: el('gift').value })
})

function ai(data) {
    const rows = Object.entries(data.tasks).map(([task, name]) => {
        const select = document.createElement('select')
        for (const m of data.models) {
            if (m.tasks && !m.tasks.includes(task)) continue
            const label = ['qwen','glm-free'].includes(data.preset) ? m.name : m.name + ' · ' + m.host
            select.add(new Option(label, m.name))
        }
        if (data.routes[task]) select.value = data.routes[task]
        if (select.length === 1 && data.preset === 'glm-free') {
            return [name, select.options[0].text, '按图片自动选择']
        }
        const save = button('保存', () => change('route', { task, model: select.value }))
        return [name, select, save]
    })
    table('list', ['用途', '模型与服务商', '操作'], data.models.length ? rows : [])
    table('daily', ['日期', '已结束', '已计价', '预估成本'], data.daily.map(row => [
        row.date, row.calls, row.priced, row.cost === null ? '未计价' : '¥' + row.cost.toFixed(6),
    ]))
    const state = { pending: '处理中', success: '成功', failed: '失败' }
    table(
        'stats',
        ['用途', '模型', '状态', '次数', '输入', '输出', '估算成本', '已计价次数'],
        data.stats.map((r) => [
            data.tasks[r.task],
            r.model,
            state[r.state],
            r.calls,
            r.input ?? '—',
            r.output ?? '—',
            r.cost === null ? '未计价' : '¥' + r.cost.toFixed(5),
            r.priced,
        ]),
    )
}

let sequence = 0
async function refresh() {
    const current = ++sequence
    const data = await post('admin/overview', { search: el('keyword').value })
    if (current !== sequence) return
    if (!el('plan').length) {
        for (const [key, p] of Object.entries(data.plans)) {
            el('plan').add(new Option(p.label, key))
            el('gift').add(new Option(p.label, key))
        }
        el('plan').add(new Option('自定义', 'custom'))
    }
    const t = data.totals
    const calls = data.stats.reduce((n, r) => n + (r.state === 'success' ? r.calls : 0), 0)
    el('metrics').replaceChildren(
        ...Object.entries({
            云端账号: t.users,
            生成卡数: t.cards,
            已兑换: t.redeemed,
            'AI 成功调用': calls,
        }).map(([k, v]) => {
            const div = node('div', k)
            div.append(node('strong', v))
            return div
        }),
    )
    nav.forEach((n, i) => n.classList.toggle('active', tab === i))
    el('title').textContent = nav[tab].textContent
    el('issue').hidden = tab !== 0
    el('usage').hidden = tab !== 2
    el('probe').hidden = tab !== 2
    el('records').hidden = tab === 3
    el('quotations').hidden = tab !== 3
    if (tab === 3) {
        el('currentQuote').textContent = todayQuote(data.quotes, quoteDay())
        el('lines').value = data.quotes.lines.join('\n')
        return
    }
    el('subtitle').textContent = ['兑换记录', '账号与权益', '任务模型'][tab]
    el('note').textContent = [
        '最近 200 条匹配记录，明码仅生成时可见。',
        '最近 100 个匹配账号，可输入 GitHub 数字 ID 查找。',
        data.preset === 'glm-free'
            ? '智谱免费模型 · 文字任务可切换模型。带手写图的批改和公式识图自动使用 GLM-4.6V-Flash。'
            : '上游地址和密钥在 FC 环境变量中配置。模型调整后请在这里更新任务分配。',
    ][tab]
    if (tab === 2 && data.preset === 'qwen') {
        el('note').textContent = '千问 · 批改开启思考。单页题图默认走 OCR，跨页自动改用 Flash。限流重试一次，持续限流或 5xx 切换备用千问。'
    }
    el('search').hidden = tab === 2
    ;[cards, people, ai][tab](data)
}

el('defaults').onclick = () => { el('lines').value = builtIn.lines.join('\n') }
el('publish').onclick = run(async () => {
    const lines = el('lines').value.split('\n').map(line => line.trim()).filter(Boolean)
    if (!lines.length || lines.length > 100) return notice('请填写 1 到 100 句语录')
    const long = lines.findIndex(line => [...line].length > 60)
    if (long >= 0) return notice('第 ' + (long + 1) + ' 句超过 60 字')
    await change('quotes', { lines })
})

nav.forEach(
    (b, i) =>
        (b.onclick = run(async () => {
            tab = i
            el('keyword').value = ''
            await refresh()
        })),
)
// 与 App 共用同一个问答接口和统计口径，测试按钮不会读取或显示服务商凭证。
el('tryChat').onclick = run(async () => {
    const result = el('chatResult')
    result.textContent = '正在等待模型回复…'
    try {
        const reply = await post('ai', {
            task: 'chat',
            request: crypto.randomUUID(),
            messages: [{ role: 'user', content: '请只回复 StudyFlow 测试成功' }],
        })
        result.textContent = '模型已回复 · ' + reply.content
    } catch (error) {
        result.textContent = error.message
    }
    await refresh()
})
el('refresh').onclick = run(refresh)
el('search').onsubmit = run(refresh)
el('plan').onchange = () => {
    for (const label of document.querySelectorAll('.custom')) label.hidden = el('plan').value !== 'custom'
}
el('plan').onchange()
el('form').onsubmit = run(async () => {
    if (batch && !confirm('新批次将替换当前明码，已保存上一批吗？')) return
    const values = Object.fromEntries(
        ['days', 'quota', 'count', 'valid'].map((k) => [k, Number(el(k).value)]),
    )
    batch = await post('admin/issue', { plan: el('plan').value, ...values })
    el('codes').value = batch.codes.join('\n')
    el('copies').replaceChildren(
        ...batch.codes.map((code) =>
            button('复制 · ' + code.slice(-8), async () => {
                await navigator.clipboard.writeText(code)
                notice('已复制尾号 ' + code.slice(-8) + ' 的兑换码')
            }),
        ),
    )
    el('export').hidden = false
    await refresh()
})
el('download').onclick = () => {
    const file = workbook([
        ['批号', '兑换码', '套餐', '兑换截止（本机时间）'],
        ...batch.codes.map((code) => [batch.batch, code, batch.plan.label, date(batch.deadline)]),
    ])
    // WebView 无法经系统下载器读取 blob URL，改用系统的「另存为」面板。
    const filename = 'StudyFlow-' + batch.batch + '.xlsx'
    if (android) {
        const reader = new FileReader()
        reader.onload = () => android.exportExcel(filename, reader.result.split(',')[1])
        reader.readAsDataURL(new Blob([file]))
        return
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([file]))
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
