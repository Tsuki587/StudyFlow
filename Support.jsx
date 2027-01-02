import { modal } from './feedback.js'
import { useState, useRef, useEffect } from 'react'
import { DeviceCode } from './Profile'
import { authorizeFeedback, issues } from './accounts'
import { Heart, Maximize2, Send } from 'lucide-react'
import { Glass } from './Glass'
import wechat from './sponsor/wechat.jpg'
import alipay from './sponsor/alipay.jpg'
import { CURRENT_VERSION } from './updater'

const types = ['功能异常', '使用建议', '其他问题']

function showIssues(number) {
    const url = number ? issues + '/' + number : issues
    if (window.StudyDevice) window.StudyDevice.openUrl(url)
    else window.open(url, '_blank', 'noopener')
}

const methods = [
    { name: '微信支付', image: wechat },
    { name: '支付宝', image: alipay },
]

function Sponsor({ open }) {
    return (
        <section className="panel stack supportCard">
            <div className="line">
                <span className="love">
                    <Heart fill="currentColor" size={23} />
                </span>
                <div>
                    <h2>赞赏作者</h2>
                    <p>感谢你支持 StudyFlow。赞赏自愿，金额由你决定。</p>
                </div>
            </div>
            <div className="payCodes">
                {methods.map((method) => (
                    <button
                        key={method.name}
                        aria-label={'放大' + method.name + '赞赏码'}
                        onClick={() => open('sponsor', method)}
                    >
                        <img alt={method.name + '赞赏码'} src={method.image} />
                        <span>
                            {method.name} <Maximize2 size={16} />
                        </span>
                    </button>
                ))}
            </div>
            <small>点击赞赏码可放大。也可以截图后在微信或支付宝的「扫一扫」中从相册选择。</small>
        </section>
    )
}

export function Support({ tab, open }) {
    const [type, choose] = useState(0)
    const [body, write] = useState('')
    const [state, set] = useState({ phase: 'edit' })
    const controller = useRef()
    const subject = '[' + types[type] + '] ' + body.trim().split('\n')[0].slice(0, 72)
    const text = body.trim() + '\n\nStudyFlow v' + CURRENT_VERSION
    const sending = state.phase === 'sending'
    const ready = state.phase === 'ready'
    const supported = window.StudyDevice || location.origin === 'http://127.0.0.1:4173'

    // 在设置分类间保留草稿，离开反馈面板即取消等待中的设备码并释放授权。
    useEffect(() => {
        if (tab !== 5) set((prev) => (['ready', 'auth'].includes(prev.phase) ? { phase: 'edit' } : prev))
        return () => controller.current?.abort()
    }, [tab])

    async function authorize() {
        const action = new AbortController()
        controller.current = action
        set({ phase: 'auth' })
        try {
            const account = await authorizeFeedback((code) => set({ phase: 'auth', code }), action.signal)
            if (!action.signal.aborted) set({ phase: 'ready', account })
        } catch (e) {
            if (!action.signal.aborted) set({ phase: 'edit', message: e.message })
        }
    }
    async function publish() {
        const { account } = state
        if (
            !await modal('公开提交反馈', '以 @' +
                    account.login +
                    ' 在 Tsuki587/StudyFlow 公开发布反馈？任何人都能查看内容和你的 GitHub 用户名。', '公开发布', 'info')
        )
            return
        set({ phase: 'sending' })
        try {
            const number = await account.publish(subject, text)
            write('')
            set({
                phase: 'edit',
                number,
                message: '已公开发布 Issue #' + number + '，可在 GitHub 查看回复。',
            })
        } catch (e) {
            set({ phase: 'edit', message: '草稿已保留。' + e.message })
        }
    }

    if (tab === 6) return <Sponsor open={open} />
    if (tab !== 5) return null
    return (
        <section className="panel stack">
            <h2>问题反馈</h2>
            <div className="publicNotice">
                <b>反馈将作为公开 Issue 发布到 GitHub</b>
                <p>
                    任何人都能看到你的 GitHub
                    用户名、反馈类型、正文和应用版本。请勿填写邮箱、手机号、密钥或私人题库内容。
                </p>
                <p>
                    发帖需单独授权 public_repo，包含对你有权限的公开仓库的读写权限。StudyFlow
                    只用于确认身份并向 Tsuki587/StudyFlow 提交反馈，不保存令牌。授权后仍需你确认发布。
                </p>
            </div>
            <Glass
                label="反馈类型"
                items={types}
                index={type}
                onPick={(i) => {
                    if (!sending) choose(i)
                }}
            />
            <label className="feedbackLabel">
                <span className="line">
                    <span className="grow">反馈内容</span>
                    <small>{body.length} / 2000</small>
                </span>
                <textarea
                    className="feedbackBody"
                    maxLength={2000}
                    disabled={sending}
                    value={body}
                    placeholder={
                        type === 0 ? '在哪一步遇到了问题？请描述操作步骤和实际结果。' : '请写下你的想法…'
                    }
                    onChange={(e) => {
                        write(e.target.value)
                        if (state.message) set({ phase: 'edit' })
                    }}
                />
            </label>
            {state.phase === 'auth' &&
                (state.code ? (
                    <DeviceCode
                        code={state.code}
                        open={() => {
                            controller.current.abort()
                            set({ phase: 'edit' })
                        }}
                    />
                ) : (
                    <p role="status">正在获取 GitHub 设备码…</p>
                ))}
            {ready && (
                <p>
                    发帖账号 <b>@{state.account.login}</b> · 标题 {subject}
                </p>
            )}
            {state.message && <p role="status">{state.message}</p>}
            {!supported && <p>应用内发布需要使用 Android 安装包或通过 npm start 启动的本机网页。</p>}
            <div className="line wrap">
                {supported && state.phase !== 'auth' && (
                    <button
                        className="primary"
                        disabled={!body.trim() || sending}
                        onClick={ready ? publish : authorize}
                    >
                        <Send />
                        {sending ? '正在提交…' : ready ? '公开提交反馈' : '授权 GitHub 发帖'}
                    </button>
                )}
                {ready && <button onClick={() => set({ phase: 'edit' })}>放弃本次提交</button>}
                <button onClick={() => showIssues(state.number)}>
                    {state.number ? '查看 Issue #' + state.number : '查看已有反馈'}
                </button>
            </div>
        </section>
    )
}
