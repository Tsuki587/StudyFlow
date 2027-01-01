import { useState } from 'react'
import { progress, day, days } from './model'
import { premium } from './cloud-client'
import { Locked } from './Tutor'

// 按个人做题时长估计可安排题量。首次见到的题按题型给出预计秒数。
// 每次打开按最新记录重排，今天已经作答过的题不重复占用预算。
export function planDay(db, subject, minutes, date) {
    const until = days(date)
    const today = day()
    const items = []
    let practiced = 0,
        spent = 0
    for (const q of db.questions) {
        if (q.subject !== subject.id) continue
        const p = progress(db, q)
        const last = p.history.at(-1)
        if (last && day(0, last.time) === today) {
            practiced++
            spent += p.history.filter((x) => day(0, x.time) === today).reduce((n, x) => n + x.seconds, 0)
            continue
        }
        const recent = p.history.slice(-3)
        const time = recent.reduce((n, x) => n + x.seconds, 0)
        const seconds = time ? Math.max(20, Math.round(time / recent.length)) : q.type >= 4 ? 180 : 60
        const errors = recent.filter((x) => !x.ok).length
        const unsure = db.unsure.includes(q.id)
        const urgent = until <= 2
        const score =
            (p.due ? 6 : 0) +
            (unsure ? 5 : 0) +
            errors * (urgent ? 4 : 2) +
            (!last ? (urgent ? 1 : 5) : 0) -
            (p.mastered ? 8 : 0)
        const reason = unsure
            ? '不熟悉'
            : errors
              ? '近期错题'
              : p.due
                ? '到期复习'
                : !last
                  ? '新题'
                  : p.mastered
                    ? '已掌握'
                    : '巩固'
        items.push({ q, seconds, score, reason })
    }
    items.sort((a, b) => b.score - a.score || a.seconds - b.seconds)
    const chosen = []
    let effort = 0
    for (const item of items) {
        if (spent >= minutes * 60) break
        if (effort + item.seconds + spent > minutes * 60 && chosen.length) continue
        chosen.push(item)
        effort += item.seconds
    }
    return { chosen, practiced, spent, effort, remaining: items.length, until }
}

export function Sprint({ db, start, save }) {
    const available = db.subjects.filter((s) => db.questions.some((q) => q.subject === s.id))
    const [index, pick] = useState(0)
    const subject = available[index]
    if (!premium()) return <Locked />
    if (!subject) return <p>请先导入题库。</p>
    return (
        <>
            <label className="line">
                冲刺科目
                <select aria-label="冲刺科目" value={index} onChange={(e) => pick(+e.target.value)}>
                    {available.map((s, i) => (
                        <option key={s.id} value={i}>
                            {s.name}
                        </option>
                    ))}
                </select>
            </label>
            <Schedule key={subject.id} {...{ db, subject, start, save }} />
        </>
    )
}

function Schedule({ db, subject, start, save }) {
    const [date, setDate] = useState(subject.date)
    const [minutes, setMinutes] = useState(subject.sprintMinutes || 30)
    const [saved, notice] = useState('')
    const plan = planDay(db, subject, minutes, date)
    const { chosen, until, effort, spent, practiced } = plan
    const valid = date && until >= 0 && Number.isInteger(minutes) && minutes > 0 && minutes <= 600
    const groups = new Map()
    for (const { q, reason } of chosen) {
        const name = q.chapter + ' · ' + reason
        groups.set(name, (groups.get(name) || 0) + 1)
    }
    function store() {
        subject.date = date
        subject.sprintMinutes = minutes
        save()
        notice('已保存到本科目，首页倒计时同步更新。')
    }
    return (
        <>
            <div className="line wrap">
                <label>
                    考试日期{' '}
                    <input
                        type="date"
                        aria-label="冲刺考试日期"
                        min={day()}
                        value={date}
                        onChange={(e) => {
                            setDate(e.target.value)
                            notice('')
                        }}
                    />
                </label>
                <label>
                    每天分钟{' '}
                    <input
                        aria-label="冲刺时长"
                        type="number"
                        min="1"
                        max="600"
                        value={minutes || ''}
                        onChange={(e) => {
                            setMinutes(+e.target.value)
                            notice('')
                        }}
                    />
                </label>
            </div>
            {!valid ? (
                <p>请设置今天或之后的考试日期和每日 1 至 600 分钟的复习时间。</p>
            ) : (
                <>
                    <section className="panel stack">
                        <h3>
                            {until ? '距考试 ' + until + ' 天' : '考试当天'} ·{' '}
                            {until <= 2 ? '优先攻克错题' : '新题与复习穿插'}
                        </h3>
                        <p>
                            今日已练 {practiced} 题 · 已用约 {Math.ceil(spent / 60)} 分钟
                        </p>
                        <h2>
                            下一组 {chosen.length} 题 · 预计 {Math.ceil(effort / 60)} 分钟
                        </h2>
                        {chosen.length === 0 && (
                            <p>
                                {plan.remaining ? '今日时间目标已达成，可增加时长。' : '今天已练完本科目。'}
                            </p>
                        )}
                        {[...groups].map(([name, n]) => (
                            <div key={name} className="line">
                                <span className="grow">{name}</span>
                                <b>{n} 题</b>
                            </div>
                        ))}
                    </section>
                    <small className="sprintInfo">
                        根据遗忘间隔、最近三次错题与用时、不熟悉标记动态排题。今天做过的题明天重新评估。首题可能超过剩余时间。
                    </small>
                    <div className="line wrap">
                        <button className="soft" onClick={store}>
                            保存计划
                        </button>
                        <button
                            className="primary"
                            disabled={!chosen.length}
                            onClick={() => {
                                store()
                                start(
                                    chosen.map((x) => x.q),
                                    7,
                                    { mix: false },
                                )
                            }}
                        >
                            开始今日冲刺
                        </button>
                    </div>
                    {saved && <p>{saved}</p>}
                </>
            )}
        </>
    )
}
