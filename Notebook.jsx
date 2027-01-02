import { modal } from './feedback.js'
import { useState } from 'react'
import { Tools, Sheet } from './Ink'
import { premium } from './cloud-client'
import { randomToken } from './accounts'
import { Locked } from './Tutor'
import { MathText } from './Documents'
import './premium.css'

// 独立保存笔记，题目删除后仍能看到原笔记。只复制点击时所选草稿页，不共享可变数组。
export function Notebook({ db, save, data, pref }) {
    const [selected, choose] = useState(null)
    const [term, search] = useState('')
    const notes = db.notebooks || []
    const active = notes.find((n) => n.id === selected)
    const q = data?.q
    const visible = notes
        .filter(
            (n) =>
                (!q || n.question === q.id) &&
                [n.title, n.tags, n.text].join(' ').toLowerCase().includes(term.trim().toLowerCase()),
        )
        .sort((a, b) => Number(b.pin) - Number(a.pin) || b.updated - a.updated)
    const canEdit = premium()
    function create(lines) {
        const note = {
            id: randomToken(),
            title: q?.chapter || '新笔记',
            question: q?.id,
            tags: '',
            text: '',
            base: lines.slice(),
            overlay: [],
            paper: pref.paper || 0,
            pin: false,
            updated: Date.now(),
        }
        db.notebooks = [note, ...notes]
        save()
        choose(note.id)
    }
    async function remove() {
        if (!await modal('删除笔记', '确定删除这篇笔记及两个图层的笔迹吗？', '删除', 'danger')) return
        db.notebooks = notes.filter((n) => n.id !== selected)
        choose(null)
        save()
    }
    if (active)
        return (
            <Note
                key={selected}
                note={active}
                q={db.questions.find((v) => v.id === active.question)}
                back={() => choose(null)}
                {...{ canEdit, pref, save, remove }}
            />
        )
    return (
        <>
            {q && <p>本题笔记 · {q.chapter}</p>}
            <div className="line wrap">
                <input
                    aria-label="搜索笔记"
                    value={term}
                    onChange={(e) => search(e.target.value)}
                    placeholder="搜索标题、标签或正文"
                />
                {canEdit && (
                    <button className="primary" onClick={() => create([])}>
                        新建笔记
                    </button>
                )}
                {canEdit && !!data?.lines?.length && (
                    <button className="soft" onClick={() => create(data.lines)}>
                        将本页草稿存为笔记
                    </button>
                )}
            </div>
            {!canEdit && <Locked />}
            {!visible.length && <p>暂无匹配笔记。笔记可从练习页关联题目，也可独立创建。</p>}
            <div className="notesGrid">
                {visible.map((n) => (
                    <button key={n.id} className="panel stack" onClick={() => choose(n.id)}>
                        <strong>
                            {n.pin ? '置顶 · ' : ''}
                            {n.title || '未命名'}
                        </strong>
                        <small>
                            {n.tags || '无标签'} · {new Date(n.updated).toLocaleDateString()}
                        </small>
                        <span>
                            {n.text.slice(0, 75) || '手写笔记'} · {n.base.length + n.overlay.length} 笔
                        </span>
                    </button>
                ))}
            </div>
        </>
    )
}

// 底稿与讲解层分别绘制，橡皮、套索和撤销只作用于当前层。
function Note({ note, q, back, canEdit, pref, save, remove }) {
    const [preview, setPreview] = useState(false)
    const [layer, switchTo] = useState('overlay')
    const [hidden, hide] = useState(false)
    const [pen, setPen] = useState({
        tool: 0,
        color: pref.penColor || '#285fe8',
        size: pref.penSize || 2,
        only: !!pref.penOnly,
    })
    function patch(value) {
        if (!canEdit || !premium()) return
        Object.assign(note, value, { updated: Date.now() })
        save()
    }
    const change = (lines) => patch({ [layer]: lines })
    return (
        <div className="stack notePage">
            <div className="line wrap">
                <button className="soft" onClick={back}>
                    返回笔记列表
                </button>
                <input
                    aria-label="笔记标题"
                    placeholder="笔记标题"
                    readOnly={!canEdit}
                    value={note.title}
                    onChange={(e) => patch({ title: e.target.value })}
                />
                <input
                    aria-label="笔记标签"
                    placeholder="标签，如 定积分 易错"
                    readOnly={!canEdit}
                    value={note.tags}
                    onChange={(e) => patch({ tags: e.target.value })}
                />
                {canEdit && (
                    <button onClick={() => patch({ pin: !note.pin })}>
                        {note.pin ? '取消置顶' : '置顶'}
                    </button>
                )}
            </div>
            {q && (
                <details>
                    <summary>关联题目 · {q.chapter}</summary>
                    <MathText text={q.text} />
                </details>
            )}
            <div className="line wrap">
                <b className="grow">笔记正文</b>
                <button className="soft" aria-pressed={preview} onClick={() => setPreview(!preview)}>
                    {preview ? (canEdit ? '继续编辑' : '查看原文') : '排版预览'}
                </button>
            </div>
            {preview ? (
                <div className="panel notePreview">
                    <MathText text={note.text || '还没有文字笔记'} full />
                </div>
            ) : (
                <textarea
                    aria-label="笔记正文"
                    placeholder="整理知识点、解法或错因，支持 Markdown 和 LaTeX 公式…"
                    readOnly={!canEdit}
                    value={note.text}
                    onChange={(e) => patch({ text: e.target.value })}
                />
            )}
            <div className="line wrap">
                {canEdit &&
                    ['base', 'overlay'].map((key, i) => (
                        <button
                            key={key}
                            className={layer === key ? 'primary' : 'soft'}
                            onClick={() => {
                                switchTo(key)
                                hide(false)
                            }}
                        >
                            {i ? '讲解层' : '底稿层'}
                        </button>
                    ))}
                <button
                    className="soft"
                    onClick={() => {
                        switchTo('base')
                        hide(!hidden)
                    }}
                >
                    {hidden ? '显示讲解' : '隐藏讲解自测'}
                </button>
                <small>{canEdit ? '自动保存 · 只修改当前图层' : '只读 · 续期后可继续编辑'}</small>
            </div>
            {canEdit && (
                <Tools
                    key={layer}
                    lines={note[layer]}
                    change={change}
                    pen={pen}
                    setPen={setPen}
                    paper={note.paper}
                    setPaper={(paper) => patch({ paper })}
                />
            )}
            <div className={'noteSheet paper' + note.paper}>
                {['base', 'overlay'].map((key) =>
                    hidden && key === 'overlay' ? null : (
                        <Sheet
                            key={key}
                            lines={note[key]}
                            change={change}
                            pen={pen}
                            readonly={!canEdit || key !== layer}
                        />
                    ),
                )}
            </div>
            <div className="line wrap">
                <small className="grow">完整备份和 WebDAV 同步包含笔记。</small>
                <button className="no" onClick={remove}>
                    删除笔记
                </button>
            </div>
        </div>
    )
}
