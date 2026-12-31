import { useState } from 'react'
import { Heart, Maximize2, Send } from 'lucide-react'
import { Glass } from './Glass'
import wechat from './sponsor/wechat.jpg'
import alipay from './sponsor/alipay.jpg'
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
    const [reply, contact] = useState('')
    const subject = 'StudyFlow · ' + types[type] + ' · v' + CURRENT_VERSION
    const text = body.trim() + (reply ? '\n\n回复邮箱：' + reply : '')
    function submit(e) {
        e.preventDefault()
        compose(subject, text)
    }
    if (tab === 6) return <Sponsor open={open} />
    if (tab !== 5) return null
    return (
        <section className="panel stack">
            <h2>问题反馈</h2>
            <Glass label="反馈类型" items={types} index={type} onPick={choose} />
            <form className="stack" onSubmit={submit}>
                <label className="feedbackLabel">
                    <span className="line">
                        <span className="grow">反馈内容</span>
                        <small>{body.length} / 2000</small>
                    </span>
                    <textarea
                        className="feedbackBody"
                        maxLength={2000}
                        required
                        value={body}
                        placeholder={
                            type === 0 ? '在哪一步遇到了问题？请描述操作步骤和实际结果。' : '请写下你的想法…'
                        }
                        onChange={(e) => write(e.target.value)}
                    />
                </label>
                <label className="feedbackLabel">
                    回复邮箱（选填）
                    <input
                        type="email"
                        maxLength={254}
                        value={reply}
                        placeholder="方便作者联系你"
                        onChange={(e) => contact(e.target.value)}
                    />
                </label>
                <p>
                    收件人　<span className="contact">{recipient}</span>
                </p>
                <p>请在邮件应用中确认发送，可附上问题截图。</p>
                <div className="line">
                    <button className="primary" disabled={!body.trim()}>
                        <Send />
                        打开邮件应用
                    </button>
                </div>
            </form>
        </section>
    )
}
