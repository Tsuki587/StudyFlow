import { Skeleton, Popover } from './Feedback.jsx'
import { BankBuilder } from './Tutor'
import { valid } from './store'
import { generate } from './Services'
import { useModel, Models } from './Models'
import { useMemo, useState, useRef, useEffect, useLayoutEffect, useId } from 'react'
import { MathText, Pictures, Crop } from './Documents'
import { hasFormat } from './format'
import { types } from './model'
import {
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    CircleHelp,
    ClipboardPaste,
    CloudUpload,
    Ellipsis,
    FileUp,
    LoaderCircle,
    PencilLine,
    Settings2,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    WandSparkles,
    X,
    Check,
} from 'lucide-react'
import { Glass } from './Glass'
import { extract, prepare } from './extract'
import { parseQuestions, inspectImport, review, matchAnswers } from './question-parser'
import { recognizeBatch } from './recognition'
import { recognizeFormula } from './formula'
import { formulaOnly } from './math-detect'
import { cropSource } from './layout'
import { cloudPost, connected } from './cloud-client'
import { loadAI } from './ai'
import { confirmAI } from './ai-confirm'
import { Membership } from './Membership'
import { DeviceCode } from './Profile'
import './intake.css'

const modes = ['离线识别', '混合识别', 'AI 识别', '原卷刷题']
const strategies = ['智能识别', '离线识别', '混合识别', 'AI 识别', '原卷刷题']
const strategyNotes = [
    '自动分析格式、文字层和版面；扫描页先走本地 OCR，异常题再建议 AI。',
    '只在本机解析文字、OCR 和拆题，不调用 AI。',
    '先在本机拆题，仅把待核对或异常题目交给所选 AI 整理。',
    '本机生成预览后，经你确认再把可识别的试题文字交给 AI 整理。',
    '按题号裁剪原卷；适合无法可靠转文字的 PDF 或图片，导入后可看图作答。',
]
const filterItems = [
    { key: 'all', label: '全部' },
    { key: 'review', label: '待核对' },
    { key: 'missing', label: '缺答案' },
    { key: 'formula', label: '公式题' },
]
const formats = [
    { key: 'Word', label: 'Word', short: 'W', accept: '.doc,.docx', colors: ['#8ec5ff', '#2563eb'] },
    { key: 'PDF', label: 'PDF', short: 'PDF', accept: '.pdf', colors: ['#ff9a9a', '#dc2626'] },
    { key: 'TXT', label: 'TXT', short: 'TXT', accept: '.txt', colors: ['#7ce8d1', '#0f9f8f'] },
    { key: '图片', label: '图片', short: 'IMG', accept: 'image/*', colors: ['#cfb3ff', '#7c3aed'] },
    { key: 'JSON', label: 'JSON', short: '{}', accept: '.json', colors: ['#ffd191', '#ea580c'] },
]
const blank = { type: 4, opts: [], text: '', answer: '', why: '', chapter: '手动录入' }

function FormulaPreview({ q }) {
    return (
        <div className="formulaPreview">
            <div>
                <MathText text={q.text} />
            </div>
            {q.type < 2 &&
                q.opts.map((option, i) => (
                    <div className="formulaOption" key={i}>
                        <b>{String.fromCharCode(65 + i)}.</b>
                        <span>
                            <MathText text={option} />
                        </span>
                    </div>
                ))}
        </div>
    )
}

async function stackImages(images) {
    if (!images.length) return
    if (images.length === 1) return images[0]
    const parts = await Promise.all(
        images.map(async (src) => {
            const image = new Image()
            image.src = src
            await image.decode()
            return image
        }),
    )
    const gap = 8
    const width = Math.max(...parts.map((image) => image.naturalWidth))
    const height = parts.reduce((sum, image) => sum + image.naturalHeight, gap * (parts.length - 1))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    let y = 0
    for (const image of parts) {
        ctx.drawImage(image, 0, y)
        y += image.naturalHeight + gap
    }
    return canvas.toDataURL('image/jpeg', 0.95)
}

const missingAnswer = (q) => !q.answer && !q.answerImages?.length
const isFormulaQuestion = (q) => formulaOnly(q) || Boolean(q.latex)

function questionPreview(indices, list, limit = 2) {
    const rows = indices.slice(0, limit).map((i) => {
        const q = list[i]
        const text = [q.text, ...q.opts].join(' ').replace(/\s+/g, ' ').slice(0, 72)
        return '第 ' + (i + 1) + ' 题：' + (text || '（无文字）')
    })
    if (indices.length > limit) rows.push('…共 ' + indices.length + ' 题')
    return rows.join('\n')
}

function kindOf(file) {
    const name = file.name.toLowerCase()
    if (/\.json$/.test(name)) return 'JSON'
    if (/\.(doc|docx)$/.test(name)) return 'Word'
    if (/\.pdf$/.test(name)) return 'PDF'
    if (/\.txt$/.test(name)) return 'TXT'
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/.test(name)) return '图片'
    return '文件'
}

function sizeOf(bytes) {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1048576) return (bytes / 1024).toFixed(1).replace(/\.0$/, '') + ' KB'
    return (bytes / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB'
}

export function Editor({ q, edit, remove, pages = [], showSource = false }) {
    const math = [q.text, ...q.opts].some(hasFormat)
    const inputs = (
        <>
            <textarea value={q.text} placeholder="题干" onChange={(e) => edit({ text: e.target.value })} />
            {q.type < 2 && (
                <textarea
                    value={q.opts.join('\n')}
                    placeholder="每行填写一个选项，不含 A、B 等序号"
                    onChange={(e) => edit({ opts: e.target.value.split('\n') })}
                />
            )}
        </>
    )
    return (
        <section className="edit">
            <div className="line">
                <select
                    aria-label="题型"
                    value={q.type}
                    onChange={(e) => {
                        const type = +e.target.value
                        edit({ type, opts: type === 2 ? ['正确', '错误'] : type > 2 ? [] : q.opts })
                    }}
                >
                    {types.map((v, i) => (
                        <option value={i} key={i}>
                            {v}
                        </option>
                    ))}
                </select>
                <input
                    className="grow"
                    value={q.chapter}
                    placeholder="章节"
                    onChange={(e) => edit({ chapter: e.target.value })}
                />
                {remove && (
                    <button onClick={remove} title="移除本题">
                        <Trash2 />
                    </button>
                )}
            </div>
            {(math || (q.type < 2 && q.opts.length > 0)) && <FormulaPreview q={q} />}
            {showSource ? (
                <details>
                    <summary>编辑题干与公式源码</summary>
                    {inputs}
                </details>
            ) : (
                inputs
            )}
            {!showSource && <Pictures q={q} />}
            {q.images?.length > 0 && (
                <button
                    onClick={() =>
                        edit({ images: q.images.slice(0, -1), paper: q.images.length > 1 && q.paper })
                    }
                >
                    移除末张插图
                </button>
            )}
            {pages.length > 0 && (
                <Crop pages={pages} attach={(src) => edit({ images: [...(q.images || []), src] })} />
            )}
            {q.ai && <b className="tag">AI 生成 · 请核对</b>}
            {q.type >= 4 && q.answer.includes('\n') ? (
                <textarea aria-label="参考解答" value={q.answer} onChange={(e) => edit({ answer: e.target.value })} />
            ) : (
                <input
                    value={q.answer}
                    placeholder={q.answerImages?.length ? '已提取原卷答案图，可补充文字' : '参考答案，选择题填字母，留空则自评'}
                    onChange={(e) =>
                        edit({
                            answer:
                                q.type < 3
                                    ? [...new Set(e.target.value.toUpperCase().replace(/[、，,\s]/g, ''))]
                                          .sort()
                                          .join('')
                                    : e.target.value,
                        })
                    }
                />
            )}
            {hasFormat(q.answer) && (
                <div>
                    <MathText text={q.answer} />
                </div>
            )}
            {(q.solutionImage || !!q.answerImages?.length) && (
                <>
                    {!!q.answerImages?.length && (
                        <button onClick={() => edit({ answerImages: [] })}>移除答案图</button>
                    )}
                    {q.solutionImage && (
                        <button onClick={() => edit({ solutionImage: undefined })}>移除解析图，改用文字</button>
                    )}
                </>
            )}
            {!q.solutionImage && <textarea value={q.why} placeholder="解析" onChange={(e) => edit({ why: e.target.value })} />}
            {!q.solutionImage && hasFormat(q.why) && (
                <div>
                    <MathText text={q.why} full />
                </div>
            )}
        </section>
    )
}

