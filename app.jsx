import { toast } from './feedback.js'
import { Feedback } from './Feedback.jsx'
import { Notebook } from './Notebook'
import { Discover, Entry, Welcome, useArchive } from './Discover'
import { Sprint } from './Sprint'
import { restoreCloud } from './cloud-client'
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
    ArrowUpCircle,
} from 'lucide-react'
import { makeRun, correct, manualAnswer, record, percent, clock } from './model'
import { Home } from './Home'
import { Glass } from './Glass'
import { Practice } from './Practice'
import { Library, Setup, Statistics, HistoryView, Chapter } from './Library'
import { Exams, Settings } from './Settings'
import { Importer } from './Import'
import './style.css'
import './extra.css'
import './profile.css'
import './format.css'
import './phone.css'
import { PhoneMenu, usePhone } from './Phone'
import { CircleHelp, UserRound } from 'lucide-react'
import { loadProfile, saveProfile, session, spaceName, setSessionListener, refreshSession } from './accounts'
import { Avatar, Profile, Login, BindGithub, Editor } from './Profile'
import { Appearance, ThemePicker, Backdrop, useAppearance } from './Appearance'
import { UpdateDialog, checkUpdate } from './Updates'
import { loadUpdatePrefs, shouldAutoCheck } from './updater'

const titles = [
    '学习首页',
    '我的题库',
    '智能复习',
    '错题本',
    '我的收藏',
    '学习统计',
    '设置',
    '个人中心',
    '个性化',
]
const icons = [House, LibraryBig, CalendarCheck2, BookmarkX, Star, ChartColumn]
const heads = {
    find: '全局搜索',
    guide: '使用指南',
    trash: '回收站',
    manage: '编辑与移动',
    chapter: '章节题目',
    print: '打印预览',
    setup: '新建练习',
    sprint: '智能期末冲刺',
    notebook: '手写笔记',
    exam: '考试倒计时',
    import: '导入题库',
    history: '历史作答',
    logs: '练习回顾',
    result: '练习完成',
    ai: 'AI 助手',
    card: '答题卡',
    hand: '提交试卷',
    theme: '切换主题',
    sponsor: '赞赏作者',
    login: '登录 StudyFlow',
    bind: '绑定 GitHub',
    password: '更改本机密码',
    editor: '编辑资料',
    update: '发现新版本',
}
const initial = { theme: 0, dark: false, font: 18, spacing: 1.7, split: true, left: false }

// 保存当前空间，不把演示记录混进个人学习统计。
function persist(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value))
    } catch {
        toast('本地保存失败，请在设置中导出备份，避免记录丢失。')
    }
}
function PhoneNav({ page, go, open, pref, setPref }) {
    const links = ['首页', '题库', '复习', '错题']
    return (
        <nav className="phoneNav" aria-label="主导航">
            {links.map((label, i) => {
                const Icon = icons[i]
                return (
                    <button key={label} aria-label={titles[i]} aria-current={page === i ? 'page' : undefined}
                        onClick={() => go(i)}>
                        <Icon />{label}
                    </button>
                )
            })}
            <PhoneMenu title="更多" active={page >= links.length}>
                <button onClick={() => go(7)}><UserRound />个人中心</button>
                <button onClick={() => go(4)}><Star />我的收藏</button>
                <button onClick={() => go(5)}><ChartColumn />学习统计</button>
                <button onClick={() => open('theme')}><Palette />切换主题</button>
                <button onClick={() => setPref({ ...pref, night: 0, dark: !pref.dark })}>
                    {pref.dark ? <Sun /> : <Moon />}{pref.dark ? '浅色模式' : '深色模式'}
                </button>
                <button onClick={() => open('guide')}><CircleHelp />使用指南</button>
                <button onClick={() => go(6)}><Settings2 />设置</button>
            </PhoneMenu>
        </nav>
    )
}

