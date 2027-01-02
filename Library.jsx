import { Grader } from './Tutor'
import { Insights } from './Organize'
import { PhoneMenu } from './Phone'
import { Shelf } from './Shelf'
import { within } from './folders'
import { MathText, Pictures, Solution } from './Documents'
import { useState } from 'react'
import { ArrowRight, ChevronRight, FileUp, History, Plus } from 'lucide-react'
import { Badge, Metrics } from './Home'
import { day, percent, modes, progress, shuffle, types, clock } from './model'
import { Sheet } from './Ink'
import { display } from './Practice'
import { Glass } from './Glass'

// 练习范围按题目 ID 选择，切换模式时保留已经选定的章节。
export function Setup({ db, start, data }) {
    const [mode, setMode] = useState(data?.mode ?? 0)
    const [ids, setIds] = useState((data?.list || db.questions).map((q) => q.id))
    const [prefs, set] = useState({ mix: false, exclude: false, minutes: 60, total: 100 })
    const [count, setCount] = useState('')
    const [weights, weight] = useState([2, 3, 1, 2, 6, 8, 4, 10, 10])
    const [custom, toggle] = useState(false)
    const groups = chapters(db)
    const list = db.questions.filter((q) => {
        const p = progress(db, q)
        if (!ids.includes(q.id) || (prefs.exclude && p.mastered)) {
            return false
        }
        if (mode === 3) {
            return p.wrong > 0
        }
        if (mode === 4) {
            return db.stars.includes(q.id)
        }
        if (mode === 5) {
            return p.due
        }
        return true
    })
    function begin() {
        let bank = [1, 6, 8].includes(mode) ? shuffle(list) : list
        const priority = (q) => {
            const p = progress(db, q)
            return +p.due * 10 + p.wrong - Number(p.mastered) * 10
        }
        if (mode === 7) {
            bank.sort((a, b) => priority(b) - priority(a))
        }
        const chosen = bank.slice(0, count || bank.length)
        if (mode === 6 && custom) {
            start(chosen, mode, { ...prefs, weights, total: chosen.reduce((n, q) => n + weights[q.type], 0) })
        } else {
            start(chosen, mode, prefs)
        }
    }
    return (
        <>
            <div className="modes">
                {modes.map((v, i) => (
                    <button key={v} className={mode === i ? 'primary' : 'soft'} onClick={() => setMode(i)}>
                        {v}
                    </button>
                ))}
            </div>
            <h3>选择章节</h3>
            {groups.map((g, i) => (
                <label key={i} className="line">
                    <input
                        type="checkbox"
                        checked={g.list.every((q) => ids.includes(q.id))}
                        onChange={(e) =>
                            setIds(
                                e.target.checked
                                    ? [...ids, ...g.list.map((q) => q.id)]
                                    : ids.filter((id) => !g.list.some((q) => q.id === id)),
                            )
                        }
                    />
                    {g.subject.name} · {g.chapter}
                </label>
            ))}
            <label className="line">
                练习题数
                <input
                    type="number"
                    min="1"
                    placeholder={`全部 ${list.length} 题`}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                />
            </label>
            {mode === 6 && (
                <>
                    <label className="line">
                        考试时长（分钟）
                        <input
                            type="number"
                            min="1"
                            value={prefs.minutes}
                            onChange={(e) => set({ ...prefs, minutes: +e.target.value })}
                        />
                    </label>
                    <label className="line">
                        <input type="checkbox" checked={custom} onChange={() => toggle(!custom)} />
                        按题型分配分值
                    </label>
                    {custom ? (
                        types.map((t, i) => (
                            <label key={i} className="line">
                                {t}
                                <input
                                    type="number"
                                    min="1"
                                    value={weights[i]}
                                    onChange={(e) =>
                                        weight(weights.map((v, j) => (i === j ? +e.target.value : v)))
                                    }
                                />
                            </label>
                        ))
                    ) : (
                        <label className="line">
                            试卷总分（每题等分）
                            <input
                                type="number"
                                min="1"
                                value={prefs.total}
                                onChange={(e) => set({ ...prefs, total: +e.target.value })}
                            />
                        </label>
                    )}
                    <p>交卷后统一判分，主观题可自行修正。</p>
                </>
            )}
            <div className="line wrap">
                {[
                    ['mix', '打乱选项'],
                    ['exclude', '排除已掌握'],
                    ...(mode === 6 ? [] : [['hideTime', '隐藏计时']]),
                    ...([2, 6].includes(mode) ? [] : [['auto', '答对后 3 秒自动前进']]),
                ].map(([k, title]) => (
                    <label className="line" key={k}>
                        <input
                            type="checkbox"
                            checked={prefs[k]}
                            onChange={() => set({ ...prefs, [k]: !prefs[k] })}
                        />
                        {title}
                    </label>
                ))}
            </div>
            <button
                className="primary"
                disabled={!list.length || (count !== '' && count < 1) || prefs.minutes < 1 || prefs.total < 1}
                onClick={begin}
            >
                {list.length ? '开始练习' : '当前范围暂无题目'}
                <ArrowRight />
            </button>
        </>
    )
}