function ReadOnlyQuestion({ q }) {
    const formula = [q.text, ...q.opts, q.answer, q.why].some(hasFormat)
    return (
        <div className="questionView">
            <div className="questionTags">
                <span className="questionType">{types[q.type]}</span>
                {q.ai && <b className="tag">AI 生成 · 请核对</b>}
                {q.latex && <b className="tag">公式已转 LaTeX</b>}
                {q.paper && <b className="tag">用题图作答</b>}
            </div>
            <div className="questionText">
                <MathText text={q.text || '（未识别到题干）'} full />
            </div>
            {q.opts.length > 0 && (
                <ol className="readOptions">
                    {q.opts.map((option, i) => (
                        <li key={i}>
                            <b>{String.fromCharCode(65 + i)}.</b>
                            <span>
                                <MathText text={option} />
                            </span>
                        </li>
                    ))}
                </ol>
            )}
            <Pictures q={q} />
            <div className="readTools">
                <details className="qaDetails">
                    <summary>参考答案{missingAnswer(q) ? ' · 未识别到' : ''}</summary>
                    {q.answer ? (
                        <MathText text={q.answer} full />
                    ) : (
                        !q.answerImages?.length && <small>可展开编辑自行补充，或留空按自评处理。</small>
                    )}
                    {!!q.answerImages?.length && (
                        <div className="answerImages">
                            {q.answerImages.map((src, i) => (
                                <img key={i} src={src} alt="原卷答案" />
                            ))}
                        </div>
                    )}
                </details>
                <details className="qaDetails">
                    <summary>详细解析{q.why || q.solutionImage ? '' : ' · 暂无'}</summary>
                    {q.solutionImage ? (
                        <img className="solutionImage" src={q.solutionImage} alt="原卷解析" />
                    ) : q.why ? (
                        <MathText text={q.why} full />
                    ) : (
                        <small>未识别到解析。</small>
                    )}
                </details>
                {formula && (
                    <details className="qaDetails">
                        <summary>公式源码</summary>
                        <pre className="formulaSource">
                            {[q.text, ...q.opts, q.answer ? '答案：' + q.answer : '', q.why].filter(Boolean).join('\n')}
                        </pre>
                        <small>编辑时可修改 LaTeX 源码，右侧紧邻题意核对。</small>
                    </details>
                )}
            </div>
        </div>
    )
}

function FormatIcon({ kind }) {
    const id = 'fmt' + useId().replace(/\W/g, '')
    const item = formats.find((f) => f.key === kind) || formats[0]
    const [light, dark] = item.colors
    const isImage = kind === '图片'
    return (
        <svg viewBox="0 0 48 58" className="formatIcon" aria-hidden="true">
            <defs>
                <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor={light} />
                    <stop offset="1" stopColor={dark} />
                </linearGradient>
            </defs>
            <path
                d="M10 3h20l10 10v38a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z"
                fill={'url(#' + id + ')'}
            />
            <path d="M30 3v8a2 2 0 0 0 2 2h8" fill="#fff" opacity=".4" />
            <path d="M13 8h14v2H13z" fill="#fff" opacity=".28" />
            {isImage ? (
                <>
                    <rect x="15" y="27" width="18" height="14" rx="2.5" fill="#fff" opacity=".92" />
                    <circle cx="20" cy="31.5" r="1.6" fill={dark} />
                    <path d="m17 39 5-5 3 3 2.5-2.5L31 39Z" fill={dark} />
                </>
            ) : (
                <text
                    x="24"
                    y="39"
                    textAnchor="middle"
                    fill="#fff"
                    fontSize={kind === 'Word' ? 16 : kind === 'JSON' ? 12 : 10.5}
                    fontWeight="750"
                    fontFamily="Segoe UI, Arial, sans-serif"
                >
                    {item.short}
                </text>
            )}
            <path d="M9 50h27" stroke="#fff" strokeOpacity=".35" strokeWidth="1.4" />
        </svg>
    )
}

function AIStatus({ onClick, online, session, member, loading, error, custom }) {
    let first
    let second
    if (!online) {
        first = '离线可用'
        second = session ? '联网后刷新云端额度' : '本地导入不受影响'
    } else if (!session) {
        first = custom ? '自定义 API' : '离线可用'
        second = custom ? '离线可用 · 不扣云端次数' : '未登录也可导入'
    } else if (member) {
        first = member.unlimited ? 'AI 不限次数' : member.balance != null ? 'AI 剩余 ' + member.balance + ' 次' : '云端 AI 已连接'
        const active = member.permanent || member.expiry > Date.now()
        second = member.permanent
            ? '永久会员'
            : active
              ? '会员有效期 ' + Math.ceil((member.expiry - Date.now()) / 86400000) + ' 天'
              : '会员已到期'
        if (custom) second += ' · 自定义 API'
    } else if (loading) {
        first = '读取云端额度…'
        second = custom ? '自定义 API · 离线可用' : '离线可用'
    } else {
        first = '云端 AI 已连接'
        second = error ? '额度待刷新' : custom ? '自定义 API · 离线可用' : '离线可用'
    }
    return (
        <button type="button" className="aiStatus" onClick={onClick} title="查看与刷新会员额度">
            <span className="aiStatusMain">{first}</span>
            <span className="aiStatusSub">{second}</span>
        </button>
    )
}

function QuestionMore({ q, merge, split, remove, undo, canUndo }) {
    const [anchor, setAnchor] = useState(null)
    return (
        <>
            <button
                type="button"
                className="iconButton questionMore"
                aria-label="题目更多操作"
                title="更多操作"
                onClick={(e) => setAnchor(e.currentTarget)}
            >
                <Ellipsis />
            </button>
            {anchor && (
                <Popover anchor={anchor} close={() => setAnchor(null)}>
                    <button disabled={!merge} onClick={merge}>
                        合并到上题
                    </button>
                    <button disabled={!q.text.includes('\n')} onClick={split}>
                        从首个换行拆分
                    </button>
                    {canUndo && <button onClick={undo}>撤销上次修改</button>}
                    <button className="dangerText" onClick={remove}>
                        删除题目
                    </button>
                </Popover>
            )}
        </>
    )
}

function Compare({
    check,
    q,
    pages,
    patch,
    remove,
    split,
    merge,
    rerun,
    ai,
    busy,
    undo,
    canUndo,
    pane,
    setPane,
    canFormula,
    convertFormula,
    visionReady,
}) {
    const [raw, write] = useState(q.source?.raw || '')
    const [part, pick] = useState(0)
    const [editing, setEditing] = useState(false)
    const regions = q.source?.regions || []
    const [level, reason] = check
    const sourcePages = regions.length ? regions.map((r) => r.page) : q.source ? [] : pages
    const showSource = q.paper && (!!q.solutionImage || [q.text, ...q.opts].some(hasFormat))
    const rawInput = <textarea aria-label="原题文字" value={raw} onChange={(e) => write(e.target.value)} />
    return (
        <>
            <div className="paneTabs" role="group" aria-label="核对视图">
                <button
                    type="button"
                    aria-pressed={pane === 'result'}
                    className={pane === 'result' ? 'active' : ''}
                    onClick={() => setPane('result')}
                >
                    识别结果
                </button>
                <button
                    type="button"
                    aria-pressed={pane === 'source'}
                    className={pane === 'source' ? 'active' : ''}
                    onClick={() => setPane('source')}
                >
                    原文对照
                </button>
            </div>
            <div className="compare questionCompare" data-pane={pane}>
                <section className="original">
                    <div className="line wrap paneHeading">
                        <h3 className="grow">原文对照</h3>
                        {q.source?.num && <span className="tag">原题 {q.source.num}</span>}
                        {q.source?.hint != null && <small>{types[q.source.hint]}</small>}
                    </div>
                    {showSource && <Pictures q={q} />}
                    {sourcePages.length > 0 && (
                        <Crop
                            key={part}
                            pages={sourcePages}
                            region={regions[part]}
                            attach={(src) => patch({ images: [...(q.images || []), src] })}
                            replace={(src) => {
                                const images = q.paper ? [...q.images] : []
                                images[q.paper ? Math.min(part, images.length) : 0] = src
                                patch({ paper: true, images })
                            }}
                        />
                    )}
                    {regions.length > 1 && (
                        <select aria-label="原卷区域" value={part} onChange={(e) => pick(+e.target.value)}>
                            {regions.map((region, i) => (
                                <option key={i} value={i}>
                                    {i + 1} · {region.page.title}
                                </option>
                            ))}
                        </select>
                    )}
                    {q.source && (
                        <>
                            {showSource ? (
                                <details>
                                    <summary>查看或修改提取文字</summary>
                                    {rawInput}
                                </details>
                            ) : (
                                rawInput
                            )}
                            {q.source.reference && (
                                <p className="keyText">匹配的参考答案　{q.source.reference}</p>
                            )}
                            <div className="line wrap">
                                <button
                                    className="soft"
                                    disabled={!raw.trim() || busy}
                                    onClick={() => rerun(raw)}
                                >
                                    重新拆题
                                </button>
                                {!formulaOnly(q) && !q.latex && (
                                    <button className="soft" disabled={busy || !raw.trim()} onClick={() => ai(raw)}>
                                        AI 重识别
                                    </button>
                                )}
                            </div>
                            <small>
                                {formulaOnly(q) || q.latex
                                    ? '使用「本题转 LaTeX」识别题图，保留原答案和解析。'
                                    : 'AI 重识别会在你确认后，仅发送本题文字和已匹配参考答案。'}
                            </small>
                        </>
                    )}
                    {q.paper && (
                        <p>确认题图不含答案。展开原页，拖动手写笔重新框选，可替换当前题图。</p>
                    )}
                </section>
                <section className="result">
                    <div className="line wrap paneHeading">
                        <h3>识别结果</h3>
                        <div className="grow" />
                        <span className={'checkLabel level' + level}>{reason}</span>
                        <button
                            type="button"
                            className="soft editToggle"
                            aria-pressed={editing}
                            onClick={() => setEditing(!editing)}
                        >
                            {editing ? '完成编辑' : '编辑'}
                        </button>
                        <QuestionMore
                            q={q}
                            merge={merge}
                            split={split}
                            remove={remove}
                            undo={undo}
                            canUndo={canUndo}
                        />
                    </div>
                    {editing ? (
                        <Editor q={q} edit={patch} remove={remove} showSource={showSource} />
                    ) : (
                        <ReadOnlyQuestion q={q} />
                    )}
                    <div className="line wrap questionActions">
                        {q.images?.length > 0 && (
                            <label className="line paperToggle">
                                <input
                                    type="checkbox"
                                    checked={!!q.paper}
                                    onChange={(e) => patch({ paper: e.target.checked })}
                                />
                                用题图作答
                            </label>
                        )}
                        {canFormula && (
                            <button
                                className="soft"
                                disabled={!visionReady || busy}
                                onClick={convertFormula}
                            >
                                本题转 LaTeX
                            </button>
                        )}
                    </div>
                </section>
            </div>
        </>
    )
}

