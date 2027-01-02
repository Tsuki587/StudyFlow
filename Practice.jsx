import { Grader } from './Tutor'
import { Pad } from './Drawing'
import { hasMath, MathText, Pictures, Solution } from './Documents'
import { hasFormat } from './format'
import { useEffect, useState, useRef } from 'react'
import {
    Star,
    ArrowLeft,
    ChevronRight,
    ChevronLeft,
    LayoutGrid,
    History,
    Flag,
    PenLine,
    Sparkles,
    PanelBottom,
    GripVertical,
    GripHorizontal,
} from 'lucide-react'
import { Glass } from './Glass'
import { Sheet, Tools } from './Ink'
import { modes, progress, types, letters, correct, manualAnswer, record, clock } from './model'

// 选项打乱后按展示顺序转换答案，切换题目后仍沿用本次顺序。
export function display(q, item, value) {
    if (!q.opts.length || !item.order) {
        return value
    }
    return item.order.map((idx, i) => (value.includes(letters[idx]) ? letters[i] : '')).join('')
}

function Choices({ q, item, locked, show, change }) {
    if (!q.opts.length) {
        return (
            <>
                <textarea
                    placeholder={q.type === 3 ? '输入答案' : '输入答案或在草稿区手写作答'}
                    disabled={locked}
                    value={item.value}
                    onChange={(e) => change(e.target.value)}
                />
                {hasFormat(item.value) && <MathText text={item.value} full passive />}
            </>
        )
    }
    function pick(v) {
        const val = item.value.includes(v) ? item.value.replace(v, '') : [...item.value, v].sort().join('')
        change(q.type === 1 ? val : v)
    }
    return item.order.map((idx, i) => {
        const v = letters[idx]
        const chosen = item.value.includes(v)
        let style = chosen ? 'chosen' : ''
        if (show && q.answer) {
            style = q.answer.includes(v) ? 'right' : chosen ? 'wrong' : ''
        }
        return (
            <button key={idx} disabled={locked} className={'option ' + style} onClick={() => pick(v)}>
                <b>{letters[i]}</b>
                {(!q.paper || q.type === 2) && <MathText text={q.opts[idx]} passive />}
            </button>
        )
    })
}

// 在练习区捕获接触点，便于识别「笔仍在草稿上，手掌又碰到题面」和跨区双指操作。
// 只把始于题面的单指横滑当成切题，竖向滚动、书写和分隔条继续走各自的处理逻辑。
function useSwipe(run, enabled, step) {
    const contacts = useRef(new Set())
    const swipe = useRef(null)
    const moved = useRef(false)

    function down(e) {
        if (e.pointerType === 'mouse') return
        contacts.current.add(e.pointerId)
        swipe.current = null
        moved.current = false
        if (!enabled || contacts.current.size !== 1 || e.pointerType !== 'touch' || !e.isPrimary) return
        const panel = e.target.closest('.scroll')
        if (
            !panel ||
            e.target.closest('textarea, input, select, canvas, a, button:not(.option), .katex, .mathBlock, .tableScroll, pre')
        )
            return

        // 距离取题面宽度的一成，窄分屏和全屏分别限制到 48 和 96 个 CSS 像素。
        const distance = Math.min(96, Math.max(48, panel.clientWidth / 10))
        swipe.current = { x: e.clientX, y: e.clientY, at: run.at, distance }
    }

    function end(e) {
        contacts.current.delete(e.pointerId)
        const start = swipe.current
        swipe.current = null
        if (!start || e.type === 'pointercancel' || !enabled || start.at !== run.at) return
        const dx = e.clientX - start.x
        const dy = e.clientY - start.y
        // 横向位移至少是纵向的 1.5 倍，避免斜向阅读手势翻题。
        if (Math.abs(dx) < start.distance || Math.abs(dx) < Math.abs(dy) * 1.5) return
        moved.current = true
        const next = run.at + (dx < 0 ? 1 : -1)
        if (next >= 0 && next < run.items.length) step(next, dx < 0 ? 'fromRight' : 'fromLeft')
    }

    return {
        onPointerDownCapture: down,
        onPointerCancelCapture: end,
        onPointerUpCapture: end,
        // 部分 WebView 松手后还会合成点击，不能把横滑当作选项点击。
        onClickCapture(e) {
            if (moved.current && e.nativeEvent.pointerType === 'touch') e.stopPropagation()
        },
    }
}