function chapters(db) {
    return db.subjects.flatMap((subject) => {
        const bank = db.questions.filter((q) => q.subject === subject.id)
        const sets = new Map()
        for (const q of bank) {
            const key = JSON.stringify([q.folder || '', q.chapter])
            if (!sets.has(key)) {
                sets.set(key, { subject, chapter: q.chapter, list: [] })
            }
            sets.get(key).list.push(q)
        }
        return [...sets.values()]
    })
}
// 网格点击题册和列表展开章节使用同一组练习、编辑与历史入口。
export function Chapter({ db, page, open, start, data, expanded }) {
    const { subject, chapter, list } = data
    return (
        <section className="panel chapterPanel">
            <div className="line wrap">
                <Badge id={subject.id} />
                <h3>{subject.name}</h3>
                <span className="grow">
                    {list[0].folder && list[0].folder + ' / '}
                    {chapter}
                </span>
                {page === 1 && <button onClick={() => open('manage', list)}>管理</button>}
                <small>{list.length} 题</small>
                <button onClick={() => open('setup', { list })}>
                    练习
                    <ChevronRight />
                </button>
            </div>
            <details open={expanded || page !== 1}>
                <summary>题目列表</summary>
                {list.map((q) => (
                    <div className="row" key={q.id}>
                        <span className="tag">{types[q.type]}</span>
                        <span className="grow"><MathText text={q.text} /></span>
                        <small>错 {progress(db, q).wrong} 次</small>
                        {page === 1 && <button onClick={() => open('manage', [q])}>编辑</button>}
                        <button title="历史记录" onClick={() => open('history', q)}>
                            <History />
                        </button>
                        <button className="soft" onClick={() => start([q], 0, {})}>
                            练习
                        </button>
                    </div>
                ))}
            </details>
        </section>
    )
}

export function Library({ phone, db, page, open, resume, start, save, scope, pref, setPref }) {
    const grid = !pref.listLibrary
    const [path, enter] = useState('')
    const [tab, setTab] = useState(0)
    const all = db.questions.filter((q) => {
        const p = progress(db, q)
        if (page === 1 && path) {
            return within(q.folder, path)
        }
        if (page === 2) {
            return p.due
        }
        if (page === 3) {
            return p.wrong > 0 && p.mastered === Boolean(tab)
        }
        if (page === 4) {
            return db.stars.includes(q.id)
        }
        return true
    })
    const groups = chapters({ ...db, questions: all })
    const print = all.length > 0 && <button onClick={() => open('print', all)}>打印 / PDF</button>
    const extra = (
        <>
            {page === 1 && (
                <>
                    <button className="soft" onClick={() => open('sprint')}>
                        智能期末冲刺
                    </button>
                    <button className="soft" onClick={() => open('notebook')}>
                        手写笔记
                    </button>
                </>
            )}
            {phone && print}
        </>
    )
    return (
        <div className="stack">
            <div className="line wrap libraryActions">
                {page === 1 && (
                    <button className="soft" onClick={() => open('import', path)}>
                        <FileUp />
                        导入题库
                    </button>
                )}
                {phone ? (
                    (page === 1 || all.length > 0) && <PhoneMenu title="更多操作">{extra}</PhoneMenu>
                ) : extra}
                {page === 3 && (
                    <Glass label="掌握程度" items={['待掌握', '已掌握']} index={tab} onPick={setTab} />
                )}
                <div className="grow" />
                {!phone && print}
                <small>共 {all.length} 题</small>
                <button
                    className="primary"
                    disabled={!all.length}
                    onClick={() => open('setup', { list: all, mode: [0, 0, 5, 3, 4][page] })}
                >
                    <Plus />
                    新建练习
                </button>
            </div>
            {page === 1 && (
                <Shelf
                    {...{ db, scope, save, open, path, enter, groups, grid }}
                    switchView={() => setPref({ ...pref, listLibrary: grid })}
                />
            )}
            {page === 1 && db.runs.length > 0 && (
                <section className="panel ongoing">
                    <h2>进行中</h2>
                    {db.runs.map((r) => (
                        <div className="row" key={r.id}>
                            <b>{modes[r.mode]}</b>
                            <span className="grow">
                                {db.questions.find((x) => x.id === r.items[r.at].id).chapter}
                            </span>
                            <small>
                                第 {r.at + 1} / {r.items.length} 题
                            </small>
                            <button className="soft" onClick={() => resume(r)}>
                                继续刷题
                            </button>
                        </div>
                    ))}
                </section>
            )}
            {(page !== 1 || !grid) &&
                groups.map((data) => <Chapter key={data.list[0].id} {...{ data, db, page, open, start }} />)}
            {page !== 1 && !all.length && <p className="panel">这里暂时没有题目。</p>}
        </div>
    )
}