function Sheet({ title, subtitle, onClose, children }) {
    const ref = useRef()
    useLayoutEffect(() => {
        const sheet = ref.current
        sheet.showModal()
        return () => sheet.close()
    }, [])
    return (
        <dialog
            ref={ref}
            className="importSheet"
            aria-label={title}
            onCancel={(e) => {
                e.preventDefault()
                onClose()
            }}
            onClick={(e) => {
                if (e.target === ref.current) onClose()
            }}
        >
            <div className="sheetHead">
                <div className="grow">
                    <h2>{title}</h2>
                    {subtitle && <small>{subtitle}</small>}
                </div>
                <button type="button" className="iconButton" aria-label="关闭面板" title="关闭" onClick={onClose}>
                    <X />
                </button>
            </div>
            <div className="sheetBody">{children}</div>
        </dialog>
    )
}

function AdvancedSheet({
    db,
    identity,
    space,
    path,
    name,
    setName,
    strategy,
    setStrategy,
    layout,
    setLayout,
    scan,
    setScan,
    keepImage,
    setKeepImage,
    answerKey,
    setAnswerKey,
    loadAnswerFile,
    matchKey,
    listReady,
    reader,
    vision,
    writer,
    formulas,
    convertFormulas,
    onClose,
    busy,
    msg,
}) {
    return (
        <Sheet title="高级设置" subtitle="全部原有导入能力都保留在这里" onClose={onClose}>
            <section className="settingGroup">
                <h3>基础信息</h3>
                <label className="settingField">
                    选择或输入科目
                    <input
                        list="intake-subjects"
                        value={name}
                        placeholder="选择或输入科目"
                        onChange={(e) => setName(e.target.value)}
                    />
                </label>
                <datalist id="intake-subjects">
                    {db.subjects.map((s) => (
                        <option key={s.id}>{s.name}</option>
                    ))}
                </datalist>
                <div className="settingReadonly">
                    <span>目标题库</span>
                    <strong>{space || '当前学习空间'}</strong>
                </div>
                <div className="settingReadonly">
                    <span>目标文件夹</span>
                    <strong>{path || '题库根目录'}</strong>
                </div>
            </section>
            <section className="settingGroup">
                <h3>识别策略</h3>
                <Glass label="识别策略" items={strategies} index={strategy} onPick={setStrategy} />
                <p className="settingNote">{strategyNotes[strategy]}</p>
            </section>
            <section className="settingGroup">
                <h3>文档解析</h3>
                <label className="settingField">
                    页面分栏
                    <select aria-label="页面分栏" value={layout} onChange={(e) => setLayout(+e.target.value)}>
                        <option value="0">自动分栏</option>
                        <option value="1">单栏</option>
                        <option value="2">双栏 · 先左后右</option>
                    </select>
                </label>
                <label className="checkLine">
                    <input type="checkbox" checked={scan} onChange={() => setScan(!scan)} />
                    对 PDF 每一页强制使用 OCR
                </label>
                <label className="checkLine">
                    <input type="checkbox" checked={keepImage} onChange={() => setKeepImage(!keepImage)} />
                    公式/带图题保留原始页面
                </label>
                <p className="settingNote">智能识别会逐页判断文字层与扫描页；这些开关用于手动指定策略或补充参数。</p>
            </section>
            <section className="settingGroup">
                <h3>独立答案与题号匹配</h3>
                <label className="soft fileButton">
                    <FileUp size={17} />
                    选择独立答案文件
                    <input
                        type="file"
                        aria-label="选择独立答案文件"
                        accept=".doc,.docx,.txt,.pdf,image/*"
                        onChange={(e) => {
                            const file = e.target.files[0]
                            e.target.value = ''
                            if (file) loadAnswerFile(file)
                        }}
                    />
                </label>
                <textarea
                    aria-label="独立答案文本"
                    value={answerKey}
                    placeholder="1. A  2. BC"
                    onChange={(e) => setAnswerKey(e.target.value)}
                />
                <button
                    type="button"
                    className="soft"
                    disabled={!answerKey.trim() || !listReady || busy}
                    onClick={matchKey}
                >
                    匹配当前缺答题
                </button>
            </section>
            <section className="settingGroup">
                <h3>AI 与公式</h3>
                <div className="settingPicker">{reader.picker}</div>
                <div className="settingPicker">{vision.picker}</div>
                <div className="settingPicker">{writer.picker}</div>
                {formulas.length > 0 && (
                    <button
                        type="button"
                        className="soft"
                        disabled={!vision.id || busy}
                        onClick={() => {
                            onClose()
                            convertFormulas()
                        }}
                    >
                        公式转 LaTeX {formulas.length} 题
                    </button>
                )}
                <details className="modelConfig">
                    <summary>模型配置（本机）</summary>
                    <Models />
                </details>
                <details className="memberConfig">
                    <summary>会员与云端次数</summary>
                    <Membership identity={identity} db={db} DeviceCode={DeviceCode} />
                </details>
            </section>
            {busy && <Skeleton label={msg || '正在处理…'} />}
            {!busy && msg && (
                <p className="settingMessage" role="status">
                    {msg}
                </p>
            )}
        </Sheet>
    )
}

function BatchSheet({
    onClose,
    list,
    previous,
    missing,
    aiCount,
    formulas,
    hasReader,
    hasVision,
    hasWriter,
    hasKey,
    onType,
    onDedupe,
    onAI,
    onMatch,
    onGenerate,
    onFormula,
    onUndo,
}) {
    return (
        <Sheet title="批量操作" subtitle={'当前 ' + list.length + ' 道题'} onClose={onClose}>
            <section className="settingGroup">
                <h3>题型</h3>
                <select
                    aria-label="批量设置题型"
                    value=""
                    onChange={(e) => onType(+e.target.value)}
                >
                    <option value="" disabled>
                        批量设置题型
                    </option>
                    {types.map((v, i) => (
                        <option key={v} value={i}>
                            {v}
                        </option>
                    ))}
                </select>
                <p className="settingNote">批量改题型会保留已有题干、选项与答案，只调整题目类型和对应选项结构。</p>
            </section>
            <section className="settingGroup">
                <h3>整理与去重</h3>
                <button type="button" className="soft" onClick={onDedupe}>
                    按题干去重
                </button>
            </section>
            <section className="settingGroup">
                <h3>AI 辅助</h3>
                <button
                    type="button"
                    className="soft"
                    disabled={!aiCount || !hasReader}
                    onClick={onAI}
                >
                    AI 识别 {aiCount} 题
                </button>
                <button type="button" className="soft" disabled={!hasKey} onClick={onMatch}>
                    匹配当前缺答题
                </button>
                <button
                    type="button"
                    className="soft"
                    disabled={!missing.length || !hasWriter}
                    onClick={onGenerate}
                >
                    批量生成缺失答案和解析
                </button>
                <small>AI 调用前会显示题目数量、发送范围和真实额度；取消后仍可继续本地导入。</small>
            </section>
            <section className="settingGroup">
                <h3>公式与撤销</h3>
                <button
                    type="button"
                    className="soft"
                    disabled={!formulas.length || !hasVision}
                    onClick={onFormula}
                >
                    公式转 LaTeX {formulas.length} 题
                </button>
                {previous && (
                    <button type="button" className="soft" onClick={onUndo}>
                        撤销上次批改
                    </button>
                )}
                {!list.length && previous && (
                    <button type="button" className="soft" onClick={onUndo}>
                        撤销删除
                    </button>
                )}
            </section>
        </Sheet>
    )
}