// 练习在提交后展示解析，模考交卷才批改，主观题显示参考答案后自评。
export function Practice({ phone, db, run, leave, save, open: popup, pref, setPref, finish }) {
    const [pen, setPen] = useState({
        tool: 0,
        color: pref.penColor || (pref.dark ? '#78baff' : '#285fe8'),
        size: pref.penSize || 2,
        style: pref.penStyle,
        only: !!pref.penOnly,
    })
    const [page, setPage] = useState(0)
    const [paper, setPaper] = useState(pref.paper || 0)
    const [annotate, setAnnotate] = useState(false)
    const [typeset, setTypeset] = useState(false)
    const [ratio, setRatio] = useState(50)
    const [reveal, setReveal] = useState(-1)
    const [portrait, setPortrait] = useState(() => matchMedia('(orientation: portrait)').matches)
    useEffect(() => {
        const media = matchMedia('(orientation: portrait)')
        const sync = () => setPortrait(media.matches)
        media.addEventListener('change', sync)
        return () => media.removeEventListener('change', sync)
    }, [])
    const box = useRef()
    const item = run.items[run.at]
    const q = db.questions.find((x) => x.id === item.id)
    const selfGrade = manualAnswer(q)
    // 切换只影响题面，不改题库、选项顺序或作答。题面批注始终对齐原图。
    const switchable = q.paper && [q.text, ...q.opts].some(hasMath) && !annotate && !item.note.length
    const formatted = switchable && typeset
    const log = db.logs.find((x) => x.run === run.id && x.id === q.id)
    const exam = run.mode === 6
    const read = run.mode === 2
    const show = Boolean(log) || read || reveal === run.at
    const last = run.at === run.items.length - 1
    const history = progress(db, q).history
    const remaining = Math.ceil((run.end - Date.now()) / 1000)
    // 手机首次以完整题面打开，单独记忆草稿区偏好，不改变平板分屏。
    const split = (phone ? !!pref.phoneSplit : pref.split) && !annotate
    const swipeEnabled = !annotate && !pref.disableSwipe
    const swipe = useSwipe(run, swipeEnabled, step)
    const slide = useRef('')
    const part = annotate ? 'note' : 'ink'
    const subject = db.subjects.find((s) => s.id === q.subject)
    useEffect(() => {
        if (exam && remaining <= 0) {
            finish(run)
        }
    }, [remaining, exam])
    useEffect(() => {
        box.current.querySelector('.scroll').scrollTop = 0
    }, [item])
    // 自动前进时留出阅读解析的时间，在当前题上可取消。
    const [auto, setAuto] = useState(false)
    function open(name, data) {
        setAuto(false)
        popup(name, data)
    }
    useEffect(() => {
        if (!auto) {
            return
        }
        const id = setTimeout(() => step(run.at + 1), 3000)
        return () => clearTimeout(id)
    }, [auto])
    function change(lines) {
        if (page && !annotate) {
            item.sheets[page - 1] = lines
            if (log) {
                log.sheets = item.sheets
            }
        } else {
            item[part] = lines
            if (log) {
                log[part] = lines
            }
        }
        save()
    }
    function step(i, direction = '') {
        slide.current = direction
        setAuto(false)
        setPage(0)
        run.at = i
        setReveal(-1)
        setAnnotate(false)
        save()
    }
    function grade(ok, score) {
        if (log) {
            log.ok = ok
            log.acceptedScore = score
            save()
            return
        }
        db.logs.push({ ...record(run, item, ok), acceptedScore: score })
        if (run.prefs.auto && !last && ok) {
            setAuto(true)
        }
        save()
    }
    function submit() {
        if (selfGrade) {
            setReveal(run.at)
        } else {
            grade(correct(q, item.value))
        }
    }
    function mark(list) {
        db[list] = db[list].includes(q.id) ? db[list].filter((x) => x !== q.id) : [...db[list], q.id]
        save()
    }
    function move(e) {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
            return
        }
        const rect = box.current.getBoundingClientRect()
        const pos = portrait
            ? ((e.clientY - rect.top) / rect.height) * 100
            : ((e.clientX - rect.left) / rect.width) * 100
        setRatio(Math.min(68, Math.max(32, pref.left ? 100 - pos : pos)))
    }
    const tools = (
        <Tools
            key={q.id + part + page}
            {...{ pen, setPen, paper, setPaper, change }}
            lines={page && !annotate ? item.sheets[page - 1] : item[part]}
        />
    )
    const numbers = run.items.map((it, i) => (
        <button
            key={i}
            className={i === run.at ? 'primary' : it.value ? 'soft' : ''}
            onClick={() => {
                step(i)
                open('')
            }}
        >
            {i + 1}
        </button>
    ))
    return (
        <div className="practice" {...swipe}>
            <header>
                <button title="保存并退出" onClick={leave}>
                    <ArrowLeft />
                </button>
                <b>{subject.name}</b>
                <small>{modes[run.mode]}</small>
                <button onClick={() => open('card', numbers)}>
                    <LayoutGrid />
                    {run.at + 1} / {run.items.length}
                </button>
                <div className="grow" />
                {(exam || !run.prefs.hideTime) && (
                    <b className="digits">{exam ? clock(Math.max(remaining, 0)) : clock(item.seconds)}</b>
                )}
                {phone ? (
                    <button title={split ? '全屏' : '分屏'} aria-pressed={split}
                        className={split ? 'soft' : ''} onClick={() => {
                            setAnnotate(false)
                            setPref({ ...pref, phoneSplit: !split })
                        }}>
                        <PanelBottom />
                    </button>
                ) : <Glass
                    items={['全屏', '分屏']}
                    index={+split}
                    label="布局"
                    onPick={(i) => {
                        setAnnotate(false)
                        setPref({ ...pref, split: !!i })
                    }}
                />}
                <button
                    title="批注"
                    className={annotate ? 'soft' : ''}
                    onClick={() => setAnnotate(!annotate)}
                >
                    <PenLine />
                    {!phone && '批注'}
                </button>
                <button
                    className={db.stars.includes(q.id) ? 'gold' : ''}
                    title="收藏"
                    onClick={() => mark('stars')}
                >
                    <Star />
                </button>
                <button title="AI 助手" onClick={() => open('ai')}>
                    <Sparkles />
                </button>
            </header>
            <div
                className={'workspace ' + (portrait ? 'portrait ' : '') + (pref.left ? 'reverse' : '')}
                ref={box}
            >
                <section
                    className="problem"
                    style={
                        portrait
                            ? { width: '100%', height: split ? ratio + '%' : '100%' }
                            : { width: split ? ratio + '%' : '100%' }
                    }
                >
                    {annotate && tools}
                    <div
                        key={item.id}
                        className={'scroll ' + (swipeEnabled ? 'swipeArea ' : '') + slide.current}
                    >
                        <div className="question" style={{ fontSize: pref.font, lineHeight: pref.spacing }}>
                            <div className="line">
                                <span className="tag">{types[q.type]}</span>
                                <small>{q.chapter}</small>
                                {switchable && (
                                    <button className="soft" onClick={() => setTypeset(!typeset)}>
                                        {formatted ? '查看原卷' : '公式排版'}
                                    </button>
                                )}
                            </div>
                            <h3>
                                {run.at + 1}. {q.paper && !formatted ? '请参照原卷作答' : <MathText text={q.text} />}
                            </h3>
                            {!formatted && <Pictures q={q} />}
                            <Choices
                                q={formatted ? { ...q, paper: false } : q}
                                {...{ item, show }}
                                locked={show}
                                change={(value) => {
                                    item.value = value
                                    save()
                                }}
                            />
                            {(annotate || item.note.length > 0) && (
                                <Sheet lines={item.note} {...{ pen, change }} readonly={!annotate} />
                            )}
                        </div>
                        {show && (
                            <article>
                                {log && (
                                    <h3 className={log.ok ? 'yes' : 'no'}>
                                        {log.ok ? '回答正确' : '回答错误 · 已加入错题本'}
                                    </h3>
                                )}
                                <Solution q={q} answer={display(q, item, q.answer)} />
                                {q.ai && <small>AI 生成 · 请核对</small>}
                                {!read && !exam && q.type >= 4 && (
                                    <Grader
                                        key={item.id}
                                        q={q}
                                        item={log || item}
                                        save={save}
                                        apply={(score) => grade(score >= 60, score)}
                                    />
                                )}
                                {log && q.type === 3 && (
                                    <button
                                        className="soft"
                                        onClick={() => {
                                            log.ok = !log.ok
                                            save()
                                        }}
                                    >
                                        修正判分
                                    </button>
                                )}
                            </article>
                        )}
                        <div className="line wrap">
                            {!exam && (
                                <button
                                    onClick={() =>
                                        open('notebook', {
                                            q,
                                            lines: page ? item.sheets[page - 1] : item.ink,
                                        })
                                    }
                                >
                                    本题笔记
                                </button>
                            )}
                            <button onClick={() => open('history', q)}>
                                <History />
                                历史记录 ({history.length})
                            </button>
                            <button
                                className={db.unsure.includes(q.id) ? 'soft' : ''}
                                onClick={() => mark('unsure')}
                            >
                                <Flag />
                                不熟悉
                            </button>
                        </div>
                    </div>
                    <footer>
                        <button disabled={!run.at} onClick={() => step(run.at - 1)}>
                            <ChevronLeft />
                            上一题
                        </button>
                        <div className="grow" />
                        {auto && (
                            <button className="soft" onClick={() => setAuto(false)}>
                                取消自动前进
                            </button>
                        )}
                        {!show && !exam && (
                            <button className="primary" disabled={!selfGrade && !item.value} onClick={submit}>
                                {selfGrade ? '查看答案' : '提交答案'}
                            </button>
                        )}
                        {show && !log && !read && (
                            <>
                                <button className="no" onClick={() => grade(false)}>
                                    答错了
                                </button>
                                <button className="primary" onClick={() => grade(true)}>
                                    答对了
                                </button>
                            </>
                        )}
                        {(log || read || exam) && (
                            <button
                                className="primary"
                                onClick={() =>
                                    last ? (exam ? open('hand', run) : finish(run)) : step(run.at + 1)
                                }
                            >
                                {last ? (exam ? '交卷' : '结束练习') : '下一题'}
                                <ChevronRight />
                            </button>
                        )}
                    </footer>
                </section>
                {split && (
                    <>
                        <div
                            className="divider"
                            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                            onPointerMove={move}
                        >
                            {portrait ? <GripHorizontal /> : <GripVertical />}
                        </div>
                        <section className="paper grow">
                            {tools}
                            <Pad key={q.id} {...{ item, log, save, pen, change, paper, page, setPage }} />
                        </section>
                    </>
                )}
            </div>
        </div>
    )
}