// 按作答时间回看独立草稿和题面批注。模考主观题的自评直接修改原作答记录。
export function HistoryView({ db, logs, save }) {
    return (
        <>
            {!logs.length && <p>还没有作答记录。</p>}
            {[...logs].reverse().map((x, i) => {
                const q = db.questions.find((q) => q.id === x.id)
                return (
                    <details key={i} open={i === 0}>
                        <summary>
                            <span className={x.ok ? 'yes' : 'no'}>{x.ok ? '正确' : '错误'}</span>　
                            {new Date(x.time).toLocaleString()} · {clock(x.seconds)}
                        </summary>
                        <h3>
                            <MathText text={q.text} />
                        </h3>
                        <Pictures q={q} />
                        <p>
                            你的答案　
                            <MathText text={display(q, x, x.value) || '未填写'} />
                        </p>
                        <Solution q={q} answer={display(q, x, q.answer)} />
                        {q.type >= 4 && (
                            <Grader
                                key={x.run + '-' + x.id}
                                q={q}
                                item={x}
                                save={save}
                                apply={(score) => {
                                    x.acceptedScore = score
                                    x.ok = score >= 60
                                    save()
                                }}
                            />
                        )}
                        {x.acceptedScore != null && <p>已采纳 {x.acceptedScore} / 100</p>}
                        {(q.type >= 3 || !q.answer) && (
                            <button
                                className="soft"
                                onClick={() => {
                                    delete x.acceptedScore
                                    x.ok = !x.ok
                                    save()
                                }}
                            >
                                修正判分
                            </button>
                        )}
                        {x.ink.length > 0 && (
                            <>
                                <p>草稿</p>
                                <Sheet lines={x.ink} readonly />
                            </>
                        )}
                        {x.sheets?.map((lines, i) => (
                            <Sheet key={i} lines={lines} readonly />
                        ))}
                        {x.note.length > 0 && (
                            <>
                                <p>批注</p>
                                <Sheet lines={x.note} readonly />
                            </>
                        )}
                    </details>
                )
            })}
        </>
    )
}
export function Statistics({ db, open }) {
    const [tab, setTab] = useState(0)
    const list = db.logs.filter((x) => day(0, x.time) >= day(1 - [7, 30, 365][tab]))
    const bars = Array.from({ length: [7, 30, 12][tab] }, (_, i) => {
        const t = new Date()
        t.setDate(1)
        t.setMonth(t.getMonth() + i - 11)
        const label = tab === 2 ? day(0, t).slice(0, 7) : day(i - [6, 29][tab])
        const logs = list.filter((x) => day(0, x.time).startsWith(label))
        return { label, n: logs.length, rate: percent(logs) }
    })
    return (
        <div className="stack">
            <div className="panel">
                <Metrics logs={db.logs} />
            </div>
            <div className="panel">
                <div className="line wrap">
                    <h2>刷题量</h2>
                    <Glass
                        label="统计周期"
                        items={['近 7 天', '近 30 天', '近一年']}
                        index={tab}
                        onPick={setTab}
                    />
                    <span className="grow" />共 {list.length} 题 · 正确率 {percent(list)}
                </div>
                <div className="bars">
                    {bars.map((b) => (
                        <div key={b.label} title={b.label + ' 正确率 ' + b.rate}>
                            {b.n}
                            <i style={{ height: (100 * b.n) / Math.max(1, ...bars.map((x) => x.n)) }} />
                            {b.label.slice(-2)}
                        </div>
                    ))}
                </div>
            </div>
            <Insights db={db} groups={chapters(db)} bars={bars} open={open} />
            <div className="panel">
                <h2>练习记录</h2>
                {[...new Set(db.logs.map((x) => x.run))].reverse().map((id) => {
                    const logs = db.logs.filter((x) => x.run === id)
                    return (
                        <div className="row" key={id}>
                            <b>{new Date(id).toLocaleString()}</b>
                            <div className="grow" />
                            {logs.length} 题 · {percent(logs)} ·{' '}
                            {clock(logs.reduce((n, x) => n + x.seconds, 0))}
                            <button className="soft" onClick={() => open('logs', id)}>
                                回顾
                            </button>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
