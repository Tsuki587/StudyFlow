import { useEffect, useRef, useState } from 'react'
import {
    Crown,
    Palette,
    ChevronRight,
    LogOut,
    PenLine,
    Cloud,
    Camera,
    Github,
    Medal,
    BookOpen,
    Flame,
    Target,
    Check,
    KeyRound,
    GraduationCap,
    Unlink,
    Copy,
} from 'lucide-react'
import {
    register,
    sendCode,
    authenticate,
    enter,
    signOut,
    githubLogin,
    bindGithub,
    unbindGithub,
    clientId,
} from './accounts'
import { features } from './membership'
import { percent, day } from './model'
import { Glass } from './Glass'

// 图片只存本机。压缩后写入账号资料，原始文件不进入题库和同步。
export async function picture(file, max) {
    if (
        !file ||
        file.size > 10 * 1024 * 1024 ||
        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
    ) {
        throw Error('请选择 10 MB 以内的 PNG、JPEG 或 WebP 图片。')
    }
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return canvas.toDataURL('image/jpeg', 0.88)
}
export function Avatar({ profile }) {
    return profile.avatar ? (
        <img className="avatar" alt="头像" src={profile.avatar} />
    ) : (
        <span className="avatar" style={{ background: profile.tint }}>
            {Array.from(profile.nickname)[0]?.toUpperCase()}
        </span>
    )
}
export function Editor({ profile, edit, open }) {
    const [form, set] = useState(profile)
    const [error, report] = useState('')
    const [busy, wait] = useState(false)
    async function upload(file) {
        if (!file) return
        wait(true)
        try {
            set({ ...form, avatar: await picture(file, 320) })
            report('')
        } catch (e) {
            report(e.message)
        } finally {
            wait(false)
        }
    }
    async function save() {
        try {
            await edit({ ...form, nickname: form.nickname.trim() })
            open('')
        } catch (e) {
            report('资料保存失败。' + e.message)
        }
    }
    return (
        <>
            <div className="line wrap portrait">
                <Avatar profile={form} />
                <label className="file soft">
                    <Camera />
                    上传头像
                    <input
                        hidden
                        aria-label="上传头像"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => upload(e.target.files[0])}
                    />
                </label>
                {['#386ce0', '#7757c9', '#d44d89', '#147d6b', '#495466'].map((color, i) => (
                    <button
                        key={color}
                        aria-label={'头像颜色 ' + (i + 1)}
                        className="round"
                        style={{ background: color, color: 'white' }}
                        onClick={() => set({ ...form, tint: color, avatar: '' })}
                    >
                        {!form.avatar && (form.tint || '#386ce0') === color && <Check />}
                    </button>
                ))}
            </div>
            <label className="line">
                昵称
                <input
                    maxLength={20}
                    value={form.nickname}
                    onChange={(e) => set({ ...form, nickname: e.target.value })}
                />
            </label>
            <label className="line">
                签名
                <input
                    maxLength={56}
                    value={form.bio || ''}
                    placeholder="写下你的学习目标"
                    onChange={(e) => set({ ...form, bio: e.target.value })}
                />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy || !form.nickname.trim()} onClick={save}>
                保存资料
            </button>
        </>
    )
}

function DeviceCode({ code, open }) {
    const [checking, setChecking] = useState(false)
    const [copied, setCopied] = useState(false)
    useEffect(() => {
        navigator.clipboard
            ?.writeText(code)
            .then(() => setCopied(true))
            .catch(() => {})
    }, [code])
    function copy() {
        navigator.clipboard
            ?.writeText(code)
            .then(() => setCopied(true))
            .catch(() => {})
    }
    return (
        <div className="stack device">
            <p>在 GitHub 输入以下一次性设备码，确认授权给 StudyFlow 后回到这里。</p>
            <strong>{code}</strong>
            <div className="line" style={{ justifyContent: 'center' }}>
                <button className="soft" onClick={copy}>
                    <Copy size={16} />
                    {copied ? '已复制设备码' : '复制设备码'}
                </button>
                <button
                    className="primary"
                    onClick={() =>
                        window.StudyDevice
                            ? window.StudyDevice.github()
                            : window.open('https://github.com/login/device', '_blank', 'noopener')
                    }
                >
                    打开 GitHub 授权页
                </button>
            </div>
            <p>输入设备码后，还需在 GitHub 点击「Authorize」。返回后 App 会自动检查。</p>
            <button
                className="soft"
                aria-pressed={checking}
                onClick={() => {
                    setChecking(true)
                    window.dispatchEvent(new Event('studyflow:github-check'))
                }}
            >
                已授权，检查结果
            </button>
            {checking && <p role="status">正在等待 GitHub 返回授权结果。</p>}
            <button onClick={() => open('')}>取消</button>
        </div>
    )
}

