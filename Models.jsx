import { modal } from './feedback.js'
import { connected, hosted } from './cloud-client'
import { useState, useEffect } from 'react'
import { Plus, Trash2, SlidersHorizontal, ChartNoAxesColumn, Check } from 'lucide-react'
import { assigned, forgetUsage, labelOf, loadAI, newModel, providers, saveAI, usageOf } from './ai'
import './models.css'

const tasks = {
    main: '默认模型',
    recognize: '题库识别',
    formula: '题图识别',
    generate: '出题与补全',
    chat: '助手与讲解',
    backup: '限流备用',
}

function currentModels() {
    const config = loadAI()
    if (connected()) config.profiles.push({ id: hosted, name: 'StudyFlow 云端 AI' })
    return config
}

// 助手和导入窗口各自持有临时选择，关闭后仍按设置中的分工调用。
export function useModel(task, follow) {
    const [ai, reload] = useState(currentModels)
    // 未指定图像模型时，沿用旧版「题库识别」的临时选择。
    const [selection, choose] = useState(() => task === 'formula' ? ai.routes.formula : assigned(ai, task))
    useEffect(() => {
        function refresh() {
            const next = currentModels()
            reload(next)
            choose(task === 'formula' ? next.routes.formula : assigned(next, task))
        }
        window.addEventListener('study-ai-changed', refresh)
        return () => window.removeEventListener('study-ai-changed', refresh)
    }, [task])
    const id = selection || follow
    const picker = ai.profiles.length ? (
        <label className="line aiPick">
            {tasks[task]}
            <Options title={tasks[task]} profiles={ai.profiles} id={id} change={choose} />
        </label>
    ) : (
        <p>可到个人中心连接云端 AI，或在「设置 → AI 讲解」配置模型。</p>
    )
    return {
        id,
        picker: (
            <>
                {picker}
                {id === hosted && (
                    <small className="cloudNotice">
                        发送后，所选内容及上下文将交给 {connected()?.host} 和上游模型。每次成功请求消耗 1
                        次，批量处理每批最多 10 题。
                    </small>
                )}
            </>
        ),
    }
}

// 下拉选项始终使用配置 id。别名相同的配置可通过序号区分。
function Options({ title, profiles, id, change, empty }) {
    return (
        <select aria-label={title} value={id} onChange={(e) => change(e.target.value)}>
            {empty && <option value="">{empty}</option>}
            {profiles.map((p, i) => (
                <option key={p.id} value={p.id}>
                    {i + 1} · {labelOf(p)}
                </option>
            ))}
        </select>
    )
}

// 分工跟随默认模型，备用模型必须显式指定。
function Assignments({ profiles, routes, update }) {
    return (
        <section className="panel stack">
            <h3 className="line">
                <SlidersHorizontal size={18} />
                按用途选择
            </h3>
            <div className="aiGrid aiTasks">
                {Object.entries(tasks).map(([task, title]) => (
                    <label key={task}>
                        {title}
                        <Options
                            title={title}
                            profiles={profiles}
                            id={routes[task] || (task === 'main' ? profiles[0].id : '')}
                            empty={task === 'backup' ? '不切换' : task === 'main' ? '' : task === 'formula' ? '跟随题库识别' : '跟随默认模型'}
                            change={(id) => update({ ...routes, [task]: id })}
                        />
                    </label>
                ))}
            </div>
            <p>遇到限流时会先询问你。确认后只把当次内容交给备用模型，可能产生费用。</p>
        </section>
    )
}

