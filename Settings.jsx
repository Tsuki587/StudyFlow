import { useState } from 'react'
import { Glass } from './Glass'
import { Plus, Download, Upload, Moon } from 'lucide-react'
import { newData } from './model'

export function Exams({ db, save, open, data }) {
    const [rows, set] = useState(data ? [data] : [...db.subjects, { id: Date.now(), name: '', date: '' }])
    function edit(row, patch) {
        set(rows.map((x) => (x.id === row.id ? { ...x, ...patch } : x)))
    }
    function submit() {
        const byId = new Map(db.subjects.map((s) => [s.id, s]))
        rows.filter((s) => s.name.trim()).forEach((s) => byId.set(s.id, s))
        db.subjects = [...byId.values()]
        save()
        open('')
    }
    return (
        <>
            <p>选择每门课的考试日期。清除日期可以隐藏倒计时。</p>
            {rows.map((s) => (
                <div className="line" key={s.id}>
                    <input
                        value={s.name}
                        placeholder="科目名称"
                        onChange={(e) => edit(s, { name: e.target.value })}
                    />
                    <input value={s.date} type="date" onChange={(e) => edit(s, { date: e.target.value })} />
                </div>
            ))}
            <div className="line">
                <button onClick={() => set([...rows, { id: Date.now(), name: '', date: '' }])}>
                    <Plus />
                    添加科目
                </button>
                <div className="grow" />
                <button className="primary" onClick={submit}>
                    保存日期
                </button>
            </div>
        </>
    )
}

// 备份只包含当前空间。恢复前核对题目引用、笔迹和作答类型，避免覆盖后不能再打开。
function valid(db) {
    const array = (k) => Array.isArray(db[k])
    if (
        !Object.keys(newData())
            .filter((k) => k !== 'goal')
            .every(array)
    ) {
        return false
    }
    const subjects = new Set(db.subjects.map((s) => s.id))
    const ids = new Set(db.questions.map((q) => q.id))
    const ink = (lines) =>
        Array.isArray(lines) && lines.every((l) => Array.isArray(l.points) && l.points.every(Array.isArray))
    const item = (x) => ids.has(x.id) && typeof x.value === 'string' && ink(x.ink) && ink(x.note)
    return (
        db.subjects.every((s) => typeof s.name === 'string' && typeof s.date === 'string') &&
        db.questions.every(
            (q) =>
                subjects.has(q.subject) &&
                Array.isArray(q.opts) &&
                typeof q.text === 'string' &&
                typeof q.answer === 'string' &&
                typeof q.chapter === 'string' &&
                typeof q.why === 'string',
        ) &&
        db.logs.every((x) => item(x) && Number.isFinite(x.time)) &&
        db.runs.every((r) => r.items[r.at] && r.items.every((x) => item(x) && Array.isArray(x.order)))
    )
}
export function Settings({ pref, setPref, db, save, space, switchSpace, restore }) {
    const [msg, set] = useState('')
    function backup() {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(
            new Blob([JSON.stringify({ version: 1, db })], { type: 'application/json' }),
        )
        link.download = 'StudyFlow-' + space + '-' + Date.now() + '.json'
        link.click()
        URL.revokeObjectURL(link.href)
    }
    async function load(file) {
        try {
            const copy = JSON.parse(await file.text())
            if (copy.version !== 1 || !valid(copy.db)) {
                throw Error()
            }
            if (confirm('恢复会替换当前空间的题库和记录。确定继续？')) {
                restore(copy.db)
                set('已恢复 ' + copy.db.questions.length + ' 道题。')
            }
        } catch {
            set('无法读取，请选择 StudyFlow 导出的有效备份。')
        }
    }
    return (
        <div className="stack">
            <section className="panel stack">
                <h2>外观与书写</h2>
                <Glass
                    label="界面主题"
                    items={['极简白', '纸上时光', '墨白', '灵动', '青柠']}
                    index={pref.theme}
                    onPick={(theme) => setPref({ ...pref, theme })}
                />
                <div className="line wrap">
                    <label className="line">
                        <input
                            type="checkbox"
                            checked={pref.dark}
                            onChange={() => setPref({ ...pref, dark: !pref.dark })}
                        />
                        <Moon size={17} />
                        深色模式
                    </label>
                    <label className="line">
                        <input
                            type="checkbox"
                            checked={pref.left}
                            onChange={() => setPref({ ...pref, left: !pref.left })}
                        />
                        草稿纸放在左侧
                    </label>
                </div>
                <label className="line">
                    题目字号
                    <input
                        type="range"
                        min="15"
                        max="26"
                        value={pref.font}
                        onChange={(e) => setPref({ ...pref, font: +e.target.value })}
                    />
                    {pref.font} px
                </label>
                <label className="line">
                    题目行距
                    <input
                        type="range"
                        min="1.3"
                        max="2.5"
                        step="0.1"
                        value={pref.spacing}
                        onChange={(e) => setPref({ ...pref, spacing: +e.target.value })}
                    />
                    {pref.spacing}
                </label>
                <label className="line">
                    每日目标
                    <input
                        type="number"
                        min="1"
                        value={db.goal}
                        onChange={(e) => {
                            db.goal = +e.target.value
                            save()
                        }}
                    />
                    题
                </label>
            </section>
            <section className="panel stack">
                <h2>学习空间</h2>
                <Glass
                    items={['示例空间', '个人空间']}
                    label="学习空间"
                    index={space === 'demo' ? 0 : 1}
                    onPick={(i) => switchSpace(i ? 'user' : 'demo')}
                />
                <p>两个空间分别保存在此浏览器中。清除浏览器数据前请先导出备份。</p>
                <h3>多设备迁移</h3>
                <p>自动同步尚未接入。可在另一台设备打开同一版本，再导入备份。恢复会替换所选空间。</p>
                <div className="line">
                    <button className="soft" onClick={backup}>
                        <Download />
                        导出备份
                    </button>
                    <label className="file soft">
                        <Upload />
                        恢复备份
                        <input hidden type="file" accept=".json" onChange={(e) => load(e.target.files[0])} />
                    </label>
                </div>
                {msg && <p>{msg}</p>}
            </section>
        </div>
    )
}