export function BindGithub({ identity, open }) {
    const [error, report] = useState('')
    const [busy, wait] = useState(false)
    const [code, show] = useState('')
    const controller = useRef(new AbortController())
    useEffect(() => () => controller.current.abort(), [])
    async function startBind() {
        if (!window.StudyDevice && location.origin !== 'http://127.0.0.1:4173') {
            report('请在 Android 安装包中绑定 GitHub，或用 npm start 启动本机网页版。')
            return
        }
        report('')
        wait(true)
        try {
            const gh = await githubLogin(clientId, show, controller.current.signal)
            if (controller.current.signal.aborted) return
            await bindGithub(identity, gh)
            open('')
        } catch (e) {
            show('')
            report(e.message)
            wait(false)
        }
    }
    if (code) return <DeviceCode code={code} open={open} />
    return (
        <div className="stack">
            <p>
                将当前邮箱账号 <strong>{identity?.address}</strong> 与你的 GitHub 账号绑定。授权时仅读取
                GitHub 公开身份，不保存密码或访问令牌，原有题库与学习记录会完整保留。
            </p>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="github" onClick={startBind}>
                <Github />
                {busy ? '请稍候…' : '前往授权并绑定 GitHub'}
            </button>
        </div>
    )
}

export function Login({ identity, open }) {
    const [mode, change] = useState(0)
    const [address, sent] = useState('')
    const [seconds, count] = useState(0)
    useEffect(() => {
        if (!seconds) return
        const timer = setTimeout(() => count(seconds - 1), 1000)
        return () => clearTimeout(timer)
    }, [seconds])
    const [email, typeEmail] = useState('')
    const [sending, setSending] = useState(false)
    async function send() {
        report('')
        setSending(true)
        try {
            sent(await sendCode(email))
            count(60)
        } catch (e) {
            report(e.message)
        } finally {
            setSending(false)
        }
    }
    const [error, report] = useState('')
    const [busy, wait] = useState(false)
    const [code, show] = useState('')
    const controller = useRef(new AbortController())
    useEffect(() => () => controller.current.abort(), [])
    async function perform(action) {
        report('')
        wait(true)
        try {
            const result = await action()
            if (controller.current.signal.aborted) return
            if (identity) {
                open('')
                return
            }
            await enter(result)
        } catch (e) {
            show('')
            report(e.message)
            wait(false)
        }
    }
    function submit(e) {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const email = form.get('email')
        const password = form.get('password')
        perform(() =>
            identity
                ? authenticate(identity.address, password, form.get('new'))
                : mode
                  ? register(email, password, form.get('otp'))
                  : authenticate(email, password),
        )
    }
    function github() {
        if (!window.StudyDevice && location.origin !== 'http://127.0.0.1:4173') {
            report(
                '请在 Android 安装包中登录 GitHub，或用 npm start 启动本机网页版。独立 HTML 支持邮箱账号。',
            )
            return
        }
        perform(() => githubLogin(clientId, show, controller.current.signal))
    }
    if (code) return <DeviceCode code={code} open={open} />
    return (
        <>
            {!identity && (
                <Glass
                    label="邮箱账号"
                    items={['邮箱登录', '邮箱注册']}
                    index={mode}
                    onPick={(i) => {
                        change(i)
                        report('')
                    }}
                />
            )}
            <form className="stack loginForm" onSubmit={submit}>
                {!identity && (
                    <input
                        aria-label="邮箱"
                        name="email"
                        required
                        type="email"
                        autoComplete="username"
                        value={email}
                        disabled={busy || sending}
                        onChange={(e) => {
                            typeEmail(e.target.value)
                            report('')
                        }}
                        placeholder="请输入邮箱"
                    />
                )}
                <input
                    aria-label="密码"
                    name="password"
                    type="password"
                    required
                    autoComplete={mode ? 'new-password' : 'current-password'}
                    placeholder={identity ? '当前密码' : '密码（至少 8 位）'}
                />
                {identity && (
                    <input
                        aria-label="新密码"
                        name="new"
                        type="password"
                        required
                        autoComplete="new-password"
                        placeholder="新密码（至少 8 位）"
                    />
                )}
                {!!mode && (
                    <>
                        <div className="otp">
                            <input
                                key={email}
                                name="otp"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                aria-label="邮箱验证码"
                                placeholder="6 位验证码"
                                required
                                pattern="[0-9]{6}"
                                maxLength={6}
                            />
                            <button
                                type="button"
                                className="soft"
                                disabled={
                                    !MAIL_SERVICE ||
                                    sending ||
                                    busy ||
                                    !email.trim() ||
                                    (seconds > 0 && address === email.trim().toLowerCase())
                                }
                                onClick={send}
                            >
                                {sending
                                    ? '发送中…'
                                    : address && address === email.trim().toLowerCase()
                                      ? seconds
                                          ? seconds + ' 秒后重发'
                                          : '重新发送'
                                      : '获取验证码'}
                            </button>
                        </div>
                        {address && address === email.trim().toLowerCase() && (
                            <small role="status">验证码已发往 {address}，请查看收件箱和垃圾邮件。</small>
                        )}
                        {MAIL_SERVICE ? (
                            <small>验证码 10 分钟内有效。密码和学习记录保存在本机。</small>
                        ) : (
                            <p role="status">
                                邮箱验证服务尚未开通。已有账号可以登录，新用户可使用 GitHub 或游客空间。
                            </p>
                        )}
                    </>
                )}
                {error && <p role="alert">{error}</p>}
                <button disabled={busy || sending || (!!mode && !MAIL_SERVICE)} className="primary">
                    {busy ? '请稍候…' : identity ? '保存新密码' : mode ? '注册邮箱账号' : '登录邮箱账号'}
                </button>
            </form>
            {!identity && (
                <>
                    <div className="orDivider">
                        <span>或直接</span>
                    </div>
                    <button disabled={busy} className="github" onClick={github}>
                        <Github />
                        使用 GitHub 登录
                    </button>
                    <p>登录后可在个人中心绑定 GitHub，授权时仅读取公开身份。</p>
                </>
            )}
        </>
    )
}

