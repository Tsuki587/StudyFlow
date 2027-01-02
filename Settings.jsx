import { modal } from './feedback.js'
import { ThemePicker } from './Appearance'
import { UpdateSection } from './Updates'
import { useState } from 'react'
import { Glass } from './Glass'
import {
    Plus,
    Download,
    Upload,
    Moon,
    BookOpen,
    Palette,
    Sparkles,
    Cloud,
    RefreshCw,
    Heart,
    MessageSquare,
} from 'lucide-react'
import { valid, exportFile, snapshots } from './store'
import { Services } from './Services'
import { Models } from './Models'
import { Support } from './Support'
import './settings.css'

const categories = [
    [BookOpen, '学习与备份'],
    [Palette, '外观与书写'],
    [Sparkles, 'AI 讲解'],
    [Cloud, '多设备同步'],
    [RefreshCw, '应用更新'],
    [MessageSquare, '问题反馈'],
    [Heart, '赞赏作者'],
]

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

export function Settings({
    go,
    open,

    scope,
    pref,
    setPref,
    db,
    save,
    space,
    switchSpace,
    restore,
    syncNow,
    status,
    updateInfo,
    setUpdateInfo,
}) {
    const [tab, select] = useState(0)
    const [msg, set] = useState('')
    const [copies, list] = useState([])
    function backup() {
        exportFile('StudyFlow-' + space + '-' + Date.now() + '.json', { version: 1, db })
    }
    async function load(file) {
        try {
            const copy = JSON.parse(await file.text())
            if (copy.version !== 1 || !valid(copy.db)) {
                throw Error()
            }
            if (await modal('恢复备份', '恢复会替换当前空间的题库和记录。确定继续？', '替换', 'danger')) {
                await restore(copy.db)
                set('已恢复 ' + copy.db.questions.length + ' 道题。')
            }
        } catch {
            set('无法读取，请选择 StudyFlow 导出的有效备份。')
        }
    }
    return (
        <div className="settingsLayout">
            <nav className="panel settingsNav" aria-label="设置分类">
                <Glass
                    vertical
                    label="设置标签"
                    items={categories.map(([Icon, name]) => (
                        <>
                            <Icon />
                            <span>{name}</span>
                        </>
                    ))}
                    index={tab}
                    onPick={select}
                />
            </nav>
            <div className="settingsContent">
                {tab === 1 && (
                    <section className="panel stack">
                        <h2>外观与书写</h2>
                        <ThemePicker {...{ go, open, pref, setPref }} />
                        <div className="line wrap">
                            <label className="line">
                                <input
                                    type="checkbox"
                                    checked={pref.dark}
                                    onChange={() => setPref({ ...pref, night: 0, dark: !pref.dark })}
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
                                草稿纸放在左侧（竖屏在上方）
                            </label>
                            <label className="line">
                                <input
                                    type="checkbox"
                                    checked={!pref.disableSwipe}
                                    onChange={() => setPref({ ...pref, disableSwipe: !pref.disableSwipe })}
                                />
                                左右滑动切题
                            </label>
                        </div>
                        <b>屏幕方向</b>
                        <Glass
                            label="屏幕方向"
                            items={['跟随系统', '锁定横屏', '锁定竖屏']}
                            index={pref.orientation || 0}
                            onPick={(orientation) => setPref({ ...pref, orientation })}
                        />
                        <div className="line wrap">
                            <label className="line">
                                强调色
                                <input
                                    type="color"
                                    value={pref.accent || '#326df4'}
                                    onChange={(e) => setPref({ ...pref, accent: e.target.value })}
                                />
                            </label>
                            <button onClick={() => setPref({ ...pref, accent: '' })}>跟随主题</button>
                            <button
                                className="soft"
                                onClick={() => {
                                    if (window.StudyDevice) {
                                        setPref({ ...pref, immersive: !pref.immersive })
                                    } else if (document.fullscreenElement) {
                                        document.exitFullscreen()
                                    } else {
                                        document.documentElement.requestFullscreen()
                                    }
                                }}
                            >
                                {pref.immersive ? '退出沉浸模式' : '切换沉浸全屏'}
                            </button>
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
                    </section>
                )}
                {tab === 0 && (
                    <div className="stack">
                        <section className="panel stack">
                            <div className="line">
                                <h2 className="grow">学习空间</h2>
                                <button className="soft" onClick={() => go(7)}>
                                    个人中心
                                </button>
                            </div>
                            <Glass
                                items={['示例空间', '个人空间']}
                                label="学习空间"
                                index={space === 'demo' ? 0 : 1}
                                onPick={(i) => {
                                    list([])
                                    set('')
                                    switchSpace(i ? 'user' : 'demo')
                                }}
                            />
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
                            <h2>本地备份</h2>
                            <p>两个空间各自保存在本机。卸载或清除应用数据前请导出备份。</p>
                            <p>每天首次保存时自动备份。恢复前自动保存当前副本。</p>
                            <button className="soft" onClick={async () => list(await snapshots(scope))}>
                                查看本地快照
                            </button>
                            {copies.map((c, i) => (
                                <div className="line" key={i}>
                                    <span className="grow">
                                        {c.date} · {c.reason || '自动备份'} · {c.db.questions.length} 题
                                    </span>
                                    <button
                                        onClick={async () => {
                                            if (await modal('恢复备份', '替换当前空间？', '替换', 'danger')) {
                                                restore(c.db)
                                            }
                                        }}
                                    >
                                        恢复
                                    </button>
                                </div>
                            ))}
                            <div className="line">
                                <button className="soft" onClick={backup}>
                                    <Download />
                                    导出备份
                                </button>
                                <label className="file soft">
                                    <Upload />
                                    恢复备份
                                    <input
                                        hidden
                                        type="file"
                                        accept=".json"
                                        onChange={(e) => load(e.target.files[0])}
                                    />
                                </label>
                            </div>
                            {msg && <p>{msg}</p>}
                        </section>
                    </div>
                )}
                <div hidden={tab !== 4}>
                    <UpdateSection {...{ updateInfo, setUpdateInfo, open }} />
                </div>
                <div hidden={tab !== 2}>
                    <Models />
                </div>
                <div hidden={tab !== 3}>
                    <Services {...{ space, syncNow, status }} />
                </div>
                <Support tab={tab} open={open} />
            </div>
        </div>
    )
}