// 计价单位为人民币/百万 token。单价由用户按实际套餐填写，避免把过期报价当账单。
function Usage({ profile, edit }) {
    const [stats, show] = useState(() => usageOf(profile))
    useEffect(() => {
        const refresh = () => show(usageOf(profile))
        window.addEventListener('studyflow:usage', refresh)
        return () => window.removeEventListener('studyflow:usage', refresh)
    }, [profile])
    const { inputPrice, outputPrice } = profile
    function cost(row) {
        if (inputPrice === '' || outputPrice === '') return ''
        const amount = (row.input * inputPrice + row.output * outputPrice) / 1_000_000
        return ' · 约 ¥' + Number(amount.toFixed(8))
    }
    return (
        <details className="aiUsage">
            <summary>
                <ChartNoAxesColumn size={17} />
                用量与费用 · {stats.calls} 次{stats.measured > 0 && cost(stats)}
            </summary>
            <p>
                已统计 {stats.measured} 次，累计输入 {stats.input}、输出 {stats.output} Token。
            </p>
            {stats.last && (
                <p>
                    上次输入 {stats.last.input}、输出 {stats.last.output} Token{cost(stats.last)}
                </p>
            )}
            <div className="aiGrid">
                <label>
                    输入单价（元 / 百万 Token）
                    <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="选填"
                        value={inputPrice}
                        onChange={(e) => edit({ inputPrice: e.target.value })}
                    />
                </label>
                <label>
                    输出单价（元 / 百万 Token）
                    <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="选填"
                        value={outputPrice}
                        onChange={(e) => edit({ outputPrice: e.target.value })}
                    />
                </label>
            </div>
            <p>
                用当前单价估算此配置的历史用量。仅统计接口返回的用量，未计入缓存折扣或阶梯价格，实际费用以服务商账单为准。
            </p>
        </details>
    )
}