function Crystal() {
    return (
        <svg className="crystal" viewBox="0 0 160 140" aria-hidden="true">
            <defs>
                <linearGradient id="facet" x2=".4" y2="1">
                    <stop stopColor="#fff" />
                    <stop offset="1" stopColor="#68ceff" />
                </linearGradient>
            </defs>
            <g fill="none" stroke="#fff" opacity=".48" transform="rotate(-25 80 70)">
                <ellipse cx="80" cy="70" rx="79" ry="32" />
                <ellipse cx="80" cy="70" rx="86" ry="37" opacity=".5" />
            </g>
            <g transform="rotate(12 80 70)">
                <path fill="#a3d7ff" d="M25 52 48 26h64l23 26-55 65Z" />
                <path fill="#ebfaff" d="m25 52 23-26 11 26 21-26 21 26 11-26 23 26Z" />
                <path fill="url(#facet)" d="M59 52h42l-21 65Z" />
                <path fill="#70a9ff" d="M25 52h34l21 65Z" />
                <path fill="#8191ff" d="M101 52h34l-55 65Z" />
                <path fill="#fff" d="m108 36 4 12 13 4-13 4-4 13-4-13-13-4 13-4z" />
            </g>
            <path
                fill="#fff"
                d="m24 16 2 7 7 2-7 2-2 7-2-7-7-2 7-2zm113 70 3 10 10 3-10 3-3 10-3-10-10-3 10-3z"
            />
        </svg>
    )
}

