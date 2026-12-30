import { Manage, PrintBook } from './Organize'
import { loadSpace, store, preserve } from './store'
import { Assistant, useSync } from './Services'
import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
    House,
    LibraryBig,
    CalendarCheck2,
    BookmarkX,
    Star,
    ChartColumn,
    Settings2,
    Sparkles,
    CalendarDays,
    Palette,
    Moon,
    Sun,
    X,
    ChevronsUpDown,
    PanelLeft,
    Timer,
} from 'lucide-react'
import { makeRun, correct, record, percent, clock } from './model'
import { Home } from './Home'
import { Glass } from './Glass'
import { Practice } from './Practice'
import { Library, Setup, Statistics, HistoryView } from './Library'
import { Exams, Settings } from './Settings'
import { Importer } from './Import'
import './style.css'
import './extra.css'

const titles = ['学习首页', '我的题库', '智能复习', '错题本', '我的收藏', '学习统计', '设置']
const icons = [House, LibraryBig, CalendarCheck2, BookmarkX, Star, ChartColumn]
const heads = {
    manage: '编辑与移动',
    print: '打印预览',
    setup: '新建练习',
    exam: '考试倒计时',
    import: '导入题库',
    history: '历史作答',
    logs: '练习回顾',
    result: '练习完成',
    ai: 'AI 助手',
    card: '答题卡',
    hand: '提交试卷',
    theme: '切换主题',
}
const initial = { theme: 0, dark: false, font: 18, spacing: 1.7, split: true, left: false }
const spaceKey = 'studyflow.space'
const prefKey = 'studyflow.pref'
const firstSpace = JSON.parse(localStorage.getItem(spaceKey)) || (window.StudyDevice ? 'user' : 'demo')

// 保存当前空间，不把演示记录混进个人学习统计。
function persist(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value))
    } catch {
        alert('本地保存失败，请在设置中导出备份，避免记录丢失。')
    }
}
function Side({ page, go, space, open }) {
    return (
        <aside>
            <div className="brand">
                <svg viewBox="0 0 40 40" width="38" height="38">
                    <path fill="#89caff" d="M2 16 20 8l18 8v13l-18 8-18-8z" />
                    <path fill="#4c97ff" d="m2 12 18-8 18 8v12l-18 8-18-8z" />
                    <path fill="#285feb" d="M2 9q7-3 18 4 10-7 18-4v11q-9-1-18 6-9-7-18-6z" />
                    <path fill="white" d="m9 13 11 5 11-5v3l-11 5-11-5z" />
                </svg>
                <strong>StudyFlow</strong>
            </div>
            <Glass
                label="导航"
                items={icons.map((Icon, i) => (
                    <>
                        <Icon />
                        <span>{titles[i]}</span>
                    </>
                ))}
                index={page === 6 ? -1 : page}
                vertical
                onPick={go}
            />
            <div className="grow" />
            <button className="sideBtn" onClick={() => open('ai')}>
                <Sparkles />
                <span>AI 助手</span>
            </button>
            <button className={'sideBtn ' + (page === 6 ? 'soft' : '')} onClick={() => go(6)}>
                <Settings2 />
                <span>设置</span>
            </button>
            <button className="account" onClick={() => go(6)}>
                <span className="avatar">T</span>
                <div className="grow">
                    <b>Tsuki</b>
                    <p>{space === 'demo' ? '示例空间' : '个人空间'}</p>
                </div>
                <ChevronsUpDown size={16} />
            </button>
        </aside>
    )
}

function Popup({ name, data, api }) {
    const { db, open, finish, pref, setPref, save } = api
    const dialog = useRef()
    useLayoutEffect(() => {
        dialog.current.showModal()
    }, [])
    const logs = name === 'result' ? db.logs.filter((x) => x.run === data.id) : []
    return (
        <dialog
            ref={dialog}
            onCancel={() => open('')}
            onClick={(e) => {
                if (e.target === dialog.current) {
                    open('')
                }
            }}
        >
            <div className={'stack popup ' + (name === 'ai' ? 'assistant' : '')}>
                <div className="line">
                    <h2>{heads[name]}</h2>
                    <div className="grow" />
                    <button title="关闭" onClick={() => open('')}>
                        <X />
                    </button>
                </div>
                {name === 'theme' && (
                    <Glass
                        label="界面主题"
                        items={['极简白', '纸上时光', '墨白', '灵动', '青柠']}
                        index={pref.theme}
                        onPick={(theme) => setPref({ ...pref, theme })}
                    />
                )}
                {name === 'exam' && <Exams {...api} data={data} />}
                {name === 'setup' && <Setup {...api} data={data} />}
                {name === 'import' && <Importer {...api} path={data || ''} />}
                {name === 'manage' && <Manage {...api} data={data} />}
                {name === 'print' && <PrintBook {...api} data={data} />}
                {name === 'card' && <div className="grid">{data}</div>}
                {name === 'hand' && (
                    <>
                        <p>
                            还有 {data.items.filter((it) => !it.value).length}{' '}
                            题未填写文字或选项。现在交卷吗？
                        </p>
                        <button className="primary" onClick={() => finish(data)}>
                            确认交卷
                        </button>
                    </>
                )}
                {name === 'ai' && <Assistant {...api} />}
                {name === 'result' && (
                    <>
                        {data.mode === 6 && (
                            <h2>
                                得分{' '}
                                {(data.prefs.weights
                                    ? logs.reduce((s, x) => s + (x.ok ? x.points : 0), 0)
                                    : (data.prefs.total * logs.filter((x) => x.ok).length) / logs.length
                                ).toFixed(1)}
                                / {data.prefs.total}
                            </h2>
                        )}
                        <p>
                            共 {data.items.length} 题　已判分 {logs.length} 题　正确率 {percent(logs)}
                        </p>
                        {data.mode === 6 && <p>主观题先记为未得分，请展开下方记录自行判分。</p>}
                        <button className="primary" onClick={() => open('')}>
                            完成
                        </button>
                        <HistoryView {...{ db, logs, save }} />
                    </>
                )}
                {['history', 'logs'].includes(name) && (
                    <HistoryView
                        {...{ db, save }}
                        logs={db.logs.filter((x) => (name === 'history' ? x.id === data.id : x.run === data))}
                    />
                )}
            </div>
        </dialog>
    )
}

