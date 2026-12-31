import { useState, useEffect, useRef } from 'react'
import { ask, config, sync } from './network'
import { MathText } from './Documents'
import { letters } from './model'

// 只有个人空间在前台且没有正在编辑的练习时自动同步。网络返回期间本地记录优先。
export function useSync(db, space, active, restore, scope) {
    const latest = useRef()
    const busy = useRef(false)
    const [status, set] = useState('')
    latest.current = { db, space, active, restore }
    async function run(manual) {
        const ref = latest.current
        if (ref.space !== 'user' || ref.active || busy.current) {
            return
        }
        busy.current = true
        set('正在同步…')
        const unchanged = () =>
            latest.current.db === ref.db && !latest.current.active && latest.current.space === 'user'
        try {
            const merged = await sync(structuredClone(ref.db), manual, unchanged, scope)
            if (unchanged()) {
                if (JSON.stringify(ref.db) !== JSON.stringify(merged)) {
                    await ref.restore(merged)
                }
                set('同步完成 · ' + new Date().toLocaleTimeString())
            }
        } catch (e) {
            set('本地记录已保留。' + e.message)
        } finally {
            busy.current = false
        }
    }
    useEffect(() => {
        const auto = () => {
            if (!document.hidden && config().auto) {
                run(false)
            }
        }
        const timer = setInterval(auto, 60000)
        window.addEventListener('online', auto)
        document.addEventListener('visibilitychange', auto)
        return () => {
            clearInterval(timer)
            window.removeEventListener('online', auto)
            document.removeEventListener('visibilitychange', auto)
        }
    }, [])
    return { syncNow: () => run(true), status }
}
export function Services({ space, syncNow, status, ai }) {
    const [form, set] = useState(config)
    const [message, notify] = useState('')
    const fields = ai ? ['endpoint', 'model', 'token'] : ['dav', 'user', 'password', 'auto']
    function saveFields(source) {
        const next = config()
        for (const key of fields) next[key] = source[key]
        sessionStorage.setItem('study.services', JSON.stringify(next))
    }
    useEffect(() => notify(''), [ai])
    function field(k, label, placeholder) {
        return (
            <label className="field">
                {label}
                <input
                    type={['token', 'password'].includes(k) ? 'password' : 'text'}
                    placeholder={placeholder}
                    value={form[k]}
                    onChange={(e) => {
                        notify('')
                        set({ ...form, [k]: e.target.value })
                    }}
                />
            </label>
        )
    }
    function apply(now) {
        if ([ai ? form.endpoint : form.dav].some((x) => x && !/^https:\/\/[^/]+\/.+/.test(x))) {
            notify('请填写完整的 HTTPS 地址。')
            return
        }
        saveFields(form)
        notify('服务设置已保存到本次会话。')
        if (now) {
            syncNow()
        }
    }
    return (
        <section className="panel stack">
            {ai ? (
                <>
                    <h2>AI 讲解</h2>
                    <p>
                        使用兼容 Chat Completions 的服务。只在点击发送或生成时提交相关文字，可能产生服务费用。
                    </p>
                    {field('endpoint', '完整接口地址', 'https://你的服务/v1/chat/completions')}
                    {field('model', '模型名称', '由服务商提供')}
                    {field('token', 'API 密钥', '本次会话有效')}
                </>
            ) : (
                <>
                    <h2>多设备同步</h2>
                    <p>
                        各设备填写同一 WebDAV
                        文件地址。仅同步个人空间，包含题目、笔迹和记录。请使用自己的私有目录。
                    </p>
                    {field('dav', '文件地址', 'https://你的服务/目录/StudyFlow.json')}
                    {field('user', '用户名', 'WebDAV 账号')}
                    {field('password', '应用密码', 'WebDAV 专用密码')}
                    <label className="line">
                        <input
                            type="checkbox"
                            checked={form.auto}
                            onChange={() => set({ ...form, auto: !form.auto })}
                        />
                        启用前台自动同步（每分钟，练习时暂停）
                    </label>
                </>
            )}
            <div className="line wrap">
                <button className="primary" onClick={() => apply(false)}>
                    保存服务设置
                </button>
                {!ai && (
                    <button
                        className="soft"
                        disabled={space !== 'user' || !form.dav}
                        onClick={() => apply(true)}
                    >
                        立即同步
                    </button>
                )}
                <button
                    onClick={() => {
                        const next = { ...form }
                        for (const key of fields) next[key] = key === 'auto' ? false : ''
                        saveFields(next)
                        set(next)
                        notify('已清除服务设置')
                    }}
                >
                    清除
                </button>
            </div>
            <p>
                {message} {!ai && (space === 'user' ? status : '切换到个人空间后可同步。')}
            </p>
        </section>
    )
}
function describe(q) {
    const options = q.opts.map((s, i) => letters[i] + '. ' + s).join('\n')
    return q.text + '\n' + options
}
export function Assistant({ db, run, open }) {
    const q = run && db.questions.find((q) => q.id === run.items[run.at].id)
    const [chat, set] = useState([])
    const [text, write] = useState('')
    const [status, report] = useState('')
    const [include, select] = useState(false)
    const [busy, wait] = useState(false)
    const wrong = db.questions.filter((q) => db.logs.some((x) => x.id === q.id && !x.ok)).slice(-20)
    async function send() {
        const info = q
            ? describe({ ...q, opts: run.items[run.at].order.map((idx) => q.opts[idx]) }) +
              '\n参考答案 ' +
              (q.opts.length
                  ? run.items[run.at].order
                        .map((idx, i) => (q.answer.includes(letters[idx]) ? letters[i] : ''))
                        .join('')
                  : q.answer)
            : include
              ? wrong.map(describe).join('\n')
              : ''
        const list = [...chat, { role: 'user', content: text }]
        wait(true)
        report('正在生成…')
        try {
            const content = await ask([
                {
                    role: 'system',
                    content: '你是大学期末复习助教。用中文分步解释，公式用 $ 包围。以下是学习资料。\n' + info,
                },
                ...list,
            ])
            set([...list, { role: 'assistant', content }])
            report('')
            write('')
        } catch (e) {
            report(e.message)
        } finally {
            wait(false)
        }
    }
    return (
        <>
            {q ? (
                <p>将附上本题文字、选项和参考答案。{q.text}</p>
            ) : (
                <label className="line">
                    <input type="checkbox" checked={include} onChange={() => select(!include)} />
                    附上 {wrong.length} 道错题的题干和选项
                </label>
            )}
            {!config().model && <p>请先到「设置 → AI 讲解」配置服务。</p>}
            {chat.map((m, i) => (
                <article key={i}>
                    <b>{m.role === 'user' ? '我' : 'AI'}</b>
                    <div>
                        <MathText text={m.content} />
                    </div>
                </article>
            ))}
            <div className="line wrap">
                {(q
                    ? ['逐步讲解这道题', '分析每个选项', '再出三道类似题']
                    : ['分析错题并制定复习计划', '帮我总结下面的课件']
                ).map((v) => (
                    <button key={v} className="soft" onClick={() => write(v)}>
                        {v}
                    </button>
                ))}
            </div>
            <textarea
                placeholder="输入问题或粘贴课件…"
                value={text}
                onChange={(e) => write(e.target.value)}
            />
            <div className="line">
                <p className="grow">{status}</p>
                <button className="primary" disabled={!text.trim() || busy} onClick={send}>
                    发送
                </button>
            </div>
        </>
    )
}

