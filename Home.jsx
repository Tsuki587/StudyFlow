import { useEffect, useState } from 'react'
import { Quote } from 'lucide-react'
import { builtIn, quoteDay, todayQuote } from './cloud/quotes.mjs'
import { cloudPost, connected, defaultHost } from './cloud-client'
import { Landscape } from './Landscape'
import {
    ArrowRight,
    ChevronRight,
    Plus,
    BookOpen,
    Network,
    Languages,
    ChartSpline,
    CalendarDays,
    Target,
    Clock,
    Flame,
    CircleCheck,
    Sun,
    PenLine,
    Play,
    Pause,
    RotateCcw,
    Timer,
    BookMarked,
} from 'lucide-react'
import { day, days, percent, progress, modes, clock } from './model'
import { Glass } from './Glass'

// 颜色按科目固定，同一科目在倒计时和待复习中使用同一图标。
export function Badge({ id }) {
    const Icon = [Network, ChartSpline, Languages, BookMarked][(id - 1) % 4]
    return (
        <span className={'badge c' + (id % 4)}>
            <Icon size={23} />
        </span>
    )
}

export function Metrics({ logs }) {
    const today = logs.filter((x) => day(0, x.time) === day())
    const dates = new Set(logs.map((x) => day(0, x.time)))
    let streak = 0
    while (dates.has(day(-streak))) {
        streak++
    }
    const minutes = Math.floor(today.reduce((sum, x) => sum + x.seconds, 0) / 60)
    const data = [
        [CircleCheck, '今日刷题', today.length, '题'],
        [Target, '正确率', percent(today), ''],
        [Clock, '学习时长', minutes, '分钟'],
        [Flame, '连续学习', streak, '天'],
    ]
    return (
        <div className="metrics">
            {data.map(([Icon, title, value, unit]) => (
                <div key={title}>
                    <span className="line">
                        <Icon size={16} />
                        {title}
                    </span>
                    <strong>{value}</strong> {unit}
                </div>
            ))}
        </div>
    )
}

// 番茄钟使用绝对截止时间，离开首页或后台挂起后仍能正确显示剩余时间。
export function Focus({ timer, setTimer, now }) {
    const left = timer.until ? Math.max(0, Math.ceil((timer.until - now) / 1000)) : timer.left
    const running = timer.until && left > 0
    function reset(min) {
        setTimer({ min, left: min * 60, until: 0 })
    }
    return (
        <section className="panel focus">
            <div className="line">
                <Timer className="accent" />
                <h3>专注计时</h3>
                <div className="grow" />
                <Glass
                    items={['25 分', '45 分', '60 分']}
                    index={[25, 45, 60].indexOf(timer.min)}
                    onPick={(i) => reset([25, 45, 60][i])}
                    label="专注时长"
                />
            </div>
            <div className="line">
                <strong className="digits">{clock(left)}</strong>
                <div className="grow" />
                <button className="round" title="重置计时" onClick={() => reset(timer.min)}>
                    <RotateCcw />
                </button>
                <button
                    className="round primary"
                    title={running ? '暂停专注' : '开始专注'}
                    onClick={() =>
                        setTimer({
                            ...timer,
                            left,
                            until: running ? 0 : Date.now() + 1000 * (left || timer.min * 60),
                        })
                    }
                >
                    {running ? <Pause /> : <Play fill="currentColor" />}
                </button>
            </div>
            {left === 0 && <b>专注完成，休息一下吧。</b>}
        </section>
    )
}

// 只从已配置的服务读取公开语录，不携带账号令牌。按服务地址隔离离线缓存。
function DailyQuote({ host }) {
    const date = quoteDay()
    const key = 'studyflow.quotes:' + host
    const [book, setBook] = useState(() => JSON.parse(localStorage.getItem(key)) || builtIn)
    useEffect(() => {
        if (!host) return
        let active = true
        cloudPost({ host }, 'quotes').then(data => {
            if (!active || !Array.isArray(data.lines) || !data.lines.length ||
                !Number.isInteger(data.start) || !data.lines.every(line => typeof line === 'string')) return
            setBook(data)
            localStorage.setItem(key, JSON.stringify(data))
        }).catch(() => {
            // 离线或服务未升级时，继续使用本机语录。
        })
        return () => { active = false }
    }, [host, key, date])
    return <div className="dailyQuote"><Quote size={16} aria-hidden="true" />{todayQuote(book, date)}</div>
}