// 选择预设会同时更换地址和模型。手动修改地址时也要重新输入密钥。
function Editor({ p, edit }) {
    const bailian = p.provider === '阿里云百炼'
    const workspace = p.endpoint.match(/^https:\/\/([a-z0-9-]+)\.cn-beijing\.maas\.aliyuncs\.com\//i)?.[1] || ''
    function setWorkspace(value) {
        const id = value.trim()
        const endpoint = providers.阿里云百炼[0].replace('{WorkspaceId}', id || '{WorkspaceId}')
        edit({ endpoint, token: '' })
    }
    function preset(provider) {
        const [endpoint, model] = providers[provider]
        edit({ provider, endpoint, model, token: '', inputPrice: '', outputPrice: '' })
    }
    return (
        <>
            <div className="aiGrid">
                <label>
                    服务商
                    <select aria-label="服务商" value={p.provider} onChange={(e) => preset(e.target.value)}>
                        {Object.keys(providers).map((name) => (
                            <option key={name}>{name}</option>
                        ))}
                    </select>
                </label>
                <label>
                    配置别名
                    <input
                        value={p.name}
                        placeholder="选填，例如高数助教"
                        onChange={(e) => edit({ name: e.target.value })}
                    />
                </label>
                {bailian && <>
                    <label>
                        北京业务空间 ID
                        <input value={workspace} spellCheck={false} placeholder="ws-…"
                            onChange={e => setWorkspace(e.target.value.replace(/[^a-z0-9-]/gi, ''))} />
                    </label>
                    <label>
                        千问快捷选择
                        <select aria-label="千问快捷选择" value={['qwen3.7-flash','qwen3.5-flash','qwen-vl-ocr'].includes(p.model) ? p.model : ''}
                            onChange={e => edit({model:e.target.value, inputPrice:'', outputPrice:''})}>
                            <option value="qwen3.7-flash">Qwen3.7 Flash · 答疑与出题</option>
                            <option value="qwen3.5-flash">Qwen3.5 Flash · 图文备用</option>
                            <option value="qwen-vl-ocr">Qwen VL OCR · 单张题图</option>
                            <option value="">手动填写模型名称</option>
                        </select>
                    </label>
                    <p className="aiWide">百炼控制台 → 北京 → 管理业务空间，复制 ID 后自动生成地址。更换空间需重新填密钥。</p>
                </>}
                <label className="aiWide">
                    完整接口地址
                    <input
                        spellCheck={false}
                        value={p.endpoint}
                        placeholder="https://你的服务/v1/chat/completions"
                        onChange={(e) => edit({ endpoint: e.target.value.trim(), token: '' })}
                    />
                </label>
                {p.model === 'qwen-vl-ocr' && (
                    <p className="aiWide">只用于单张题图。请在「按用途选择」将它分配给题图识别，文字任务和跨页题请用 Flash。</p>
                )}
                <label>
                    模型名称
                    <input
                        spellCheck={false}
                        value={p.model}
                        placeholder="服务商的模型 ID"
                        onChange={(e) => edit({ model: e.target.value.trim() })}
                    />
                </label>
                <label>
                    API 密钥
                    <input
                        type="password"
                        autoComplete="off"
                        value={p.token}
                        placeholder="保存在本机"
                        onChange={(e) => edit({ token: e.target.value })}
                    />
                </label>
            </div>
            <Usage profile={p} edit={edit} />
        </>
    )
}

// 编辑中的所有配置共用一次保存，切换模型时不丢弃尚未提交的字段。
export function Models() {
    const [ai, set] = useState(() => {
        const data = loadAI()
        if (!data.profiles.length) data.profiles.push(newModel())
        return data
    })
    const [index, pick] = useState(0)
    const [message, notify] = useState('')
    const { profiles, routes } = ai
    const p = profiles[index]
    function update(patch) {
        set({ ...ai, ...patch })
        notify('更改尚未保存')
    }
    function edit(changes) {
        update({ profiles: profiles.map((m) => (m === p ? { ...p, ...changes } : m)) })
    }
    function add() {
        if (p && !p.endpoint && !p.model && !p.name && !p.token) {
            notify('请先填写当前模型')
            return
        }
        update({ profiles: [...profiles, newModel()] })
        pick(profiles.length)
    }
    async function remove() {
        if (!await modal('移除模型', '移除「' + labelOf(p) + '」及用量记录？保存后使用此配置的用途将恢复默认。', '移除', 'danger')) return
        const next = Object.fromEntries(Object.entries(routes).filter(([, id]) => id !== p.id))
        update({ profiles: profiles.filter((m) => m !== p), routes: next })
        pick(0)
    }
    function save() {
        try {
            const old = loadAI()
            saveAI(ai)
            window.dispatchEvent(new Event('study-ai-changed'))
            for (const item of old.profiles) {
                if (!profiles.some((m) => m.id === item.id)) forgetUsage(item)
            }
            notify('已保存 ' + profiles.length + ' 个模型')
        } catch (e) {
            notify(e.message)
        }
    }
    return (
        <div className="stack aiModels">
            <div className="line aiSave panel">
                <h2>AI 讲解</h2>
                <p role="status" className="grow">
                    {message}
                </p>
                <button className="soft" onClick={add}>
                    <Plus />
                    添加模型
                </button>
                <button className="primary" onClick={save}>
                    <Check />
                    保存服务设置
                </button>
            </div>
            <section className="panel stack">
                <p>模型和密钥仅存本机。主动调用会发送相关文字或题图，服务商可能收费。</p>
                {p ? (
                    <>
                        <div className="line">
                            <div className="aiTabs grow">
                                {profiles.map((item, i) => (
                                    <button key={item.id} aria-pressed={i === index} onClick={() => pick(i)}>
                                        <span>
                                            {i + 1} · {labelOf(item)}
                                        </span>
                                    </button>
                                ))}
                            </div>
                            <button className="round" aria-label="移除当前模型" onClick={remove}>
                                <Trash2 />
                            </button>
                        </div>
                        <Editor key={p.id} p={p} edit={edit} />
                        {p.provider === '智谱视觉' && (
                            <p>填写智谱模型标准 API 密钥，在「按用途选择」把题图识别设为此模型。导入时点「本题转 LaTeX」发送单题截图。</p>
                        )}
                    </>
                ) : (
                    <p>点击「添加模型」选择预设，或填写兼容 Chat Completions 的自定义接口。</p>
                )}
            </section>
            {p && <Assignments profiles={profiles} routes={routes} update={(routes) => update({ routes })} />}
        </div>
    )
}
