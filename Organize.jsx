import { useState } from 'react'
import { Folder, FolderPlus, FileDown, PenLine, Trash2, Printer } from 'lucide-react'
import { Editor } from './Import'
import { Sheet } from './Ink'
import { MathText, Pictures } from './Documents'
import { exportFile, preserve } from './store'
import { day, percent, days, progress, letters, newData } from './model'

// 文件夹采用相对路径。移动文件夹只改路径前缀，不改变题目 ID 或历史作答。
export function Folders({ db, save, path, enter }) {
    const dirs = db.folders || []
    const children = dirs.filter((d) => d.split('/').slice(0, -1).join('/') === path)
    function add() {
        const name = prompt('新文件夹名称')?.trim()
        if (!name || name.includes('/')) {
            return
        }
        db.folders = [...new Set([...dirs, [path, name].filter(Boolean).join('/')])]
        save()
    }
    function rename() {
        const dest = prompt('新的完整路径，用 / 分隔层级', path)?.trim()
        if (!dest || dest === path || dest.startsWith(path + '/')) {
            return
        }
        const move = (v) => (v === path || v?.startsWith(path + '/') ? dest + v.slice(path.length) : v)
        const parents = dest.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))
        db.folders = [...new Set([...dirs.map(move), ...parents])]
        db.questions.forEach((q) => (q.folder = move(q.folder || '')))
        enter(dest)
        save()
    }
    return (
        <div className="line trail">
            <button className={!path ? 'soft' : ''} onClick={() => enter('')}>
                所有题库
            </button>
            {path &&
                path.split('/').map((v, i, a) => (
                    <button key={i} onClick={() => enter(a.slice(0, i + 1).join('/'))}>
                        / {v}
                    </button>
                ))}
            {path && (
                <button title="重命名或移动文件夹" onClick={rename}>
                    <PenLine />
                </button>
            )}
            {children.map((d) => (
                <button key={d} className="folder" onClick={() => enter(d)}>
                    <Folder />
                    {d.split('/').at(-1)}
                </button>
            ))}
            <button title="新建文件夹" onClick={add}>
                <FolderPlus />
                新建文件夹
            </button>
        </div>
    )
}

export function Manage({ db, data, save, open, space }) {
    const [first] = data
    const [chapter, set] = useState(first.chapter)
    const [folder, move] = useState(first.folder || '')
    const [subject, choose] = useState(first.subject)
    const [q, edit] = useState(first)
    const single = data.length === 1
    const ids = new Set(data.map((x) => x.id))
    const involved = db.runs.filter((r) => r.items.some((it) => ids.has(it.id)))
    function submit() {
        if (single && (!q.text.trim() || (q.type < 3 && q.opts.length < 2))) {
            alert('请填写题干和选项。')
            return
        }
        if (single && involved.length && JSON.stringify(q.opts) !== JSON.stringify(first.opts)) {
            alert('有进行中的练习，请先结束该练习再改选项。')
            return
        }
        for (const x of data) {
            if (single) {
                Object.assign(x, q)
            }
            Object.assign(x, { folder, subject, chapter })
        }
        save()
        open('')
    }
    async function remove() {
        if (
            !confirm(
                '删除 ' +
                    data.length +
                    ' 道题、关联作答和 ' +
                    involved.length +
                    ' 份进行中的练习？已保留恢复前快照。',
            )
        ) {
            return
        }
        await preserve(space, db, '删除题目前')
        db.questions = db.questions.filter((q) => !ids.has(q.id))
        db.logs = db.logs.filter((x) => !ids.has(x.id))
        db.runs = db.runs.filter((r) => !involved.includes(r))
        db.stars = db.stars.filter((id) => !ids.has(id))
        db.unsure = db.unsure.filter((id) => !ids.has(id))
        save()
        open('')
    }
    function download() {
        const copy = newData()
        copy.questions = data.map((q) => ({ ...q, folder: '' }))
        copy.subjects = db.subjects.filter((s) => s.id === first.subject)
        exportFile('StudyFlow-bank-' + Date.now() + '.json', { version: 1, bank: copy })
    }
    return (
        <>
            <label className="field">
                文件夹
                <select value={folder} onChange={(e) => move(e.target.value)}>
                    <option value="">根目录</option>
                    {db.folders?.map((f) => (
                        <option key={f}>{f}</option>
                    ))}
                </select>
            </label>
            <label className="field">
                科目
                <select value={subject} onChange={(e) => choose(+e.target.value)}>
                    {db.subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.name}
                        </option>
                    ))}
                </select>
            </label>
            {single ? (
                <Editor
                    q={{ ...q, chapter }}
                    edit={(patch) => {
                        if (patch.chapter !== undefined) {
                            set(patch.chapter)
                        }
                        edit({ ...q, ...patch })
                    }}
                />
            ) : (
                <label className="field">
                    章节
                    <input value={chapter} onChange={(e) => set(e.target.value)} />
                </label>
            )}
            <div className="line wrap">
                <button className="no" onClick={remove}>
                    <Trash2 />
                    删除
                </button>
                <button onClick={download}>
                    <FileDown />
                    导出题库
                </button>
                <div className="grow" />
                <button className="primary" disabled={!chapter.trim()} onClick={submit}>
                    保存修改
                </button>
            </div>
        </>
    )
}