function Side({ page, go, space, open, profile }) {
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
                label="导航" labels={titles}
                items={icons.map((Icon, i) => (
                    <>
                        <Icon />
                        <span>{titles[i]}</span>
                    </>
                ))}
                index={page >= 6 ? -1 : page}
                vertical
                onPick={go}
            />
            <div className="grow" />
            <button className="sideBtn" aria-label="AI 助手" title="AI 助手" onClick={() => open('ai')}>
                <Sparkles />
                <span>AI 助手</span>
            </button>
            <button
                className={'sideBtn ' + (page === 6 ? 'soft' : '')}
                aria-label="设置"
                title="设置"
                onClick={() => go(6)}
            >
                <Settings2 />
                <span>设置</span>
            </button>
            <button className="account" aria-label="个人中心" onClick={() => go(7)}>
                <Avatar profile={profile} />
                <div className="grow">
                    <b>{profile.nickname}</b>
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
            <div
                className={
                    'stack popup ' + (name === 'ai' ? 'assistant ' : '') + (name === 'import' ? 'importPopup' : '')
                }
            >
                {name !== 'import' && (
                    <div className="line">
                        <h2>{name === 'sponsor' ? data.name + '赞赏码' : heads[name]}</h2>
                        <div className="grow" />
                        <button title="关闭" onClick={() => open('')}>
                            <X />
                        </button>
                    </div>
                )}
                {name === 'sponsor' && (
                    <img className="expandedCode" alt={data.name + '赞赏码'} src={data.image} />
                )}
                {name === 'theme' && <ThemePicker {...api} />}
                {(name === 'login' || name === 'password') && <Login {...api} />}
                {name === 'bind' && <BindGithub {...api} />}
                {name === 'editor' && <Editor {...api} />}
                {name === 'update' && <UpdateDialog {...api} data={data} />}
                {name === 'exam' && <Exams {...api} data={data} />}
                {['guide','trash','find'].includes(name) && <Discover name={name} {...api} />}
                {name === 'sprint' && <Sprint {...api} />}
                {name === 'notebook' && <Notebook {...api} data={data} />}
                {name === 'setup' && <Setup {...api} data={data} />}
                {name === 'import' && <Importer {...api} path={data || ''} />}
                {name === 'chapter' && <Chapter {...api} data={data} expanded />}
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
                                {logs
                                    .reduce((sum, x) => {
                                        const full = data.prefs.weights
                                            ? x.points
                                            : data.prefs.total / logs.length
                                        return (
                                            sum +
                                            full *
                                                (x.acceptedScore != null
                                                    ? x.acceptedScore / 100
                                                    : Number(x.ok))
                                        )
                                    }, 0)
                                    .toFixed(1)}
                                / {data.prefs.total}
                            </h2>
                        )}
                        <p>
                            共 {data.items.length} 题　已判分 {logs.length} 题　正确率 {percent(logs)}
                        </p>
                        {data.mode === 6 && (
                            <p>主观题和公式填空题先记为未得分，请展开下方记录自行判分。</p>
                        )}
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
// 首页与书页动画同时加载。等两者都完成再淡出，切换账号不重复播放。
async function revealApp() {
    const cover = document.getElementById('launch')
    if (!cover) return
    const motions = cover.getAnimations({ subtree: true })
    await Promise.allSettled(motions.map((motion) => motion.finished))
    if (motions.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await cover.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 220,
            easing: 'ease-out',
            fill: 'forwards',
        }).finished
    }
    cover.remove()
}

