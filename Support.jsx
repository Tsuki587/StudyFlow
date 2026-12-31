import { useState } from 'react'
import { Heart, Mail, Send } from 'lucide-react'
import { Glass } from './Glass'
import { mail } from './mail'
import { CURRENT_VERSION } from './updater'

const recipient = 'guo.bin.ee@outlook.com'
const types = ['功能异常', '使用建议', '其他问题']

function compose(subject, body) {
    if (window.StudyDevice) {
        window.StudyDevice.compose(subject, body)
    } else {
        location.href =
            'mailto:' +
            recipient +
            '?subject=' +
            encodeURIComponent(subject) +
            '&body=' +
            encodeURIComponent(body)
    }
}

function Sponsor() {
    return (
        <section className="panel stack supportCard">
            <span className="love">
                <Heart fill="currentColor" size={32} />
            </span>
            <h2>赞赏作者</h2>
            <p>感谢你支持 StudyFlow 的开发。赞赏完全自愿，所有学习功能都可以免费使用。</p>
            {SPONSOR_IMAGE && <img alt="作者赞赏码" src={SPONSOR_IMAGE} />}
            {SPONSOR_URL && (
                <button
                    className="primary"
                    onClick={() =>
                        window.StudyDevice
                            ? window.StudyDevice.openUrl(SPONSOR_URL)
                            : window.open(SPONSOR_URL, '_blank', 'noopener')
                    }
                >
                    打开赞赏页
                </button>
            )}
            {!SPONSOR_IMAGE && !SPONSOR_URL && (
                <>
                    <button
                        className="soft"
                        onClick={() =>
                            compose(
                                'StudyFlow 赞赏',
                                '你好，我想支持 StudyFlow 的开发，请问可以通过什么方式赞赏？',
                            )
                        }
                    >
                        <Mail />
                        向作者索取赞赏码
                    </button>
                    <span className="contact">{recipient}</span>
                </>
            )}
        </section>
    )
}

export function Support({ tab }) {
    const [type, choose] = useState(0)
    const [body, write] = useState('')
    const [reply, contact] = useState('')
    const subject = 'StudyFlow · ' + types[type] + ' · v' + CURRENT_VERSION
    const text = body.trim() + (reply ? '\n\n回复邮箱：' + reply : '')
    const [busy, wait] = useState(false)
    const [status, report] = useState('')
    async function submit(e) {
        e.preventDefault()
        if (!MAIL_SERVICE) {
            compose(subject, text)
            return
        }
        wait(true)
        report('')
        try {
            await mail('feedback', {
                type: types[type],
                body: body.trim(),
                reply: reply.trim(),
                version: CURRENT_VERSION,
            })
            write('')
            contact('')
            report('邮件服务已接受反馈，感谢你的建议。')
        } catch (e) {
            report(e.message)
        } finally {
            wait(false)
        }
    }
    if (tab === 6) return <Sponsor />
    if (tab !== 5) return null
    return (
        <section className="panel stack">
            <h2>问题反馈</h2>
            <Glass
                label="反馈类型"
                items={types}
                index={type}
                onPick={(i) => {
                    if (!busy) choose(i)
                }}
            />
            <form className="stack" onSubmit={submit}>
                <label className="feedbackLabel">
                    <span className="line">
                        <span className="grow">反馈内容</span>
                        <small>{body.length} / 2000</small>
                    </span>
                    <textarea
                        className="feedbackBody"
                        maxLength={2000}
                        disabled={busy}
                        required
                        value={body}
                        placeholder={
                            type === 0 ? '在哪一步遇到了问题？请描述操作步骤和实际结果。' : '请写下你的想法…'
                        }
                        onChange={(e) => {
                            write(e.target.value)
                            report('')
                        }}
                    />
                </label>
                <label className="feedbackLabel">
                    回复邮箱（选填）
                    <input
                        type="email"
                        disabled={busy}
                        maxLength={254}
                        value={reply}
                        placeholder="方便作者联系你"
                        onChange={(e) => contact(e.target.value)}
                    />
                </label>
                <p>
                    收件人　<span className="contact">{recipient}</span>
                </p>
                {!MAIL_SERVICE && <p>请在邮件应用中确认发送，可附上问题截图。</p>}
                {status && <p role="status">{status}</p>}
                <div className="line">
                    <button className="primary" disabled={busy || !body.trim()}>
                        <Send />
                        {busy ? '发送中…' : MAIL_SERVICE ? '发送反馈' : '打开邮件应用'}
                    </button>
                    {MAIL_SERVICE && (
                        <button
                            type="button"
                            disabled={busy || !body.trim()}
                            onClick={() => compose(subject, text)}
                        >
                            用邮件应用发送
                        </button>
                    )}
                </div>
            </form>
        </section>
    )
}