// 打印使用本次筛选结果，默认带最近一次作答的笔迹。
export function PrintBook({ db, data }) {
    const [answers, toggle] = useState(true)
    const [ink, notes] = useState(true)
    return (
        <>
            <div className="line wrap">
                <label>
                    <input type="checkbox" checked={answers} onChange={() => toggle(!answers)} /> 附答案解析
                </label>
                <label>
                    <input type="checkbox" checked={ink} onChange={() => notes(!ink)} /> 附手写记录
                </label>
                <button
                    className="primary"
                    onClick={() => (window.StudyDevice ? window.StudyDevice.printPage() : window.print())}
                >
                    <Printer />
                    打印或另存 PDF
                </button>
            </div>
            <div className="printBook">
                {data.map((q, i) => {
                    const x = db.logs.findLast((x) => x.id === q.id)
                    return (
                        <section key={q.id}>
                            <h3>
                                {i + 1}. <MathText text={q.text} />
                            </h3>
                            <Pictures q={q} />
                            {q.opts.map((opt, j) => (
                                <div key={j}>
                                    {letters[j]}. <MathText text={opt} />
                                </div>
                            ))}
                            {answers && (
                                <article>
                                    参考答案　
                                    <MathText text={q.answer} />
                                    <p>
                                        <MathText text={q.why} />
                                    </p>
                                </article>
                            )}
                            {ink && x?.note.length > 0 && (
                                <>
                                    <p>批注</p>
                                    <Sheet lines={x.note} readonly />
                                </>
                            )}
                            {ink && x?.ink.length > 0 && (
                                <>
                                    <p>草稿</p>
                                    <Sheet lines={x.ink} readonly />
                                </>
                            )}
                            {ink && x?.sheets?.map((lines, i) => <Sheet key={i} lines={lines} readonly />)}
                        </section>
                    )
                })}
            </div>
        </>
    )
}

// 热力图按本地天统计。预测按最近七天每日答题数推算，明确区分做过与掌握。
export function Insights({ db, groups, bars, open }) {
    const counts = new Map()
    let seconds = 0
    for (const log of db.logs) {
        const date = day(0, log.time)
        counts.set(date, (counts.get(date) || 0) + 1)
        seconds += log.seconds
    }
    const dates = Array.from({ length: 182 }, (_, i) => day(i - 181))
    const worst = db.questions
        .map((q) => ({ q, n: progress(db, q).wrong }))
        .filter((x) => x.n)
        .sort((a, b) => b.n - a.n)
        .slice(0, 8)
    const trend = bars
        .map((b, i) => [(100 * i) / (bars.length - 1), 100 - parseInt(b.rate)])
        .filter((x) => Number.isFinite(x[1]))
    return (
        <>
            <section className="panel">
                <div className="line wrap">
                    <h2>正确率趋势</h2>
                    <span className="grow" />
                    累计 {Math.floor(seconds / 60)} 分钟 · 平均{' '}
                    {db.logs.length ? Math.round(seconds / db.logs.length) : 0} 秒 / 题
                </div>
                <svg viewBox="-2 -6 104 112" preserveAspectRatio="none" width="100%" height="105">
                    <polyline
                        fill="none"
                        stroke="var(--blue)"
                        strokeWidth="3"
                        vectorEffect="non-scaling-stroke"
                        points={trend.map((p) => p.join(',')).join(' ')}
                    />
                    {trend.map(([x, y]) => (
                        <ellipse key={x} fill="var(--blue)" rx=".5" ry="4" cx={x} cy={y} />
                    ))}
                </svg>
                <h3>近 26 周学习热力图</h3>
                <div className="heat">
                    {dates.map((d) => (
                        <i
                            key={d}
                            title={d + ' · ' + (counts.get(d) || 0) + ' 题'}
                            style={{
                                background: counts.has(d) ? 'var(--blue)' : 'var(--line)',
                                opacity: counts.has(d)
                                    ? 0.25 + 0.75 * Math.min(1, counts.get(d) / db.goal)
                                    : 1,
                            }}
                        />
                    ))}
                </div>
            </section>
            <section className="panel">
                <h2>科目与章节掌握程度</h2>
                {db.subjects
                    .filter((s) => db.questions.some((q) => q.subject === s.id))
                    .map((s) => {
                        const qs = db.questions.filter((q) => q.subject === s.id)
                        const logs = db.logs.filter((x) => qs.some((q) => q.id === x.id))
                        const rate = logs.filter((x) => day(0, x.time) >= day(-6)).length / 7
                        const attempted = new Set(logs.map((x) => x.id)).size
                        const predicted = Math.min(
                            100,
                            Math.round(((attempted + rate * days(s.date)) * 100) / qs.length),
                        )
                        return (
                            <details key={s.id} open>
                                <summary>
                                    {s.name} · 已练 {attempted}/{qs.length} · 正确率 {percent(logs)}
                                    {s.date &&
                                        days(s.date) >= 0 &&
                                        ' · 按近 7 天速度预计考前覆盖 ' + predicted + '%'}
                                </summary>
                                {groups
                                    .filter((g) => g.subject === s)
                                    .map((g, i) => {
                                        const done = g.list.filter((q) => progress(db, q).mastered).length
                                        return (
                                            <div className="row" key={i}>
                                                <span className="grow">{g.chapter}</span>
                                                <progress value={done} max={g.list.length} />
                                                掌握 {done}/{g.list.length}
                                                <button
                                                    className="soft"
                                                    onClick={() => open('setup', { list: g.list, mode: 7 })}
                                                >
                                                    冲刺
                                                </button>
                                            </div>
                                        )
                                    })}
                            </details>
                        )
                    })}
            </section>
            {worst.length > 0 && (
                <section className="panel">
                    <h2>高频错题</h2>
                    {worst.map(({ q, n }) => (
                        <div className="row" key={q.id}>
                            <span className="grow">{q.text}</span>
                            <button className="soft" onClick={() => open('history', q)}>
                                错 {n} 次
                            </button>
                        </div>
                    ))}
                </section>
            )}
        </>
    )
}