function App({ initialDb, identity, firstSpace, spaceKey, prefKey, initialProfile }) {
    useLayoutEffect(() => {
        revealApp()
    }, [])
    const [profile, changeProfile] = useState(initialProfile)
    async function edit(changes) {
        const next = { ...profile, ...changes }
        await saveProfile(identity, next)
        changeProfile(next)
    }
    useEffect(() => {
        function checkExpiry() {
            if (identity && Date.now() >= identity.expires) {
                refreshSession()
            }
        }
        const timer = setInterval(checkExpiry, 10000)
        document.addEventListener('visibilitychange', checkExpiry)
        return () => {
            clearInterval(timer)
            document.removeEventListener('visibilitychange', checkExpiry)
        }
    }, [identity])
    const [space, setSpace] = useState(firstSpace)
    const [db, setDb] = useState(initialDb)
    const scope = spaceName(identity, space)
    const [saved, update] = useState(() => ({ ...initial, ...JSON.parse(localStorage.getItem(prefKey)) }))
    const [now, tick] = useState(Date.now)
    const { pref, style, wallpaper } = useAppearance(saved, profile, now)
    useEffect(() => {
        window.StudyDevice?.immersive(!!pref.immersive)
    }, [pref.immersive])
    useEffect(() => {
        window.StudyDevice?.orientation?.(pref.orientation || 0)
    }, [pref.orientation])
    const phone = usePhone()
    const [page, go] = useState(0)
    const [mini, collapse] = useState(false)
    const [modal, show] = useState({})
    const [run, setRun] = useState(null)
    const archive = useArchive(scope, db, setDb, open)
    useEffect(() => {
        function shortcut(e) {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && db && !run && !modal.name) {
                e.preventDefault()
                open('find')
            }
        }
        window.addEventListener('keydown', shortcut)
        return () => window.removeEventListener('keydown', shortcut)
    }, [db, run, modal.name])
    const [timer, setTimer] = useState({ left: 1500, min: 25, until: 0 })
    const [updateInfo, setUpdateInfo] = useState(null)
    const [updateState, setUpdateState] = useState({ phase: '', received: 0, total: 0, message: '' })
    useEffect(() => {
        window.studyUpdateProgress = (payload) => setUpdateState(payload)
        return () => {
            delete window.studyUpdateProgress
        }
    }, [])
    useEffect(() => {
        if (!shouldAutoCheck()) return
        const id = setTimeout(() => {
            checkUpdate()
                .then((info) => {
                    if (info.hasUpdate && info.version !== loadUpdatePrefs().dismissed) {
                        setUpdateInfo(info)
                    }
                })
                .catch(() => {})
        }, 4000)
        return () => clearTimeout(id)
    }, [])
    const date = new Date(now)
    function open(name, data) {
        show({ name, data })
    }
    function setPref(p) {
        update(p)
        persist(prefKey, p)
    }
    function save() {
        const next = { ...db }
        setDb(next)
        store(scope, next)
        return next
    }
    async function switchSpace(id) {
        const next = await loadSpace(spaceName(identity, id))
        setSpace(id)
        persist(spaceKey, id)
        setDb(next)
    }
    async function restore(copy) {
        await preserve(scope, db, '恢复或同步前')
        await store(scope, copy)
        setDb(copy)
    }
    const service = useSync(db, space, Boolean(run || modal.name), restore, scope)
    useEffect(() => {
        window.studyBack = () => {
            const overlay = document.querySelector('.sfModal[open], .sfPopover[open]')
            if (overlay) {
                overlay.dispatchEvent(new Event('cancel', { cancelable: true }))
                return true
            }
            const sheet = document.querySelector('.importSheet[open]')
            if (sheet) {
                sheet.dispatchEvent(new Event('cancel', { cancelable: true }))
                return true
            }
            if (modal.name === 'import' && window.studyImportBack?.()) return true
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
                    ...record(r, item, !manualAnswer(q) && correct(q, item.value)),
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
        phone,
        ...archive,
        ...service,
        scope,
        profile,
        edit,

        identity,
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
        updateInfo,
        setUpdateInfo,
        updateState,
        setUpdateState,
    }
    return (
        <div
            style={style}
            className={
                'app t' +
                pref.theme +
                (pref.dark ? ' dark' : '') +
                (mini ? ' mini' : '') +
                (wallpaper || pref.theme >= 5 ? ' scenic' : pref.opacity ? ' customOpacity' : '')
            }
        >
            <Backdrop {...{ pref, wallpaper }} />
            {run ? (
                <Practice {...api} />
            ) : (
                <>
                    {!phone && <Side {...api} />}
                    <main key={page}>
                        <header>
                            <button title="折叠侧栏" onClick={() => collapse(!mini)}>
                                <PanelLeft />
                            </button>
                            <h2>{titles[page]}</h2>
                            <div className="grow" />
                            <Entry open={open} phone={phone} />
                            {phone && <button title="AI 助手" onClick={() => open('ai')}><Sparkles /></button>}
                            {updateInfo?.hasUpdate && (
                                <button className="soft" onClick={() => open('update', updateInfo)}>
                                    <ArrowUpCircle size={17} />
                                    {phone ? '更新' : '新版本 v' + updateInfo.version}
                                </button>
                            )}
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
                            <button
                                title="深色模式"
                                onClick={() => setPref({ ...pref, night: 0, dark: !pref.dark })}
                            >
                                {pref.dark ? <Sun /> : <Moon />}
                            </button>
                        </header>
                        {page === 0 && <Welcome key={scope} {...api} />}
                        {page === 0 && <Home {...api} {...{ timer, setTimer }} now={Date.now()} />}
                        {page > 0 && page < 5 && <Library {...api} />}
                        {page === 5 && <Statistics {...api} />}
                        {page === 6 && <Settings {...api} />}
                        {page === 7 && <Profile {...api} />}
                        {page === 8 && <Appearance {...api} />}
                    </main>
                    {phone && <PhoneNav {...api} />}
                </>
            )}
            <Feedback db={run ? null : db} popup={modal.name} />
            {modal.name && <Popup key={modal.name} {...modal} api={api} />}
        </div>
    )
}
const root = createRoot(document.getElementById('root'))
let bootSerial = 0
let listening = false

async function boot() {
    if (!listening) {
        listening = true
        setSessionListener(() => boot())
        window.addEventListener('storage', (e) => {
            if (e.key === 'studyflow.loginChange') boot()
        })
    }
    const identity = await session()
    restoreCloud(identity)
    const prefix = 'studyflow.' + (identity ? identity.id + '.' : '')
    const spaceKey = prefix + 'space'
    const prefKey = prefix + 'pref'
    const firstSpace =
        JSON.parse(localStorage.getItem(spaceKey)) || (identity || window.StudyDevice ? 'user' : 'demo')
    const initialDb = await loadSpace(spaceName(identity, firstSpace))
    const initialProfile = await loadProfile(identity)
    root.render(
        <App
            key={++bootSerial}
            {...{ identity, firstSpace, spaceKey, prefKey, initialDb, initialProfile }}
        />,
    )
}
boot().catch((e) => {
    document.getElementById('launch')?.remove()
    document.getElementById('root').textContent = '学习数据无法读取，请检查本地存储权限。' + e.message
})
