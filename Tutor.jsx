import { useState } from 'react'
import { cloudTask, connected, hosted, premium } from './cloud-client'
import { extract } from './extract'
import { types } from './model'
import { answerImage } from './Ink'
import { MathText } from './Documents'
import { confirmAI } from './ai-confirm'

export function Locked() {
    return <p className="memberHint">会员专享 · 请在「个人中心 → 会员中心」连接服务，兑换会员或刷新权益。</p>
}

// 复用本机文档提取管线。用户看到并可删改将要发送的资料，源文件留在设备。
export function BankBuilder({ task, append, report, chapter, scan, layout, inline = false }) {
    const [source, edit] = useState('')
    const [kind, select] = useState(-1)
    const [count, amount] = useState(5)
    const [difficulty, level] = useState('标准')
    const [name, title] = useState('')
    async function read(file) {
        const pages = []
        try {
            const rows = await extract(file, [], pages, scan, layout, report)
            edit(rows.map((r) => r.text).join('\n'))
            title(file.name.replace(/\.\w+$/, ''))
            report('已提取文字，发送前请核对。')
        } finally {
            pages.forEach((p) => URL.revokeObjectURL(p.src))
        }
    }
    async function create() {
        const confirmed = await confirmAI({
            title: 'AI 一键生成题库',
            action: '确认生成',
            quantity: '生成 ' + count + ' 道题（1 次请求）',
            work: '根据资料生成 ' + difficulty + ' 难度的' + (kind < 0 ? '混合题型' : types[kind]) + '题目',
            scope: '仅发送下方资料框内的文字，不发送原始文件、未显示的页面或本机其他记录。',
            content: '资料 ' + source.length + ' 字：\n' + source,
            model: hosted,
            requests: 1,
            note: '生成结果会标记为 AI 生成，并在预览中逐题核对后才可导入。取消不会发送资料。',
        })
        if (!confirmed) return
        report('正在生成 ' + count + ' 道题…')
        const bank = await cloudTask({ task: 'bank', source: source.trim(), kind, count, difficulty })
        append(bank.map((q) => ({ ...q, ai: true, chapter: name.trim() || chapter.trim() || '期末模拟' })))
        report('已追加 ' + bank.length + ' 道模拟题，请核对后再导入。')
    }
    const content = !premium() ? (
        <Locked />
    ) : (
        <div className="stack">
            <label>
                提取复习资料
                <input
                    type="file"
                    aria-label="出题资料"
                    accept=".pdf,.doc,.docx,.txt,image/*"
                    onChange={(e) => {
                        const file = e.target.files[0]
                        if (file) task(() => read(file))
                        e.target.value = ''
                    }}
                />
            </label>
            <textarea
                aria-label="出题知识点"
                placeholder="输入知识点、粘贴课件，或选文件提取文字"
                value={source}
                onChange={(e) => edit(e.target.value)}
            />
            <div className="line wrap">
                <input
                    aria-label="生成章节"
                    value={name}
                    placeholder="章节名（可选）"
                    onChange={(e) => title(e.target.value)}
                />
                <select aria-label="生成题型" value={kind} onChange={(e) => select(+e.target.value)}>
                    <option value="-1">混合题型</option>
                    {types.map((t, i) => (
                        <option key={i} value={i}>
                            {t}
                        </option>
                    ))}
                </select>
                <select
                    aria-label="生成难度"
                    value={difficulty}
                    onChange={(e) => level(e.target.value)}
                >
                    {['基础', '标准', '提高'].map((v) => (
                        <option key={v}>{v}</option>
                    ))}
                </select>
                <select aria-label="生成数量" value={count} onChange={(e) => amount(+e.target.value)}>
                    {Array.from({ length: 10 }, (_, i) => (
                        <option key={i} value={i + 1}>
                            {i + 1} 题
                        </option>
                    ))}
                </select>
            </div>
            <small>
                {source.length} / 18000 字 · 仅发送上方文字给 {connected()?.host}{' '}
                与模型服务商，成功消耗 1 次。长文请分段。
            </small>
            <button
                className="primary"
                disabled={!source.trim() || source.length > 18000}
                onClick={() => task(create)}
            >
                一键生成并预览
            </button>
        </div>
    )
    if (inline) return content
    return (
        <details className="premiumFeature">
            <summary>AI 一键生成题库 · 会员</summary>
            {content}
        </details>
    )
}

// 建议与最终判分分开保存。提交后的记录及交卷后的回顾可复用同一份建议。
export function Grader({ q, item, save, apply }) {
    const [status, report] = useState('')
    const [busy, wait] = useState(false)
    const [page, pick] = useState(-1)
    const [picture, preview] = useState('')
    const sheets = [item.ink, ...(item.sheets || [])]
    const result = item.assessment
    async function review() {
        wait(true)
        report('正在逐点批改…')
        try {
            const source = JSON.stringify({
                题干: q.text,
                参考答案: q.answer,
                解析: q.why,
                学生作答: item.value,
            })
            item.assessment = await cloudTask({ task: 'grade', source, picture })
            save()
            report('')
        } catch (e) {
            report(e.message)
        } finally {
            wait(false)
        }
    }
    return (
        <details className="premiumFeature">
            <summary>AI 主观题批改 · 会员{result ? ' · ' + result.score + ' 分' : ''}</summary>
            {result && (
                <div className="stack">
                    <b>建议得分 {result.score} / 100</b>
                    <div>
                        <b>评分依据　</b>
                        <MathText text={result.feedback} full />
                    </div>
                    <div>
                        <b>改进建议　</b>
                        <MathText text={result.suggestion} full />
                    </div>
                    <small>仅供参考。采纳后按 60 分及以上记作正确，模考按得分比例计分。仍可手动修改。</small>
                    <button className="soft" disabled={busy} onClick={() => apply(result.score)}>
                        采纳建议分数
                    </button>
                </div>
            )}
            {!premium() ? (
                <Locked />
            ) : (
                <div className="stack">
                    {sheets.some((s) => s.length > 0) && (
                        <select
                            disabled={busy}
                            aria-label="选择批改草稿"
                            value={page}
                            onChange={(e) => {
                                const i = +e.target.value
                                pick(i)
                                preview(i < 0 ? '' : answerImage(sheets[i]))
                            }}
                        >
                            <option value="-1">仅文字作答</option>
                            {sheets.map(
                                (s, i) =>
                                    s.length > 0 && (
                                        <option value={i} key={i}>
                                            附上草稿第 {i + 1} 页
                                        </option>
                                    ),
                            )}
                        </select>
                    )}
                    {picture && (
                        <img
                            src={picture}
                            alt="待发送的手写答案"
                            style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain' }}
                        />
                    )}
                    <small>
                        题干文字、参考答案、解析、作答及所选草稿将发送给 {connected()?.host}{' '}
                        与模型服务商。图片需视觉模型，题图不发送。成功消耗 1 次。
                    </small>
                    <button disabled={busy || (!picture && !item.value.trim())} onClick={review}>
                        {result ? '重新批改' : '提交 AI 批改'}
                    </button>
                    <p role="status">{status}</p>
                </div>
            )}
        </details>
    )
}