// 当前练习由 run 引用，退出只移除视图，结束才归档。所有修改通过 save 落盘。
function App({ initialDb }) {
    const [space, setSpace] = useState(firstSpace)
    const [db, setDb] = useState(initialDb)
    const [pref, update] = useState(() => JSON.parse(localStorage.getItem(prefKey)) || initial)
    useEffect(() => {
        window.StudyDevice?.immersive(!!pref.immersive)
    }, [pref.immersive])
    const [page, go] = useState(0)
    const [mini, collapse] = useState(false)
    const [modal, show] = useState({})
    const [run, setRun] = useState(null)
    const [now, tick] = useState(Date.now)
    const [timer, setTimer] = useState({ left: 1500, min: 25, until: 0 })
    const date = new Date(now)
    function open(name, data) {
        show({ name, data })
    }
    function setPref(p) {
        update(p)
        persist(prefKey, p)
    }
    function save() {
        setDb({ ...db })
        store(space, db)
    }
    async function switchSpace(id) {
        const next = await loadSpace(id)
        setSpace(id)
        persist(spaceKey, id)
        setDb(next)
    }
    async function restore(copy) {
        await preserve(space, db, '恢复或同步前')
        await store(space, copy)
        setDb(copy)
    }
    const service = useSync(db, space, Boolean(run || modal.name), restore)
    useEffect(() => {
        window.studyBack = () => {
            if (modal.name) {
                open('')
            } else if (run) {
                leave()
            } else if (page) {
                go(0)
            } else {
                return false
            }
            return true
        }
    })
    function resume(r) {
        db.runs = [r, ...db.runs.filter((x) => x.id !== r.id)]
        setRun(r)
        open('')
        save()
    }
    function start(list, mode, prefs) {
        resume(makeRun(list, mode, prefs))
    }
    function leave() {
        setRun(null)
        save()
    }
    function finish(r) {
        if (r.mode === 6) {
            for (const item of r.items) {
                const q = db.questions.find((x) => x.id === item.id)
                db.logs.push({
                    ...record(r, item, q.type < 4 && !!q.answer && correct(q, item.value)),
                    points: r.prefs.weights?.[q.type],
                })
            }
        }
        db.runs = db.runs.filter((x) => x.id !== r.id)
        leave()
        open('result', r)
    }
    useEffect(() => {
        const id = setInterval(() => {
            const time = Date.now()
            if (run || timer.until || time % 60000 < 1000) {
                tick(time)
            }
            if (run && !document.hidden) {
                const item = run.items[run.at]
                if (!db.logs.some((x) => x.run === run.id && x.id === item.id)) {
                    item.seconds++
                }
            }
        }, 1000)
        return () => clearInterval(id)
    }, [run, db.logs, timer.until])
    const api = {
        ...service,
        db,
        save,
        open,
        go,
        start,
        resume,
        pref,
        setPref,
        run,
        leave,
        finish,
        page,
        space,
        switchSpace,
        restore,
    }
    return (
        <div
            style={pref.accent ? { '--blue': pref.accent } : undefined}
            className={'app t' + pref.theme + (pref.dark ? ' dark' : '') + (mini ? ' mini' : '')}
        >
            {run ? (
                <Practice {...api} />
            ) : (
                <>
                    <Side {...api} />
                    <main key={page}>
                        <header>
                            <button title="折叠侧栏" onClick={() => collapse(!mini)}>
                                <PanelLeft />
                            </button>
                            <h2>{titles[page]}</h2>
                            <div className="grow" />
                            {timer.until > 0 && (
                                <button className="soft digits" onClick={() => go(0)}>
                                    <Timer />
                                    {clock(Math.max(0, Math.ceil((timer.until - now) / 1000)))}
                                </button>
                            )}
                            <small className="line date">
                                <CalendarDays size={17} />
                                {date.toLocaleDateString('zh-CN', {
                                    year: 'numeric',
                                    month: 'long',
                                    day: 'numeric',
                                    weekday: 'long',
                                })}
                            </small>
                            <button title="切换主题" onClick={() => open('theme')}>
                                <Palette />
                            </button>
                            <button title="深色模式" onClick={() => setPref({ ...pref, dark: !pref.dark })}>
                                {pref.dark ? <Sun /> : <Moon />}
                            </button>
                        </header>
                        {page === 0 && <Home {...api} {...{ timer, setTimer }} now={Date.now()} />}
                        {page > 0 && page < 5 && <Library {...api} />}
                        {page === 5 && <Statistics {...api} />}
                        {page === 6 && <Settings {...api} />}
                    </main>
                </>
            )}
            {modal.name && <Popup key={modal.name} {...modal} api={api} />}
        </div>
    )
}
loadSpace(firstSpace)
    .then((initialDb) => {
        createRoot(document.getElementById('root')).render(<App initialDb={initialDb} />)
    })
    .catch((e) => {
        document.getElementById('root').textContent = '学习数据无法读取，请检查本地存储权限。' + e.message
    })