export function Profile({ db, profile, identity, rights, go, open, edit, space }) {
    const days = new Set(db.logs.map((x) => day(0, x.time))).size
    const correct = db.logs.filter((x) => x.ok).length
    const awards = [
        [GraduationCap, '初见', '开启学习空间', true],
        [BookOpen, '启程', '完成第一题', db.logs.length > 0],
        [Target, '破百', '答对 100 题', correct >= 100],
        [Flame, '常青', '学习满 7 天', days >= 7],
        [Medal, '千题达人', '完成 1000 题', db.logs.length >= 1000],
    ]
    const active = rights.can('badges') ? profile['award' + space] : undefined
    const stats = [
        ['学习天数', days],
        ['累计答题', db.logs.length],
        ['正确率', db.logs.length ? percent(db.logs) : '—'],
        ['收藏题目', db.stars.length],
    ]
    return (
        <div className="stack hub">
            <section className="panel line identity">
                <Avatar profile={profile} />
                <div className="grow">
                    <div className="line wrap">
                        <h1>{profile.nickname}</h1>
                        {awards[active]?.[3] && (
                            <span className="tag">
                                <Medal size={14} />
                                {awards[active][1]}
                            </span>
                        )}
                        {identity?.provider === 'local' && identity.github && (
                            <span className="tag">
                                <Github size={13} />@{identity.github.login}
                            </span>
                        )}
                    </div>
                    <p>
                        {identity?.login
                            ? 'GitHub · @' + identity.login
                            : identity?.address
                              ? '邮箱账号 · ' + identity.address + (identity.github ? ' · 已绑定 GitHub' : '')
                              : '游客 · 仅保存在本机'}
                    </p>
                    {profile.bio && <p>{profile.bio}</p>}
                </div>
                <button onClick={() => open('editor')} className="soft">
                    <PenLine />
                    编辑资料
                </button>
                {identity?.provider === 'local' && !identity.github && (
                    <button onClick={() => open('bind')} className="primary">
                        <Github />
                        绑定 GitHub
                    </button>
                )}
                {!identity && (
                    <button onClick={() => open('login')} className="primary">
                        登录 / 注册
                    </button>
                )}
            </section>
            <div className="hubGrid">
                <div className="stack">
                    <section className="panel stack">
                        <div className="line">
                            <h2>学习足迹</h2>
                            <small className="tag">{space === 'demo' ? '示例空间' : '个人空间'}</small>
                            <div className="grow" />
                            <button className="accent" onClick={() => go(5)}>
                                查看统计
                                <ChevronRight />
                            </button>
                        </div>
                        <div className="footprints">
                            {stats.map(([name, value]) => (
                                <div key={name}>
                                    <strong>{value}</strong>
                                    <p>{name}</p>
                                </div>
                            ))}
                        </div>
                    </section>
                    {rights.can('badges') && (
                        <section className="panel stack">
                            <div className="line">
                                <h2>我的徽章</h2>
                                <small>
                                    {awards.filter((a) => a[3]).length} / {awards.length} 已解锁
                                </small>
                            </div>
                            <div className="awards">
                                {awards.map(([Icon, title, reason, unlocked], i) => (
                                    <button
                                        key={title}
                                        disabled={!unlocked}
                                        aria-pressed={active === i}
                                        title={reason}
                                        onClick={() =>
                                            edit({ ['award' + space]: active === i ? null : i }).catch((e) =>
                                                alert(e.message),
                                            )
                                        }
                                    >
                                        <span>
                                            <Icon />
                                        </span>
                                        {title}
                                        <small>{active === i ? '佩戴中' : reason}</small>
                                    </button>
                                ))}
                            </div>
                            <small>点击已解锁的徽章可佩戴，再次点击即可取下。</small>
                        </section>
                    )}
                </div>
                <div className="stack">
                    <section className="pass">
                        <Crystal />
                        <div className="line">
                            <Crown />
                            StudyFlow Pro
                        </div>
                        <h1>{rights.label}</h1>
                        <p>{rights.owner ? '专属身份 · 全部权益永久有效' : '当前免费开放，无需付费'}</p>
                        <div className="perks">
                            {Object.entries(features)
                                .filter(([key]) => rights.can(key))
                                .map(([key, label]) => (
                                    <span key={key}>{label}</span>
                                ))}
                        </div>
                    </section>
                    <section className="panel entries">
                        <button onClick={() => go(8)}>
                            <Palette />
                            个性化与高级主题
                            <ChevronRight />
                        </button>
                        <button onClick={() => go(6)}>
                            <Cloud />
                            备份与同步
                            <ChevronRight />
                        </button>
                        {identity?.provider === 'local' && (
                            <button onClick={() => open('password')}>
                                <KeyRound />
                                更改本机密码
                                <ChevronRight />
                            </button>
                        )}
                        {identity?.provider === 'local' && identity.github && (
                            <button
                                onClick={() => {
                                    if (
                                        confirm('确定解除与 GitHub @' + identity.github.login + ' 的绑定吗？')
                                    ) {
                                        unbindGithub(identity).catch((e) => alert(e.message))
                                    }
                                }}
                            >
                                <Unlink />
                                解除绑定 GitHub
                                <ChevronRight />
                            </button>
                        )}
                        {identity && (
                            <button
                                onClick={() => {
                                    signOut().catch((e) => alert('退出登录失败：' + e.message))
                                }}
                            >
                                <LogOut />
                                退出登录
                                <ChevronRight />
                            </button>
                        )}
                    </section>
                </div>
            </div>
        </div>
    )
}