// 题库生成仅修改导入预览，未经人工确认不会进入正式题库。
export async function generate(list, material) {
    const content = material
        ? '根据以下资料出 5 道单选题，每题包含 text,opts,answer,why。\n' + material
        : '为以下每题给出原始 id 数字、answer 和 why，选择题答案用大写字母。\n' +
          JSON.stringify(list.map((q, i) => ({ id: i + 1, question: describe(q) })))
    const raw = await ask([
        {
            role: 'user',
            content: content + '\n仅返回 JSON 数组，opts 是字符串数组，id 是数字，其他字段均为字符串。',
        },
    ])
    const result = JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1))
    if (!Array.isArray(result) || (!material && result.length !== list.length)) {
        throw Error('生成结果数量不匹配。')
    }
    const ordered = material ? result : list.map((_, i) => result.find((v) => v.id === i + 1))
    return ordered.map((v, i) => {
        if (!v || typeof v.answer !== 'string' || typeof v.why !== 'string')
            throw Error('返回结果缺少题号或答案，请核对模型输出。')
        const q = material ? { text: v.text, opts: v.opts, type: 0, chapter: 'AI 模拟练习' } : list[i]
        if (
            typeof q.text !== 'string' ||
            !Array.isArray(q.opts) ||
            q.opts.some((x) => typeof x !== 'string')
        ) {
            throw Error('生成的题目格式无效。')
        }
        return { ...q, answer: String(v.answer), why: String(v.why), ai: true }
    })
}
