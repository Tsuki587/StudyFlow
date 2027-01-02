import { useEffect, useRef, useState } from 'react'
import { waitForGithub } from './accounts'
import { request } from './network'
import { Cloud, Ticket, ChevronDown } from 'lucide-react'
import { cloudPost, connected, defaultHost, rememberCloud } from './cloud-client'

const date = (t) => new Date(t).toLocaleString('zh-CN', { hour12: false })

// 会员的薄弱章节报告只在本机生成，按最近 30 天错误次数排序，不上传答题记录。
function WeakChapters({ db }) {
    const chapters = new Map()
    const questions = new Map(db.questions.map((q) => [q.id, q]))
    const subjects = new Map(db.subjects.map((s) => [s.id, s.name]))
    const start = Date.now() - 30 * 86400000
    for (const log of db.logs) {
        const q = questions.get(log.id)
        if (!q || log.time < start) continue
        const name = subjects.get(q.subject) + ' · ' + (q.chapter || '未分章')
        const record = chapters.get(name) || { name, total: 0, wrong: 0 }
        record.total++
        if (!log.ok) record.wrong++
        chapters.set(name, record)
    }
    const rows = [...chapters.values()]
        .filter((r) => r.wrong)
        .sort((a, b) => b.wrong - a.wrong)
        .slice(0, 5)
    return (
        <div className="stack">
            <h3>近 30 天薄弱章节</h3>
            {rows.length ? (
                rows.map((r) => (
                    <div key={r.name} className="line wrap">
                        <b className="grow">{r.name}</b>
                        <span>
                            答错 {r.wrong} / {r.total} 次
                        </span>
                        <span className="tag">正确率 {Math.round(100 * (1 - r.wrong / r.total))}%</span>
                    </div>
                ))
            ) : (
                <p>最近 30 天没有错题记录。</p>
            )}
        </div>
    )
}

function Benefits({ member, db }) {
    const active = member.permanent || member.expiry > Date.now()
    return (
        <>
            <div className="line wrap">
                <h3>@{member.login}</h3>
                <span className="tag">
                    {member.permanent ? '永久会员' : active ? '会员至 ' + date(member.expiry) : '普通用户'}
                </span>
                <strong>云端 AI · {member.unlimited ? '不限次数' : member.balance + ' 次可用'}</strong>
            </div>
            {member.active.map((c) => (
                <p key={c.begins + '-' + c.label + '-' + c.ends}>
                    {c.label} · 剩余 {c.total - c.used} / {c.total} 次
                    {c.ends < 253402300799999 ? ' · 本期至 ' + date(c.ends) : ' · 长期有效'}
                </p>
            ))}
            {member.next && (
                <p>
                    下期 {date(member.next.begins)} 生效 · {member.next.total} 次
                </p>
            )}
            {active && <WeakChapters db={db} />}
            <details>
                <summary>最近开通及兑换记录</summary>
                {member.history.map((g, i) => (
                    <p key={i}>
                        {g.label} · {g.source} · {date(g.begins)} 生效 {g.cancelled ? '（已取消）' : ''}
                    </p>
                ))}
            </details>
        </>
    )
}