export function Importer({ db, save, open, go, start, path, identity, space }) {
    const reader = useModel('recognize')
    const vision = useModel('formula', reader.id)
    const writer = useModel('generate')
    const [stage, setStage] = useState('home')
    const [sheet, setSheet] = useState(null)
    const [name, setName] = useState(db.subjects[0]?.name || '')
    const [pasted, setPasted] = useState('')
    const [answerKey, setAnswerKey] = useState('')
    const [list, setList] = useState([])
    const [msg, setMsg] = useState('')
    const [busy, setBusy] = useState(false)
    const [strategy, setStrategy] = useState(0)
    const [scan, setScan] = useState(false)
    const [keepImage, setKeepImage] = useState(true)
    const [layout, setLayout] = useState(0)
    const [pages, setPages] = useState([])
    const [filter, setFilter] = useState('all')
    const [selected, setSelected] = useState(0)
    const [previous, remember] = useState(null)
    const [pane, setPane] = useState('result')
    const [files, setFiles] = useState([])
    const [found, setFound] = useState(0)
    const [cancelling, setCancelling] = useState(false)
    const [member, setMember] = useState(null)
    const [memberLoading, setMemberLoading] = useState(false)
    const [memberError, setMemberError] = useState('')
    const [online, setOnline] = useState(() => navigator.onLine)
    const [imported, setImported] = useState({ count: 0, questions: [] })
    const resources = useRef([])
    const controller = useRef(null)
    const fileId = useRef(0)
    const formatInputs = useRef({})
    const mainInput = useRef(null)
    const sheetSeen = useRef(false)
    const previewTop = useRef(null)
    const mode = strategy === 0 ? 0 : strategy - 1

    const checksByRow = useMemo(() => inspectImport(list), [list])
    const levels = checksByRow.map(([level]) => level)
    const allIndices = list.map((_, i) => i)
    const eligibleText = allIndices.filter((i) => {
        const q = list[i]
        return q.source?.raw && !formulaOnly(q) && !q.latex && (mode === 2 || levels[i] !== 0)
    })
    const aiIndices =
        strategy === 3
            ? allIndices.filter((i) => list[i].source?.raw && !formulaOnly(list[i]) && !list[i].latex)
            : strategy === 0 || strategy === 2
              ? eligibleText
              : []
    const formulas = allIndices.filter((i) => formulaOnly(list[i]))
    const formulaFilterCount = allIndices.filter((i) => isFormulaQuestion(list[i])).length
    const missing = allIndices.filter((i) => missingAnswer(list[i]))
    const normalCount = levels.filter((level) => level === 0).length
    const reviewCount = levels.filter((level) => level !== 0).length
    const errorCount = levels.filter((level) => level === 2).length
    const missingCount = missing.length
    const formulaCount = formulas.length
    const custom = loadAI().profiles.some((p) => p.endpoint && p.model)
    const session = connected()

    const matches = (i, key) => {
        const q = list[i]
        if (key === 'all') return true
        if (key === 'normal') return levels[i] === 0
        if (key === 'review') return levels[i] !== 0
        if (key === 'error') return levels[i] === 2
        if (key === 'missing') return missingAnswer(q)
        if (key === 'formula') return isFormulaQuestion(q)
        return true
    }
    const visible = allIndices.filter((i) => matches(i, filter))
    const at = visible.includes(selected) ? selected : visible[0]
    const current = at == null ? null : list[at]
    const pos = at == null ? -1 : visible.indexOf(at)
    const canFormula = current && (formulaOnly(current) || (current.latex && current.source?.regions?.length > 0))

    useEffect(() => {
        window.studyImportBack = () => {
            if (stage === 'preview') {
                setStage('home')
                return true
            }
            if (stage === 'processing') {
                if (controller.current) {
                    controller.current.abort()
                    setCancelling(true)
                }
                return true
            }
            if (stage === 'done') {
                open('')
                return true
            }
            return false
        }
        return () => {
            delete window.studyImportBack
        }
    }, [stage, open])

    useEffect(() => {
        const dialog = document.querySelector('.intake')?.closest('dialog')
        if (dialog) dialog.scrollTop = 0
    }, [stage])

    useEffect(() => {
        refreshMember()
        function onlineNow() {
            setOnline(true)
            refreshMember()
        }
        function offlineNow() {
            setOnline(false)
        }
        window.addEventListener('online', onlineNow)
        window.addEventListener('offline', offlineNow)
        return () => {
            window.removeEventListener('online', onlineNow)
            window.removeEventListener('offline', offlineNow)
        }
    }, [])

    useEffect(() => {
        if (sheet) sheetSeen.current = true
        else if (sheetSeen.current) {
            sheetSeen.current = false
            refreshMember()
            window.dispatchEvent(new Event('study-ai-changed'))
        }
    }, [sheet])

    useEffect(
        () => () => {
            controller.current?.abort()
            resources.current.forEach((page) => URL.revokeObjectURL(page.src))
        },
        [],
    )

    async function refreshMember() {
        const active = connected()
        if (!active) {
            setMember(null)
            setMemberError('')
            setMemberLoading(false)
            return
        }
        setMemberLoading(true)
        try {
            const result = await cloudPost(active, 'me')
            if (connected()?.token !== active.token) return
            setMember(result)
            setMemberError('')
        } catch (e) {
            setMember(null)
            setMemberError(e.message)
        } finally {
            setMemberLoading(false)
        }
    }

    function chooseFiles(event) {
        const picked = Array.from(event.target.files || [])
        event.target.value = ''
        if (!picked.length || busy || controller.current) return
        runFiles(picked)
    }

    function updateFile(records, index, changes) {
        records[index] = { ...records[index], ...changes }
        setFiles([...records])
    }

    async function runFiles(picked) {
        if (controller.current) return
        const aborter = new AbortController()
        controller.current = aborter
        const signal = aborter.signal
        const records = picked.map((file) => ({
            id: ++fileId.current,
            name: file.name,
            kind: kindOf(file),
            size: file.size,
            status: 'wait',
            message: '等待读取',
            count: 0,
        }))
        setFiles(records)
        setFound(0)
        setMsg('')
        setStage('processing')
        setBusy(true)
        setCancelling(false)
        const bank = []
        const pagesAll = []
        const newResources = []
        let failed = 0
        let cancelled = false
        try {
            for (let i = 0; i < picked.length; i++) {
                if (signal.aborted) {
                    cancelled = true
                    break
                }
                const file = picked[i]
                const isJson = /\.json$/i.test(file.name)
                const images = []
                const previews = []
                let fileCount = 0
                updateFile(records, i, {
                    status: 'working',
                    message: isJson ? '正在读取题库数据…' : '正在读取文档…',
                })
                try {
                    if (isJson) {
                        const parsed = JSON.parse(await file.text())
                        const copy = parsed?.bank
                        if (!valid(copy)) throw Error('请选择导出的题库文件。')
                        if (!copy.questions.length) throw Error('题库文件中没有题目。')
                        if (copy.subjects?.[0]?.name) setName(copy.subjects[0].name)
                        bank.push(...copy.questions)
                        fileCount = copy.questions.length
                        if (signal.aborted) throw new DOMException('已取消导入。', 'AbortError')
                    } else {
                        const rows = await extract(
                            file,
                            images,
                            previews,
                            scan,
                            layout,
                            (text) => updateFile(records, i, { message: text }),
                            { signal, autoScan: strategy === 0 },
                        )
                        if (signal.aborted) throw new DOMException('已取消导入。', 'AbortError')
                        updateFile(records, i, { message: '正在拆分题目并检查结构…' })
                        const chapter = file.name.replace(/\.\w+$/, '')
                        if (mode === 3 && !previews.length)
                            throw Error('原卷模式支持 PDF 或图片，Word 可另存为 PDF 后导入。')
                        if (!rows.length && !previews.length) throw Error('未读到文字，请检查文件内容。')
                        const questions = await prepare(
                            rows,
                            picked.length > 1 ? '' : answerKey,
                            chapter,
                            images,
                            previews,
                            mode === 3,
                            keepImage,
                        )
                        if (signal.aborted) throw new DOMException('已取消导入。', 'AbortError')
                        bank.push(...questions)
                        fileCount = questions.length
                    }
                    newResources.push(...previews)
                    pagesAll.push(...previews)
                    updateFile(records, i, {
                        status: 'done',
                        count: fileCount,
                        message: '已完成 · ' + fileCount + ' 题',
                    })
                    setFound((value) => value + fileCount)
                } catch (e) {
                    previews.forEach((page) => URL.revokeObjectURL(page.src))
                    const aborted = signal.aborted || e?.name === 'AbortError'
                    if (aborted) {
                        cancelled = true
                        updateFile(records, i, { status: 'cancelled', message: '已取消' })
                        break
                    }
                    failed++
                    updateFile(records, i, { status: 'failed', message: e.message || '读取失败' })
                }
            }
            if (signal.aborted) {
                records.forEach((record) => {
                    if (record.status === 'wait')
                        Object.assign(record, { status: 'skipped', message: '未处理' })
                })
                setFiles([...records])
            }
            if (picked.length > 1 && answerKey.trim()) {
                const answers = matchAnswers(
                    bank.filter((q) => q.source),
                    answerKey,
                )
                for (const [q, matched] of answers) {
                    if (q.answer) continue
                    if (matched.answer)
                        Object.assign(q, {
                            answer: matched.answer,
                            why: q.why || matched.why,
                            type: matched.type,
                            opts: matched.opts,
                        })
                    Object.assign(q.source, matched.source)
                }
            }
            if (bank.length) {
                resources.current.forEach((page) => URL.revokeObjectURL(page.src))
                resources.current = newResources
                setPages(pagesAll)
                setList(bank)
                remember(null)
                setFilter('all')
                setSelected(0)
                setPane('result')
                setStage('preview')
                setMsg(
                    cancelled
                        ? '已取消后续文件，已完成的 ' + bank.length + ' 题保留在预览中。'
                        : failed
                          ? '已识别 ' + bank.length + ' 题；' + failed + ' 个文件读取失败，已完成的结果已保留。'
                          : '已生成本机预览。核对后可继续本地处理，AI 只在确认后调用。',
                )
            } else {
                newResources.forEach((page) => URL.revokeObjectURL(page.src))
                if (cancelled) {
                    setStage('home')
                    setMsg('已取消导入，未完成的文件没有加入题库。')
                } else {
                    setStage('processing')
                    setMsg(failed ? '文件未能识别，请查看失败原因后返回重试。' : '未识别出题目。')
                }
            }
        } finally {
            if (controller.current === aborter) controller.current = null
            setBusy(false)
            setCancelling(false)
        }
    }

    function cancelProcessing() {
        if (!controller.current) return
        setCancelling(true)
        controller.current.abort()
    }

    async function task(action) {
        if (busy) return
        setBusy(true)
        setMsg('')
        try {
            await action()
        } catch (e) {
            if (e?.name !== 'AbortError') setMsg('处理失败。' + e.message)
        } finally {
            setBusy(false)
            refreshMember()
        }
    }

    function patch(changes) {
        if (at == null) return
        remember(null)
        setList(list.map((q, i) => (i === at ? { ...q, ...changes } : q)))
        if (filter !== 'all' && !matches(at, filter)) setFilter('all')
    }

    function replace(count, items, start = at) {
        if (start == null) return
        remember({ list, index: start, filter })
        const next = [...list.slice(0, start), ...items, ...list.slice(start + count)]
        setList(next)
        setFilter('all')
        setSelected(Math.min(start, Math.max(0, next.length - 1)))
    }

    function undo() {
        if (!previous) return
        setList(previous.list)
        setFilter(previous.filter || 'all')
        setSelected(previous.index)
        remember(null)
        setMsg('已撤销上次修改。')
    }

    function focus(index) {
        setFilter('all')
        setSelected(Math.max(0, index))
    }

    function jump(key) {
        const index = allIndices.find((i) => matches(i, key))
        if (index == null) return
        setFilter(key)
        setSelected(index)
        requestAnimationFrame(() =>
            requestAnimationFrame(() =>
                previewTop.current?.scrollIntoView({
                    block: 'start',
                    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                }),
            ),
        )
    }

    function append(bank, message) {
        if (!bank.length) {
            setMsg(message || '未识别出题目。')
            return
        }
        setList([...list, ...bank])
        remember(null)
        setSelected(list.length)
        setFilter('all')
        setPane('result')
        setStage('preview')
        setSheet(null)
        setMsg(message || '')
    }

    function reparse(value) {
        if (!current) return
        const prefix = current.source.hint != null ? types[current.source.hint] + '\n' : ''
        const result = parseQuestions(prefix + value, answerKey, current.chapter)
        if (!result.length) {
            setMsg('未找到题目。')
            return
        }
        const first = result[0]
        first.images = current.images
        first.paper = current.paper
        first.source.regions = current.source.regions
        if (result.length === 1) {
            first.solutionImage = current.solutionImage
            first.answerImages = current.answerImages
            if (!first.answer) first.answer = current.answer
            if (!first.why) first.why = current.why
        }
        replace(1, result)
        setMsg('已重新拆分本题，请核对。')
    }

    function matchKey() {
        if (!answerKey.trim()) {
            setMsg('请先粘贴答案或选择答案文件。')
            return
        }
        const applicable = list.filter((q) => q.source)
        const updated = matchAnswers(applicable, answerKey)
        let count = 0
        remember({ list, index: at ?? 0, filter })
        setList(
            list.map((q) => {
                const item = updated.get(q)
                if (!item || q.answer) return q
                if (item.answer) count++
                return {
                    ...q,
                    type: item.type ?? q.type,
                    opts: item.opts ?? q.opts,
                    answer: item.answer,
                    why: q.why || item.why,
                    source: { ...q.source, ...item.source },
                }
            }),
        )
        setMsg('新增匹配 ' + count + ' 题。重号和缺少依据的题目需要核对。')
    }

    async function loadAnswerFile(file) {
        const previews = []
        setBusy(true)
        setMsg('')
        try {
            const rows = await extract(file, [], previews, scan, layout, setMsg, {
                autoScan: strategy === 0,
            })
            setAnswerKey(rows.map((row) => row.text).join('\n'))
            setMsg('答案已读取，可匹配当前预览或继续导入。')
        } catch (e) {
            if (e?.name !== 'AbortError') setMsg('读取答案失败。' + e.message)
        } finally {
            previews.forEach((page) => URL.revokeObjectURL(page.src))
            setBusy(false)
            refreshMember()
        }
    }

    async function recognizeSelected(indices = aiIndices) {
        if (!indices.length) return
        if (!reader.id) {
            setMsg('请先连接云端 AI，或在高级设置中配置文字模型。')
            return
        }
        const confirmed = await confirmAI({
            title: 'AI 辅助识别',
            action: '确认识别',
            quantity: indices.length + ' 道题的文字',
            work: '按题目整理题干、选项、题型、答案与解析',
            scope: '仅发送所选题目已提取的原文及已匹配参考答案；不发送原始文件、原页图片、未选题目的记录。每批最多 10 题。',
            content: questionPreview(indices, list),
            model: reader.id,
            requests: Math.ceil(indices.length / 10),
            note: '已有答案只在结构异常或原文能证明时修正，AI 不会凭空补写答案；取消后仍可继续本地核对与导入。',
        })
        if (!confirmed) return
        const output = [...list]
        remember({ list, index: at ?? 0, filter })
        for (let i = 0; i < indices.length; i += 10) {
            const batch = indices.slice(i, i + 10)
            setMsg('AI 识别 ' + (i + 1) + ' 至 ' + (i + batch.length) + ' / ' + indices.length)
            const result = await recognizeBatch(
                reader.id,
                batch.map((n) => list[n]),
                false,
            )
            batch.forEach((n, j) => (output[n] = result[j]))
            setList([...output])
        }
        focus(indices[0])
        setMsg('AI 已整理 ' + indices.length + ' 题，请逐题核对。')
    }

    async function convertFormulas(indices = formulas) {
        if (!indices.length) return
        if (!vision.id) {
            setMsg('请先连接云端 AI，或在高级设置中配置题图/公式视觉模型。')
            return
        }
        const confirmed = await confirmAI({
            title: 'AI 题图转 LaTeX',
            action: '确认转换',
            quantity: indices.length + ' 道公式题（逐题请求）',
            work: '从所选题目的裁剪题图中识别公式、题干与选项，并转为可排版的 LaTeX',
            scope: '仅发送所选题目的单题裁剪图；不发送整份文档、答案或解析原文、未选题目与学习记录。',
            content: questionPreview(indices, list),
            model: vision.id,
            requests: indices.length,
            note: '已有答案和解析保留；识别失败或格式不符时原图、原文不会删除。可先保留题图，稍后重试。',
        })
        if (!confirmed) return
        const output = [...list]
        remember({ list, index: at ?? 0, filter })
        for (const [order, n] of indices.entries()) {
            setMsg('公式识图 ' + (order + 1) + ' / ' + indices.length)
            const q = list[n]
            const images = q.images?.length
                ? q.images
                : await Promise.all((q.source?.regions || []).map((part) => cropSource(part.page, part)))
            if (!images.length) throw Error('第 ' + (n + 1) + ' 题没有可发送的题图，已保留原文。')
            const result = await recognizeFormula(vision.id, images, q)
            output[n] = {
                ...q,
                ...result,
                images: [],
                paper: false,
                latex: true,
            }
            setList([...output])
        }
        focus(indices[0])
        setMsg('已把 ' + indices.length + ' 道公式题转成 LaTeX，请逐题核对。')
    }

    async function singleAI(raw) {
        if (!current || !reader.id) {
            setMsg('请先连接云端 AI，或在高级设置中配置文字模型。')
            return
        }
        const q = { ...current, source: { ...current.source, raw } }
        const confirmed = await confirmAI({
            title: 'AI 重识别',
            action: '确认识别',
            quantity: '1 道题的文字',
            work: '重新整理本题的题干、选项、题型、答案与解析',
            scope: '仅发送本题的原文和已匹配参考答案；不发送原页图片、原始文件或本机其他记录。',
            content: [q.text, ...q.opts].filter(Boolean).join(' '),
            model: reader.id,
            requests: 1,
            note: '答案只在结构异常或原文能证明时修正，不会把识别请求当作自动作答；取消后保留当前题目。',
        })
        if (!confirmed) return
        const result = await recognizeBatch(reader.id, [q], !q.paper && !q.images?.length)
        replace(1, result)
        setMsg('AI 识别完成，请核对答案。')
    }

    async function generateAI(material) {
        if (!writer.id) {
            setMsg('请先连接云端 AI，或在高级设置中配置出题与补全模型。')
            return
        }
        const pending = list.map((q, i) => ({ q, i })).filter(({ q }) => missingAnswer(q))
        if (material) {
            const confirmed = await confirmAI({
                title: 'AI 辅助出题',
                action: '确认生成',
                quantity: '根据粘贴资料生成 5 道模拟题（1 次请求）',
                work: '根据你主动提供的资料生成 5 道新题，并返回答案与解析',
                scope: '仅发送下方粘贴资料框内的文字；不发送原始导入文件、未粘贴的页面或学习记录。',
                content: material,
                model: writer.id,
                requests: 1,
                note: '新题仅追加到预览并标记为 AI 生成，不会覆盖已有题目；取消不会发送资料。',
            })
            if (!confirmed) return
            setMsg('正在生成…')
            const batch = await generate(writer.id, [], material)
            remember({ list, index: at ?? 0, filter })
            setList([...list, ...batch])
            focus(list.length)
            setMsg('已标记 AI 生成内容，请逐题核对。')
            return
        }
        if (!pending.length) {
            setMsg('当前没有缺少答案的题目。')
            return
        }
        const confirmed = await confirmAI({
            title: 'AI 补全答案与解析',
            action: '确认生成',
            quantity: pending.length + ' 道缺答案题目（每批最多 10 题，共 ' + Math.ceil(pending.length / 10) + ' 次请求）',
            work: '为所选的缺答案题目生成参考答案与解析',
            scope: '仅发送这些缺答案题目的题干、选项和已有内容；不发送原始文件、原页图片或无关记录。',
            content: pending.slice(0, 2).map(({ q, i }) => '第 ' + (i + 1) + ' 题：' + [q.text, ...q.opts].join(' ').slice(0, 72)).join('\n'),
            model: writer.id,
            requests: Math.ceil(pending.length / 10),
            note: '生成结果会标记为 AI 生成，与原文答案明确区分，并逐题核对后才可导入；取消后仍可继续本地导入。',
        })
        if (!confirmed) return
        const output = [...list]
        remember({ list, index: at ?? 0, filter })
        for (let i = 0; i < pending.length; i += 10) {
            const batch = pending.slice(i, i + 10)
            setMsg('正在生成 ' + (i + 1) + ' 至 ' + (i + batch.length) + ' / ' + pending.length)
            const result = await generate(
                writer.id,
                batch.map(({ q }) => q),
                '',
            )
            batch.forEach(({ i: index }, j) => {
                output[index] = result[j]
            })
            setList([...output])
        }
        focus(pending[0].i)
        setMsg('已标记 AI 生成内容，请逐题核对。')
    }

    function commit() {
        const invalid = levels.indexOf(2)
        if (invalid >= 0) {
            focus(invalid)
            setMsg('请先检查第 ' + (invalid + 1) + ' 题。' + review(list[invalid])[1])
            return
        }
        const known = db.subjects.find((s) => s.name === name.trim())
        const subject = known ? known.id : Date.now()
        if (!known) db.subjects.push({ name: name.trim(), id: subject, date: '' })
        const base = Date.now()
        const importedQuestions = list.map(({ source, ...q }, i) => ({
            ...q,
            id: base + i,
            subject,
            folder: path,
            imported: base,
        }))
        db.questions.push(...importedQuestions)
        save()
        setImported({ count: importedQuestions.length, questions: importedQuestions })
        setStage('done')
        setSheet(null)
    }

    async function merge() {
        if (!current || at <= 0) return
        const prev = list[at - 1]
        const solutionImage = await stackImages([prev.solutionImage, current.solutionImage].filter(Boolean))
        replace(
            2,
            [
                {
                    ...current,
                    text: prev.text + '\n' + current.text,
                    images: [...(prev.images || []), ...(current.images || [])],
                    answerImages: [...(prev.answerImages || []), ...(current.answerImages || [])],
                    solutionImage,
                    opts: [...prev.opts, ...current.opts],
                    answer: current.answer || prev.answer,
                    why: prev.why + current.why,
                    source: {
                        ...prev.source,
                        raw: [prev.source?.raw || prev.text, current.source?.raw || current.text].join('\n'),
                    },
                },
            ],
            at - 1,
        )
        setMsg('已合并到上一题，请核对题干、答案与题图。')
    }

    function split() {
        if (!current) return
        const [text, ...rest] = current.text.split('\n')
        replace(1, [
            { ...blank, chapter: current.chapter, text },
            { ...current, text: rest.join('\n') },
        ])
        setMsg('已从首个换行拆分，请核对两题内容。')
    }

    function batchType(type) {
        remember({ list, index: at ?? 0, filter })
        setList(
            list.map((q) => ({
                ...q,
                type,
                opts: type === 2 ? ['正确', '错误'] : type > 2 ? [] : q.opts,
            })),
        )
        setFilter('all')
        setSelected(0)
        setMsg('已批量设置为' + types[type] + '。')
        setSheet(null)
    }

    function dedupe() {
        const fingerprint = (q) => JSON.stringify([q.text.trim(), q.opts, q.images])
        const seen = new Set(db.questions.map(fingerprint))
        const next = list.filter((q) => {
            const id = fingerprint(q)
            if (seen.has(id)) return false
            seen.add(id)
            return true
        })
        if (next.length === list.length) {
            setMsg('没有发现重复题目。')
            setSheet(null)
            return
        }
        remember({ list, index: at ?? 0, filter })
        setList(next)
        setFilter('all')
        setSelected(0)
        setMsg('已按题干去重，移除 ' + (list.length - next.length) + ' 题。')
        setSheet(null)
    }

    function batchAI() {
        setSheet(null)
        task(() => recognizeSelected())
    }

    function batchMatch() {
        setSheet(null)
        matchKey()
    }

    function batchGenerate() {
        setSheet(null)
        task(() => generateAI(''))
    }

    function batchFormula() {
        setSheet(null)
        task(() => convertFormulas())
    }

    function choosePaste() {
        const bank = parseQuestions(pasted, answerKey)
        if (!bank.length) {
            setMsg('未从粘贴内容中拆出题目，请检查题号和选项格式。')
            return
        }
        append(
            bank,
            bank.some(formulaOnly)
                ? '已生成本机预览。公式题可用「本题转 LaTeX」或批量转换。'
                : '已根据粘贴文本生成预览，请核对。',
        )
    }

    function addManual() {
        append([{ ...blank, type: 0 }], '已添加一道手动录入题，请展开编辑填写题干与选项。')
    }

    function appendAI(bank) {
        append(bank, bank.some(formulaOnly) ? '已生成本机预览。公式题可用「本题转 LaTeX」或批量转换。' : '')
    }

    function openFormat(kind) {
        if (busy || controller.current) return
        formatInputs.current[kind]?.click()
    }

    const summary = strategies[strategy] + ' · ' + (name.trim() || '未选择科目')
    const title =
        stage === 'home'
            ? '导入题库'
            : stage === 'processing'
              ? '智能识别'
              : stage === 'preview'
                ? '导入核对'
                : '导入完成'
    const backLabel =
        stage === 'home'
            ? '返回题库'
            : stage === 'processing'
              ? '取消导入'
              : stage === 'preview'
                ? '返回导入首页'
                : '关闭导入'

    function back() {
        if (stage === 'processing') {
            cancelProcessing()
            return
        }
        if (stage === 'preview') {
            setStage('home')
            return
        }
        open('')
    }

    function viewLibrary() {
        open('')
        go(1)
    }

    function startPractice() {
        const questions = imported.questions
        open('')
        start(questions, 0, {})
    }

    return (
        <div className={`intake stage-${stage}`}>
            <header className="importBar">
                <button type="button" className="iconButton" aria-label={backLabel} title={backLabel} onClick={back}>
                    <ChevronLeft />
                </button>
                <div className="barTitle">
                    <h2>{title}</h2>
                    {(stage === 'preview' || stage === 'done') && (
                        <small>{stage === 'preview' ? '共 ' + list.length + ' 题' : '已导入 ' + imported.count + ' 题'}</small>
                    )}
                </div>
                <div className="barActions">
                    {stage === 'home' && (
                        <>
                            <button
                                type="button"
                                className="barButton"
                                aria-label="帮助"
                                onClick={() => setSheet('help')}
                            >
                                <CircleHelp size={18} />
                                <span>帮助</span>
                            </button>
                            <button
                                type="button"
                                className="barButton"
                                aria-label="高级设置"
                                onClick={() => setSheet('settings')}
                            >
                                <Settings2 size={18} />
                                <span>高级设置</span>
                            </button>
                        </>
                    )}
                    {stage === 'preview' && (
                        <>
                            <button
                                type="button"
                                className="iconButton"
                                aria-label="高级设置"
                                title="高级设置"
                                onClick={() => setSheet('settings')}
                            >
                                <Settings2 />
                            </button>
                            <button
                                type="button"
                                className="barButton batchTop"
                                aria-label="批量操作"
                                disabled={!list.length || busy}
                                onClick={() => setSheet('batch')}
                            >
                                <SlidersHorizontal size={17} />
                                <span>批量操作</span>
                            </button>
                        </>
                    )}
                </div>
            </header>

            {stage === 'home' && (
                <main className="importHome">
                    <section className="importHero">
                        <div className="heroInner">
                            <div className="heroTop">
                                <AIStatus
                                    onClick={() => setSheet('settings')}
                                    online={online}
                                    session={session}
                                    member={member}
                                    loading={memberLoading}
                                    error={memberError}
                                    custom={custom}
                                />
                            </div>
                            <div className="formatRow" aria-label="支持的导入格式">
                                {formats.map((item) => (
                                    <button
                                        type="button"
                                        key={item.key}
                                        className="formatButton"
                                        aria-label={'选择 ' + item.label + ' 文件'}
                                        onClick={() => openFormat(item.key)}
                                        disabled={busy}
                                    >
                                        <FormatIcon kind={item.key} />
                                        <span>{item.label}</span>
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                className="smartImport"
                                aria-label="智能导入"
                                disabled={busy}
                                onClick={() => mainInput.current?.click()}
                            >
                                <CloudUpload size={23} />
                                <span>智能导入</span>
                                <b aria-hidden="true">
                                    <Sparkles size={12} />
                                    AI
                                </b>
                            </button>
                            <p className="heroHint">自动识别题型、答案、解析与公式</p>
                        </div>
                    </section>

                    {msg && (
                        <p className="importNotice" role="status">
                            {msg}
                        </p>
                    )}
                    {!!list.length && (
                        <button
                            type="button"
                            className="resumeCard"
                            onClick={() => {
                                setStage('preview')
                                setMsg('')
                            }}
                        >
                            <span className="resumeIcon">
                                <FileUp size={19} />
                            </span>
                            <span className="grow">
                                <strong>继续核对上次识别结果</strong>
                                <small>{list.length} 道题 · 尚未导入题库</small>
                            </span>
                            <ChevronRight size={19} />
                        </button>
                    )}

                    <div className="quickRow">
                        <button type="button" className="quickCard" onClick={() => setSheet('paste')}>
                            <span className="quickIcon">
                                <ClipboardPaste size={20} />
                            </span>
                            <span>粘贴文本</span>
                        </button>
                        <button type="button" className="quickCard" onClick={addManual}>
                            <span className="quickIcon">
                                <PencilLine size={20} />
                            </span>
                            <span>手动录入</span>
                        </button>
                        <button type="button" className="quickCard" onClick={() => setSheet('ai')}>
                            <span className="quickIcon">
                                <WandSparkles size={20} />
                            </span>
                            <span>AI 出题</span>
                        </button>
                    </div>

                    <button type="button" className="advancedLink" onClick={() => setSheet('settings')}>
                        <SlidersHorizontal size={17} />
                        <span className="grow">
                            <strong>高级设置</strong>
                            <small>{summary}</small>
                        </span>
                        <ChevronRight size={18} />
                    </button>

                    <input
                        ref={mainInput}
                        type="file"
                        hidden
                        multiple
                        accept=".pdf,.doc,.docx,.txt,.json,image/*"
                        onChange={chooseFiles}
                    />
                    {formats.map((item) => (
                        <input
                            key={item.key}
                            ref={(el) => {
                                formatInputs.current[item.key] = el
                            }}
                            type="file"
                            hidden
                            accept={item.accept}
                            onChange={chooseFiles}
                        />
                    ))}
                </main>
            )}

            {stage === 'processing' && (
                <main className="processPage">
                    <div className="processHead">
                        <div>
                            <h3>{busy ? '正在分析文档' : '未能识别文件'}</h3>
                            <p>共 {files.length} 个文件 · 已识别 {found} 题</p>
                        </div>
                        {busy && (
                            <span className="processPulse" aria-hidden="true">
                                <LoaderCircle size={20} />
                            </span>
                        )}
                    </div>
                    {busy && (
                        <Skeleton
                            label={
                                files.find((file) => file.status === 'working')?.message ||
                                (cancelling ? '正在取消，请稍候…' : '正在准备本地解析…')
                            }
                        />
                    )}
                    <div className="fileList">
                        {files.map((file) => (
                            <div key={file.id} className={'fileItem status-' + file.status}>
                                <span className="fileMark">
                                    {file.status === 'done' ? (
                                        <Check size={17} />
                                    ) : file.status === 'failed' ? (
                                        <CircleAlert size={17} />
                                    ) : file.status === 'working' ? (
                                        <LoaderCircle size={17} />
                                    ) : (
                                        <FileUp size={17} />
                                    )}
                                </span>
                                <div className="grow">
                                    <strong>{file.name}</strong>
                                    <small>
                                        {file.kind} · {sizeOf(file.size)}
                                        {file.count > 0 ? ' · ' + file.count + ' 题' : ''}
                                    </small>
                                    <p>{file.message}</p>
                                </div>
                                {file.status === 'done' && <span className="fileState">已完成</span>}
                                {file.status === 'failed' && <span className="fileState">失败</span>}
                                {file.status === 'cancelled' && <span className="fileState">已取消</span>}
                            </div>
                        ))}
                    </div>
                    {!busy && msg && (
                        <p className="importNotice" role="status">
                            {msg}
                        </p>
                    )}
                    <div className="processActions">
                        {busy ? (
                            <button type="button" className="soft" onClick={cancelProcessing} disabled={cancelling}>
                                {cancelling ? '正在取消…' : '取消导入'}
                            </button>
                        ) : (
                            <button type="button" className="soft" onClick={() => setStage('home')}>
                                返回重试
                            </button>
                        )}
                    </div>
                </main>
            )}

            {stage === 'preview' && (
                <main className="previewPage">
                    <div ref={previewTop} className="previewTop">
                        <section className="summaryCard">
                            <div className="summaryMain">
                                <strong>共识别 {list.length} 题</strong>
                                <span>
                                    正常 {normalCount} 题 · 待核对 {reviewCount} 题 · 缺答案 {missingCount} 题
                                </span>
                                {previous && (
                                    <button type="button" className="soft undoInline" onClick={undo}>
                                        撤销上次批改
                                    </button>
                                )}
                            </div>
                            <small>
                                口径：正常为结构完整；待核对为其余题目（含异常 {errorCount} 题）；缺答案、公式题分别统计，可与待核对重叠。
                            </small>
                        </section>

                        {!!aiIndices.length && (strategy === 0 || strategy === 2 || strategy === 3) && (
                            <section className="suggestion">
                                <span className="suggestionIcon">
                                    <Sparkles size={18} />
                                </span>
                                <div className="grow">
                                    <strong>发现 {aiIndices.length} 道题目建议进一步核对</strong>
                                    <small>
                                        {reader.id
                                            ? '只发送所选题目文字；AI 调用前会先列出内容、模型与额度。'
                                            : '当前未配置文字模型或云端会员；可继续本地核对，不影响导入。'}
                                    </small>
                                </div>
                                <button type="button" className="soft" onClick={() => jump('review')}>
                                    查看题目
                                </button>
                                <button
                                    type="button"
                                    className="primary"
                                    disabled={!reader.id || busy}
                                    onClick={() => task(() => recognizeSelected())}
                                >
                                    AI 识别 {aiIndices.length} 题
                                </button>
                            </section>
                        )}

                        {!!formulaCount && (
                            <section className="suggestion formulaSuggestion">
                                <span className="suggestionIcon">
                                    <WandSparkles size={18} />
                                </span>
                                <div className="grow">
                                    <strong>检测到 {formulaCount} 道公式题</strong>
                                    <small>
                                        {vision.id
                                            ? '公式题可保留原图并逐题转换成 LaTeX；不会重复处理已完成 LaTeX 的题目。'
                                            : '当前未配置视觉模型或云端会员；可先保留题图继续核对。'}
                                    </small>
                                </div>
                                <button type="button" className="soft" onClick={() => jump('formula')}>
                                    查看题目
                                </button>
                                <button
                                    type="button"
                                    className="soft"
                                    disabled={!vision.id || busy}
                                    onClick={() => task(() => convertFormulas())}
                                >
                                    公式转 LaTeX {formulaCount} 题
                                </button>
                            </section>
                        )}

                        <div className="filterRow" role="group" aria-label="筛选题目">
                            {filterItems.map((item) => {
                                const count =
                                    item.key === 'all'
                                        ? list.length
                                        : item.key === 'review'
                                          ? reviewCount
                                          : item.key === 'missing'
                                            ? missingCount
                                            : formulaFilterCount
                                return (
                                    <button
                                        type="button"
                                        key={item.key}
                                        className={'filterChip ' + (filter === item.key ? 'active' : '')}
                                        aria-pressed={filter === item.key}
                                        onClick={() => setFilter(item.key)}
                                    >
                                        {item.label} {count}
                                    </button>
                                )
                            })}
                            <select
                                className="moreFilter"
                                aria-label="更多筛选"
                                value={filter === 'normal' || filter === 'error' ? filter : ''}
                                onChange={(e) => setFilter(e.target.value || 'all')}
                            >
                                <option value="">更多筛选</option>
                                <option value="normal">结构完整 {normalCount}</option>
                                <option value="error">异常 {errorCount}</option>
                            </select>
                        </div>

                        {files.length > 0 && (
                            <details className="fileLog">
                                <summary>文件处理记录 · {files.length} 个文件</summary>
                                <div className="fileLogRows">
                                    {files.map((file) => (
                                        <div key={file.id} className={'fileLogRow status-' + file.status}>
                                            <span>{file.name}</span>
                                            <small>{file.message}</small>
                                        </div>
                                    ))}
                                </div>
                            </details>
                        )}
                    </div>

                    {msg && (
                        <p className="importNotice" role="status">
                            {msg}
                        </p>
                    )}

                    <div className="questionNav">
                        <button
                            type="button"
                            className="soft"
                            disabled={pos <= 0}
                            onClick={() => setSelected(visible[pos - 1])}
                        >
                            上一题
                        </button>
                        <select
                            className="grow"
                            aria-label="定位题目"
                            value={at ?? ''}
                            onChange={(e) => setSelected(+e.target.value)}
                        >
                            {visible.map((i) => (
                                <option key={i} value={i}>
                                    第 {i + 1} 题 · {types[list[i].type]} ·{' '}
                                    {list[i].text.replace(/\$[^$\n]+\$/g, '〔公式〕').slice(0, 28) || '（无题干）'}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            className="soft"
                            disabled={pos < 0 || pos >= visible.length - 1}
                            onClick={() => setSelected(visible[pos + 1])}
                        >
                            下一题
                        </button>
                    </div>

                    {current ? (
                        <Compare
                            check={checksByRow[at]}
                            key={at + '-' + (current.source?.raw || '')}
                            q={current}
                            pages={pages}
                            patch={patch}
                            remove={() => replace(1, [])}
                            merge={at ? () => task(merge) : null}
                            split={split}
                            rerun={reparse}
                            ai={(raw) => task(() => singleAI(raw))}
                            busy={busy}
                            undo={undo}
                            canUndo={!!previous}
                            pane={pane}
                            setPane={setPane}
                            canFormula={canFormula}
                            convertFormula={() => task(() => convertFormulas([at]))}
                            visionReady={!!vision.id}
                        />
                    ) : (
                        <div className="emptyPreview">
                            <p>{filter === 'all' ? '当前没有题目。' : '此分类暂无题目。'}</p>
                            {previous && (
                                <button type="button" className="soft" onClick={undo}>
                                    撤销删除
                                </button>
                            )}
                        </div>
                    )}

                    {!!list.length && (
                        <div className="previewDock">
                            <button
                                type="button"
                                className="soft"
                                disabled={busy || !list.length}
                                onClick={() => setSheet('batch')}
                            >
                                <SlidersHorizontal size={17} />
                                批量操作
                            </button>
                            <button
                                type="button"
                                className="primary"
                                disabled={!name.trim() || busy || !list.length}
                                onClick={commit}
                            >
                                确认导入 {list.length} 题
                            </button>
                        </div>
                    )}
                </main>
            )}

            {stage === 'done' && (
                <main className="donePage">
                    <div className="doneMark">
                        <Check size={34} />
                    </div>
                    <h2>导入成功</h2>
                    <p className="doneCount">
                        已导入 <strong>{imported.count}</strong> 道题目
                    </p>
                    <p className="doneMeta">
                        {name.trim()}
                        {path ? ' · ' + path : ' · 题库根目录'}
                    </p>
                    <div className="doneActions">
                        <button type="button" className="soft" onClick={viewLibrary}>
                            查看题库
                        </button>
                        <button type="button" className="primary" disabled={!imported.count} onClick={startPractice}>
                            立即刷题
                        </button>
                    </div>
                </main>
            )}

            {sheet === 'settings' && (
                <AdvancedSheet
                    db={db}
                    identity={identity}
                    space={space}
                    path={path}
                    name={name}
                    setName={setName}
                    strategy={strategy}
                    setStrategy={setStrategy}
                    layout={layout}
                    setLayout={setLayout}
                    scan={scan}
                    setScan={setScan}
                    keepImage={keepImage}
                    setKeepImage={setKeepImage}
                    answerKey={answerKey}
                    setAnswerKey={setAnswerKey}
                    loadAnswerFile={loadAnswerFile}
                    matchKey={matchKey}
                    listReady={!!list.length}
                    reader={reader}
                    vision={vision}
                    writer={writer}
                    formulas={formulas}
                    convertFormulas={() => task(() => convertFormulas())}
                    onClose={() => setSheet(null)}
                    busy={busy}
                    msg={msg}
                />
            )}
            {sheet === 'batch' && (
                <BatchSheet
                    onClose={() => setSheet(null)}
                    list={list}
                    previous={previous}
                    missing={missing}
                    aiCount={aiIndices.length}
                    formulas={formulas}
                    hasReader={!!reader.id}
                    hasVision={!!vision.id}
                    hasWriter={!!writer.id}
                    hasKey={!!answerKey.trim()}
                    onType={batchType}
                    onDedupe={dedupe}
                    onAI={batchAI}
                    onMatch={batchMatch}
                    onGenerate={batchGenerate}
                    onFormula={batchFormula}
                    onUndo={() => {
                        setSheet(null)
                        undo()
                    }}
                />
            )}
            {sheet === 'paste' && (
                <Sheet title="粘贴文本" subtitle="只在生成预览后才拆分题目" onClose={() => setSheet(null)}>
                    <textarea
                        className="pasteInput"
                        aria-label="粘贴题目文本"
                        value={pasted}
                        placeholder="粘贴题目文本，例如：1. 题干… A. 选项… 答案：A"
                        onChange={(e) => setPasted(e.target.value)}
                    />
                    <button type="button" className="primary" disabled={!pasted.trim()} onClick={choosePaste}>
                        生成预览
                    </button>
                </Sheet>
            )}
            {sheet === 'ai' && (
                <Sheet
                    title="AI 出题"
                    subtitle="根据你核对后的资料生成新题，源文件留在设备"
                    onClose={() => setSheet(null)}
                >
                    <BankBuilder
                        inline
                        task={task}
                        append={appendAI}
                        report={setMsg}
                        chapter={name}
                        scan={scan}
                        layout={layout}
                    />
                    {!busy && msg && (
                        <p className="settingMessage" role="status">
                            {msg}
                        </p>
                    )}
                </Sheet>
            )}
            {sheet === 'help' && (
                <Sheet title="导入帮助" subtitle="上传、自动识别、核对、确认导入" onClose={() => setSheet(null)}>
                    <div className="helpBody">
                        <h3>从这里开始</h3>
                        <p>
                            选好科目后点击「智能导入」，或直接点 Word、PDF、TXT、图片、JSON
                            图标选择对应格式。支持一次选择多个文件。
                        </p>
                        <ol>
                            <li>软件自动判断文件类型、文字层、扫描页和分栏。</li>
                            <li>在本机提取文字、OCR、拆分题目，并生成可核对的预览。</li>
                            <li>异常或公式题会得到针对性的建议；AI 只在你确认后发送所需的最小内容。</li>
                            <li>核对题目后点击「确认导入」，再选择查看题库或立即刷题。</li>
                        </ol>
                        <h3>本地优先与 AI</h3>
                        <p>
                            普通文字题、扫描页、TXT 和已结构化的 JSON 都在本机处理。AI
                            需要你点击按钮并在弹窗中确认；没有网络、没有会员或没有配置模型时，仍然可以本地导入和手动核对。
                        </p>
                        <h3>支持与限制</h3>
                        <p>
                            支持 .doc、.docx、PDF、TXT、图片和 StudyFlow 导出的 JSON
                            题库。当前不支持 Excel 表格直接导入，也不保证恢复扫描件的全部公式、旧版 Word
                            的嵌入对象或图片选项；这类内容会保留原页供核对，复杂公式可用题图转 LaTeX
                            逐题处理，无法可靠转文字的原卷可使用「原卷刷题」。
                        </p>
                    </div>
                </Sheet>
            )}
        </div>
    )
}