export function Home({ db, open, go, resume, timer, setTimer, now, start, profile, pref }) {
    const hidden = pref.hidden || []
    const run = db.runs[0]
    const q = run && db.questions.find((q) => q.id === run.items[run.at].id)
    const due = db.questions.filter((q) => progress(db, q).due)
    const exams = db.subjects.filter((s) => s.date).sort((a, b) => a.date.localeCompare(b.date))
    const h = new Date().getHours()
    const quoteHost = connected()?.host || defaultHost || localStorage.getItem('studyflow.cloud.host')
    const greeting = h < 6 ? '夜深了' : h < 12 ? '上午好' : h < 18 ? '下午好' : '晚上好'
    const done = db.logs.filter((x) => day(0, x.time) === day()).length
    return (
        <>
            <section className="hero">
                <Landscape theme={pref.theme} />
                <h1>
                    {greeting}，{profile.nickname} <Sun color="#f6a11b" fill="#ffca51" size={31} />
                </h1>
                <p>
                    {done >= db.goal
                        ? '今天的刷题目标已完成，做得好！'
                        : `今天还差 ${db.goal - done} 题就能完成学习目标。`}
                </p>
                {!hidden.includes(5) && <DailyQuote key={quoteHost} host={quoteHost} />}
                {!hidden.includes(0) && <Metrics logs={db.logs} />}
            </section>
            <div className={'columns dashboard ' + (pref.reverse ? 'flipped' : '')}>
                <div className="stack">
                    {!hidden.includes(1) && (
                        <section className="panel">
                            <div className="line">
                                <h2>继续学习</h2>
                                <div className="grow" />
                                <button className="text" onClick={() => go(1)}>
                                    全部题库 <ChevronRight />
                                </button>
                            </div>
                            {q ? (
                                <div className="resume">
                                    <div className="book">
                                        <BookOpen size={34} />
                                    </div>
                                    <div className="grow">
                                        <div className="line">
                                            <h3>{db.subjects.find((s) => s.id === q.subject).name}</h3>
                                            <small className="tag">{modes[run.mode]}</small>
                                        </div>
                                        <p>{q.chapter}</p>
                                    </div>
                                    <button className="primary" onClick={() => resume(run)}>
                                        继续刷题 <ArrowRight />
                                    </button>
                                    <div className="line progress">
                                        <progress value={run.at} max={run.items.length} />
                                        <small>
                                            {run.at} / {run.items.length} 题
                                        </small>
                                    </div>
                                </div>
                            ) : (
                                <div className="line empty">
                                    选择一个题库，开始今天的练习
                                    <button
                                        className="primary"
                                        onClick={() => (db.questions.length ? open('setup') : open('import'))}
                                    >
                                        {db.questions.length ? '开始刷题' : '导入题库'}
                                    </button>
                                </div>
                            )}
                        </section>
                    )}
                    {!hidden.includes(2) && (
                        <section className="panel grow">
                            <div className="line">
                                <h2>今日复习</h2>
                                <span className="tag">{due.length} 题</span>
                                <div className="grow" />
                                {due.length > 0 && (
                                    <button className="text accent" onClick={() => start(due, 5, {})}>
                                        全部复习 <ArrowRight />
                                    </button>
                                )}
                            </div>
                            {db.subjects.map((s) => {
                                const list = due.filter((q) => q.subject === s.id)
                                return (
                                    list.length > 0 && (
                                        <div className="review row" key={s.id}>
                                            <Badge id={s.id} />
                                            <div className="grow">
                                                <b>{s.name}</b>
                                                <p>{list.length} 道待复习</p>
                                            </div>
                                            <button className="soft" onClick={() => start(list, 5, {})}>
                                                开始复习
                                            </button>
                                        </div>
                                    )
                                )
                            })}
                            {!due.length && <p className="empty">今天没有待复习的题目。</p>}
                        </section>
                    )}
                </div>
                <div className="stack">
                    {!hidden.includes(3) && (
                        <section className="panel exams grow">
                            <div className="line">
                                <h2>考试倒计时</h2>
                                <div className="grow" />
                                <button className="round" title="管理考试" onClick={() => open('exam')}>
                                    <Plus />
                                </button>
                            </div>
                            {exams.map((s) => (
                                <button
                                    className={'exam c' + (s.id % 4)}
                                    key={s.id}
                                    onClick={() => open('exam', s)}
                                >
                                    <Badge id={s.id} />
                                    <div className="grow">
                                        <b>{s.name}</b>
                                        <p>
                                            <CalendarDays size={13} /> {s.date.replaceAll('-', '.')}
                                        </p>
                                    </div>
                                    <span className={days(s.date) >= 0 && days(s.date) <= 2 ? 'no' : ''}>
                                        {days(s.date) < 0 ? (
                                            '已结束'
                                        ) : days(s.date) === 0 ? (
                                            '今天考试'
                                        ) : (
                                            <>
                                                剩 <strong>{days(s.date)}</strong> 天
                                            </>
                                        )}
                                    </span>
                                </button>
                            ))}
                            {!exams.length && (
                                <button onClick={() => open('exam')}>
                                    <PenLine /> 设置科目与考试日期
                                </button>
                            )}
                        </section>
                    )}
                    {(!hidden.includes(4) || timer.until > 0) && <Focus {...{ timer, setTimer, now }} />}
                </div>
            </div>
        </>
    )
}