// 同一个 GitHub 账号可以在多个设备连接。授权只发送服务端的随机轮询句柄。
export function Membership({ identity, db, DeviceCode }) {
    const github = identity?.github || identity
    const [host, setHost] = useState(defaultHost || localStorage.getItem('studyflow.cloud.host') || '')
    const [expanded, expand] = useState(false)
    const [member, setMember] = useState(null)
    const [busy, setBusy] = useState(false)
    const [message, report] = useState('')
    const [device, show] = useState('')
    const [code, write] = useState('')
    const attempt = useRef(0)
    const controller = useRef(null)
    useEffect(
        () => () => {
            attempt.current++
            controller.current?.abort()
        },
        [],
    )

    async function run(work) {
        const id = ++attempt.current
        setBusy(true)
        report('')
        try {
            await work(id)
        } catch (error) {
            if (id === attempt.current) report(error.message)
        } finally {
            if (id === attempt.current) {
                setBusy(false)
                show('')
            }
        }
    }

    function serviceURL() {
        const url = new URL(host.trim())
        if (
            url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            url.pathname !== '/' ||
            url.search ||
            url.hash
        )
            throw Error('请输入完整 HTTPS 域名，不加路径。')
        return url.origin
    }

    // 只在用户点击后探测公开健康页，不传 GitHub 令牌、题目或服务商密钥。
    async function probe(id) {
        const response = await request(serviceURL() + '/health', 'GET', '', '', '')
        if (id !== attempt.current) return
        if (response.status !== 200) throw Error('服务未响应，请核对 StudyFlow 服务地址和网络。')
        const state = JSON.parse(response.text)
        if (state.database !== 'ok' || !state.github) throw Error('服务可访问，请管理员检查数据库和 GitHub 配置。')
        report(state.ai ? '服务在线，已配置 AI。连接后发送问题可验证模型。' : '服务在线，管理员尚未配置 AI。')
    }

    async function connect(id) {
        const session = { host: serviceURL() }
        controller.current = new AbortController()
        const login = await cloudPost(session, 'auth/start')
        if (attempt.current !== id) return
        show(login.code)
        let result = login
        while (!result.token) {
            await waitForGithub(result.delay, controller.current.signal)
            if (attempt.current !== id) return
            result = await cloudPost(session, 'auth/poll', { handle: login.handle })
            if (attempt.current !== id) return
        }
        session.token = result.token
        session.id = result.id
        session.expires = result.expires
        if (result.id !== github.githubId) {
            await cloudPost(session, 'logout')
            throw Error('授权账号与当前绑定不一致，请使用 @' + github.login + '。')
        }
        await rememberCloud(identity, session)
        localStorage.setItem('studyflow.cloud.host', session.host)
        await refresh()
    }

    async function applyMember(result) {
        const session = connected()
        if (!session || session.id !== result.id) return
        const until = Date.now() + 3 * 86400000
        await rememberCloud(identity, {
            ...session,
            memberUntil: result.permanent ? until : Math.min(until, result.expiry || 0),
        })
        setMember(result)
    }

    async function refresh() {
        const result = await cloudPost(connected(), 'me')
        await applyMember(result)
    }

    async function disconnect() {
        const session = connected()
        await rememberCloud(identity, null)
        setMember(null)
        await cloudPost(session, 'logout')
    }

    async function redeem() {
        const result = await cloudPost(connected(), 'redeem', { code: code.trim() })
        await applyMember(result)
        write('')
        report('兑换成功，权益已绑定到 @' + result.login + '。')
    }

    return (
        <section className="panel stack memberBox">
            <div className="line wrap">
                <Cloud />
                <h2 className="grow">会员中心</h2>
                <span>{connected() ? '已连接 · 云端 AI' : '兑换会员与 AI 次数'}</span>
                <button
                    className="soft"
                    aria-expanded={expanded}
                    disabled={busy}
                    onClick={() => {
                        if (!expanded && connected()) run(refresh)
                        expand(!expanded)
                    }}
                >
                    {expanded ? '收起' : '查看权益'}
                    <ChevronDown size={16} />
                </button>
            </div>
            {expanded && (
                <>
                    <p>
                        会员专享 · AI 一键生成题库、主观题批改、智能期末冲刺、分层手写笔记。AI
                        任务另需可用次数。冲刺和笔记每 3 天联网刷新一次权益，到期仍能查看旧笔记。
                    </p>
                    {!github?.githubId ? (
                        <p>
                            请先使用 GitHub 登录，或给本机邮箱账号绑定 GitHub。换设备后用同一个 GitHub
                            账号连接即可恢复权益。
                        </p>
                    ) : device ? (
                        <DeviceCode
                            code={device}
                            open={() => {
                                attempt.current++
                                controller.current?.abort()
                                show('')
                                setBusy(false)
                            }}
                        />
                    ) : !connected() ? (
                        <>
                            <p>
                                会员可看薄弱章节报告，使用套餐内的云端 AI。刷题、自配 API
                                继续免费。仅在选择云端 AI 并发送时，所选内容和对话才会发往云端及其模型服务商。
                            </p>
                            <p>
                                请填写 StudyFlow 管理员提供的 HTTPS 根地址，无需填写百炼密钥。用 GitHub @{github.login}{' '}
                                重新授权。兑换码和题目会发往下方地址。
                            </p>
                            <div className="line wrap">
                                <input
                                    className="grow"
                                    aria-label="会员服务地址"
                                    placeholder="https://你的函数域名"
                                    value={host}
                                    disabled={busy || !!defaultHost}
                                    onChange={(e) => { setHost(e.target.value); report('') }}
                                />
                                <button className="soft" disabled={busy || !host.trim()} onClick={() => run(probe)}>
                                    检查服务
                                </button>
                                <button
                                    className="primary"
                                    disabled={busy || !host.trim()}
                                    onClick={() => run(connect)}
                                >
                                    连接云端 AI
                                </button>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="line wrap">
                                <small className="grow">
                                    {connected().host} · @{github.login}
                                </small>
                                <button className="soft" disabled={busy} onClick={() => run(refresh)}>
                                    刷新权益
                                </button>
                                <button disabled={busy} onClick={() => run(disconnect)}>
                                    断开连接
                                </button>
                            </div>
                            {member && <Benefits member={member} db={db} />}
                            <div className="line wrap">
                                <input
                                    className="grow"
                                    aria-label="兑换码"
                                    placeholder="粘贴兑换码"
                                    value={code}
                                    onChange={(e) => write(e.target.value)}
                                />
                                <button
                                    className="primary"
                                    disabled={busy || !code.trim()}
                                    onClick={() => run(redeem)}
                                >
                                    <Ticket />
                                    确认兑换
                                </button>
                            </div>
                            <p>
                                权益跟随 GitHub 账号。限期卡顺延，AI
                                加量包即时到账。题库和学习进度请另用备份或同步迁移。
                            </p>
                        </>
                    )}
                    <p role="status">{busy ? '正在连接…' : message}</p>
                </>
            )}
        </section>
    )
}
