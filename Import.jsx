import { toast } from './feedback.js'
import { Skeleton } from './Feedback.jsx'
import { BankBuilder } from './Tutor'
import { valid } from './store'
import { generate } from './Services'
import { useModel } from './Models'
import { useMemo, useState, useRef, useEffect, useLayoutEffect } from 'react'
import { MathText, Pictures, Crop, hasMath, Solution } from './Documents'
import { hasFormat } from './format'
import { types } from './model'
import { FileUp, Plus, Trash2 } from 'lucide-react'
import { Glass } from './Glass'
import { extract, prepare } from './extract'
import { parseQuestions, inspectImport, review, matchAnswers } from './question-parser'
import { recognizeBatch } from './recognition'
import { recognizeFormula } from './formula'
import { formulaOnly } from './math-detect'
import { cropSource } from './layout'
import './intake.css'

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
                <textarea aria-label="参考解答" value={q.answer} onChange={e => edit({ answer: e.target.value })} />
            ) : <input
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
            />}
            {hasFormat(q.answer) && (
                <div>
                    <MathText text={q.answer} />
                </div>
            )}
            {(q.solutionImage || !!q.answerImages?.length) && (
                <>
                    <Solution q={q} preview />
                    {!!q.answerImages?.length && <button onClick={() => edit({ answerImages: [] })}>移除答案图</button>}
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

const blank = { type: 4, opts: [], text: '', answer: '', why: '', chapter: '手动录入' }
const filters = ['全部', '结构完整', '待核对', '异常']
const modes = ['离线识别', '混合识别', 'AI 识别', '原卷刷题']

function Compare({ check, q, pages, patch, remove, split, merge, rerun, ai, busy }) {
    const [raw, write] = useState(q.source?.raw || '')
    const [part, pick] = useState(0)
    const regions = q.source?.regions || []
    const [level, reason] = check
    const sourcePages = regions.length ? regions.map((r) => r.page) : q.source ? [] : pages
    const showSource = q.paper && (!!q.solutionImage || [q.text, ...q.opts].some(hasMath))
    const rawInput = <textarea aria-label="原题文字" value={raw} onChange={(e) => write(e.target.value)} />
    return (
        <div className="compare">
            <div className="original">
                <div className="line wrap">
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
                            {!formulaOnly(q) && !q.latex && <button className="soft" disabled={busy || !raw.trim()} onClick={() => ai(raw)}>
                                AI 重识别
                            </button>}
                        </div>
                        <small>{formulaOnly(q) || q.latex ? '使用「本题转 LaTeX」识别题图，保留原答案和解析。' : 'AI 重识别会将本题文字和参考答案发送至你配置的接口。'}</small>
                    </>
                )}
                {q.paper && <p>确认题图不含答案。展开原页，拖动手写笔重新框选，可替换当前题图。</p>}
            </div>
            <div className="stack">
                <div className="line wrap">
                    <h3 className="grow">识别结果</h3>
                    <span className={'checkLabel level' + level}>{reason}</span>
                </div>
                <Editor q={q} edit={patch} remove={remove} showSource={showSource} />
                <div className="line wrap">
                    <button disabled={!merge} onClick={merge}>
                        合并到上题
                    </button>
                    <button disabled={!q.text.includes('\n')} onClick={split}>
                        从首个换行拆分
                    </button>
                    {q.images?.length > 0 && (
                        <label className="line">
                            <input
                                type="checkbox"
                                checked={!!q.paper}
                                onChange={(e) => patch({ paper: e.target.checked })}
                            />
                            用题图作答
                        </label>
                    )}
                </div>
            </div>
        </div>
    )
}

export function Importer({ db, save, open, path }) {
    const reader = useModel('recognize')
    const vision = useModel('formula', reader.id)
    const writer = useModel('generate')
    const [name, setName] = useState(db.subjects[0]?.name || '')
    const [text, setText] = useState('')
    const [key, setKey] = useState('')
    const [list, setList] = useState([])
    const [msg, setMsg] = useState('')
    const [busy, setBusy] = useState(false)
    const [mode, chooseMode] = useState(0)
    const [scan, setScan] = useState(false)
    const [keepImage, setKeepImage] = useState(true)
    const [layout, setLayout] = useState(0)
    const [pages, setPages] = useState([])
    const [filter, filterBy] = useState(0)
    const [selected, select] = useState(0)
    const [previous, remember] = useState(null)
    const resources = useRef([])
    useEffect(() => () => resources.current.forEach((p) => URL.revokeObjectURL(p.src)), [])
    const checks = useRef()
    const wasEmpty = useRef(true)
    useLayoutEffect(() => {
        if (list.length && wasEmpty.current) checks.current.scrollIntoView({ block: 'start' })
        wasEmpty.current = !list.length
    }, [list.length])
    const checksByRow = useMemo(() => inspectImport(list), [list])
    const levels = checksByRow.map(([level]) => level + 1)
    const issue = levels.includes(3) ? levels.indexOf(3) : levels.indexOf(2)
    const visible = list.map((_, i) => i).filter((i) => !filter || levels[i] === filter)
    const at = visible.includes(selected) ? selected : visible[0]
    const current = list[at]
    const pos = visible.indexOf(at)
    function focus(index) {
        filterBy(0)
        select(Math.max(0, index))
    }
    function patch(changes) {
        remember(null)
        setList(list.map((q, i) => (i === at ? { ...q, ...changes } : q)))
        if (filter) focus(at)
    }
    function replace(count, items, start = at) {
        remember({ list, index: start })
        setList([...list.slice(0, start), ...items, ...list.slice(start + count)])
        focus(Math.min(start, list.length - count + items.length - 1))
    }
    function undo() {
        setList(previous.list)
        focus(previous.index)
        remember(null)
    }
    async function task(action) {
        setBusy(true)
        setMsg('')
        try {
            await action()
        } catch (e) {
            setMsg('处理失败。' + e.message)
        } finally {
            setBusy(false)
        }
    }
    function append(bank) {
        if (!bank.length) {
            setMsg('未识别出题目，请检查原文或选择 OCR。')
            return
        }
        setList([...list, ...bank])
        remember(null)
        focus(list.length)
        setMsg(bank.some(formulaOnly)
            ? '已生成本机预览。公式题可用「本题转 LaTeX」或批量转换，文字识别会跳过这些题。'
            : mode === 1 || mode === 2 ? '已生成本机预览。核对发送范围后，点击下方 AI 识别。' : '')
    }
    async function read(files, isKey) {
        const bank = []
        const all = []
        for (const file of files) {
            if (/\.json$/i.test(file.name)) {
                const { bank: copy } = JSON.parse(await file.text())
                if (!valid(copy)) throw Error('请选择导出的题库文件。')
                bank.push(...copy.questions)
                setName(copy.subjects[0].name)
                continue
            }
            const images = [],
                previews = []
            let rows
            try {
                rows = await extract(file, images, previews, scan, layout, setMsg)
            } finally {
                resources.current.push(...previews)
            }
            if (isKey) {
                setKey(rows.map((r) => r.text).join('\n'))
                setMsg('答案已读取，可匹配当前预览或继续导入。')
                return
            }
            const chapter = file.name.replace(/\.\w+$/, '')
            if (mode === 3 && !previews.length)
                throw Error('原卷模式支持 PDF 或图片，Word 可另存为 PDF 后导入。')
            if (!rows.length && !previews.length) throw Error('未读到文字，请检查文件内容。')
            const questions = await prepare(
                rows,
                files.length > 1 ? '' : key,
                chapter,
                images,
                previews,
                mode === 3,
                keepImage,
            )
            bank.push(...questions)
            all.push(...previews)
        }
        if (files.length > 1 && key.trim()) {
            const answers = matchAnswers(
                bank.filter((q) => q.source),
                key,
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
        setPages([...pages, ...all])
        append(bank)
    }
    function reparse(value) {
        const prefix = current.source.hint != null ? types[current.source.hint] + '\n' : ''
        const result = parseQuestions(prefix + value, key, current.chapter)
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
    }
    function matchKey() {
        const applicable = list.filter((q) => q.source)
        const updated = matchAnswers(applicable, key)
        let count = 0
        remember({ list, index: at || 0 })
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
    async function recognizeSelected() {
        const indices = textIndices
        const output = [...list]
        for (let i = 0; i < indices.length; i += 10) {
            const batch = indices.slice(i, i + 10)
            setMsg('AI 识别 ' + (i + 1) + ' 至 ' + (i + batch.length) + ' / ' + indices.length)
            const result = await recognizeBatch(
                reader.id,
                batch.map((n) => list[n]),
                false,
            )
            batch.forEach((n, j) => (output[n] = result[j]))
        }
        remember({ list, index: at })
        setList(output)
        if (indices.length) focus(indices[0])
        setMsg('AI 已整理 ' + indices.length + ' 题，请与左侧原文逐题核对。')
    }
    async function convertFormulas(indices) {
        const output = [...list]
        for (const [order, n] of indices.entries()) {
            setMsg('公式识图 ' + (order + 1) + ' / ' + indices.length)
            const q = list[n]
            const images = q.images?.length
                ? q.images
                : await Promise.all((q.source?.regions || []).map((part) => cropSource(part.page, part)))
            const result = await recognizeFormula(vision.id, images, q)
            output[n] = {
                ...q,
                ...result,
                images: [],
                paper: false,
                latex: true,
            }
            // 每题成功后更新，后续题目遇到限流时可继续处理剩下的题。
            if (!order) remember({ list, index: at })
            setList([...output])
        }
        if (indices.length) focus(indices[0])
        setMsg('已把 ' + indices.length + ' 道公式题转成 LaTeX，请逐题核对。')
    }
    async function singleAI(raw) {
        const q = { ...current, source: { ...current.source, raw } }
        const result = await recognizeBatch(reader.id, [q], !q.paper && !q.images?.length)
        replace(1, result)
        setMsg('AI 识别完成，请核对答案。')
    }
    async function generateAI(material) {
        const pending = list.filter(missingAnswer)
        setMsg('正在生成…')
        const batch = []
        if (material) batch.push(...(await generate(writer.id, [], material)))
        else
            for (let i = 0; i < pending.length; i += 10) {
                batch.push(...(await generate(writer.id, pending.slice(i, i + 10), '')))
            }
        remember({ list, index: at || 0 })
        setList(material ? [...list, ...batch] : list.map((q) => (missingAnswer(q) ? batch.shift() : q)))
        focus(material ? list.length : 0)
        setMsg('已标记 AI 生成内容，请逐题核对。')
    }
    function commit() {
        const invalid = levels.indexOf(3)
        if (invalid >= 0) {
            focus(invalid)
            setMsg('请先检查第 ' + (invalid + 1) + ' 题。' + review(list[invalid])[1])
            return
        }
        const known = db.subjects.find((s) => s.name === name.trim())
        const subject = known ? known.id : Date.now()
        if (!known) db.subjects.push({ name: name.trim(), id: subject, date: '' })
        const base = Date.now()
        // 原始文件、临时页链接与编辑记录只留在预览，避免进入同步文件。
        db.questions.push(
            ...list.map(({ source, ...q }, i) => ({
                ...q,
                id: base + i,
                subject,
                folder: path,
                imported: base,
            })),
        )
        save()
        open('')
        toast('已导入 ' + list.length + ' 道题', 'success')
    }

    async function merge() {
        const prev = list[at - 1]
        const solutionImage = await stackImages(
            [prev.solutionImage, current.solutionImage].filter(Boolean),
        )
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
    }
    function split() {
        const [text, ...rest] = current.text.split('\n')
        replace(1, [
            { ...blank, chapter: current.chapter, text },
            { ...current, text: rest.join('\n') },
        ])
    }
    function chooseFiles(e, isKey) {
        const files = Array.from(e.target.files)
        e.target.value = ''
        if (files.length) task(() => read(files, isKey))
    }
    const textIndices = visible.filter((i) => list[i].source?.raw && !formulaOnly(list[i]) && !list[i].latex && (mode === 2 || levels[i] !== 1))
    const aiCount = textIndices.length
    const formulas = visible.filter((i) => formulaOnly(list[i]))
    const formulaCount = formulas.length
    return (
        <div className="intake">
            <fieldset disabled={busy}>
                <Glass label="识别模式" items={modes} index={mode} onPick={chooseMode} />
                <p>
                    {
                        [
                            'PDF、Word、TXT、题库 JSON 或图片。扫描页将自动使用离线 OCR。',
                            '先在本机拆题，再选用 AI 整理待核对和异常题目。',
                            '先预览原文，再将筛选出的试题文字交给你配置的 AI 接口。',
                            '从 PDF 或图片按题号截取原卷。请检查裁剪边界、选项与答案，必要时重新框选。',
                        ][mode]
                    }
                </p>
                <div className="line wrap">
                    <input
                        className="grow"
                        list="subjects"
                        value={name}
                        placeholder="选择或输入科目"
                        onChange={(e) => setName(e.target.value)}
                    />
                    <datalist id="subjects">
                        {db.subjects.map((s) => (
                            <option key={s.id}>{s.name}</option>
                        ))}
                    </datalist>
                    <label className="file soft">
                        <FileUp />
                        选择文件
                        <input
                            hidden
                            type="file"
                            accept=".pdf,.doc,.docx,.txt,.json,image/*"
                            multiple
                            onChange={(e) => chooseFiles(e, false)}
                        />
                    </label>
                    <button onClick={() => append([{ ...blank, type: 0 }])}>
                        <Plus />
                        手动录入
                    </button>
                </div>
                <div className="line wrap">
                    <select aria-label="页面分栏" value={layout} onChange={(e) => setLayout(+e.target.value)}>
                        <option value="0">自动分栏</option>
                        <option value="1">单栏</option>
                        <option value="2">双栏 · 先左后右</option>
                    </select>
                    <label className="line">
                        <input type="checkbox" checked={scan} onChange={() => setScan(!scan)} />对 PDF
                        每一页使用 OCR
                    </label>
                    <label className="line">
                        <input
                            type="checkbox"
                            checked={keepImage}
                            onChange={() => setKeepImage(!keepImage)}
                        />
                        公式/带图题保留原页
                    </label>
                </div>
                <BankBuilder
                    task={task}
                    append={append}
                    report={setMsg}
                    chapter={name}
                    scan={scan}
                    layout={layout}
                />
                <details>
                    <summary>独立答案与题号匹配</summary>
                    <input
                        type="file"
                        accept=".doc,.docx,.txt,.pdf,image/*"
                        onChange={(e) => chooseFiles(e, true)}
                    />
                    <textarea
                        value={key}
                        placeholder="1. A  2. BC"
                        onChange={(e) => setKey(e.target.value)}
                    />
                    <button className="soft" disabled={!key.trim() || !list.length} onClick={matchKey}>
                        匹配当前缺答题
                    </button>
                </details>
                <details>
                    <summary>粘贴题目文本</summary>
                    <textarea value={text} onChange={(e) => setText(e.target.value)} />
                    <button
                        className="soft"
                        disabled={!text.trim()}
                        onClick={() => append(parseQuestions(text, key))}
                    >
                        生成预览
                    </button>
                </details>
                <details>
                    <summary>AI 辅助出题与补全</summary>
                    {writer.picker}
                    <p>
                        使用「设置 → AI
                        讲解」中你配置的接口。仅在点击后发送资料或缺答案的题目文字，服务商可能收费。
                    </p>
                    <button disabled={!text.trim()} onClick={() => task(() => generateAI(text))}>
                        用粘贴资料生成模拟题
                    </button>
                    <button
                        disabled={!list.some(missingAnswer)}
                        onClick={() => task(() => generateAI(''))}
                    >
                        批量生成缺失答案和解析
                    </button>
                </details>
            </fieldset>
            {busy ? <Skeleton label={msg || '正在处理题库…'} /> : <p className="no" role="status">{msg}</p>}
            {!!list.length && (
                <fieldset disabled={busy}>
                    {reader.id && reader.picker}
                    {(formulaCount > 0 || current?.latex) && vision.id && vision.picker}
                    {issue >= 0 && <div className="line wrap importHint">
                        <strong>导入检查</strong>
                        <span className="grow">第 {issue+1} 题 · {checksByRow[issue][1]}</span>
                        <button className="soft" onClick={() => focus(issue)}>定位题目</button>
                    </div>}
                    <div className="line wrap checks" ref={checks}>
                        {filters.map((label, i) => (
                            <button
                                key={label}
                                aria-pressed={filter === i}
                                className={filter === i ? 'soft' : ''}
                                onClick={() => filterBy(i)}
                            >
                                {label} {i ? levels.filter((v) => v === i).length : list.length}
                            </button>
                        ))}
                        <div className="grow" />
                        <button className="primary" disabled={!name.trim()} onClick={commit}>
                            确认导入 {list.length} 题
                        </button>
                    </div>
                    <div className="line wrap">
                        <select
                            value=""
                            onChange={(e) => {
                                const type = +e.target.value
                                remember({ list, index: at || 0 })
                                setList(
                                    list.map((q) => ({
                                        ...q,
                                        type,
                                        opts: type === 2 ? ['正确', '错误'] : type > 2 ? [] : q.opts,
                                    })),
                                )
                                focus(0)
                            }}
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
                        <button
                            onClick={() => {
                                const fingerprint = (q) => JSON.stringify([q.text.trim(), q.opts, q.images])
                                const seen = new Set(db.questions.map(fingerprint))
                                remember({ list, index: at || 0 })
                                setList(
                                    list.filter((q) => {
                                        const id = fingerprint(q)
                                        if (seen.has(id)) return false
                                        seen.add(id)
                                        return true
                                    }),
                                )
                                focus(0)
                            }}
                        >
                            按题干去重
                        </button>
                        {previous && <button onClick={undo}>撤销上次批改</button>}
                        {(mode === 1 || mode === 2) && aiCount > 0 && (
                            <button
                                className="soft"
                                disabled={!aiCount}
                                onClick={() => task(recognizeSelected)}
                            >
                                AI 识别 {aiCount} 题
                            </button>
                        )}
                        {(formulas.includes(at) || (current?.latex && current.source?.regions?.length > 0)) && (
                            <button
                                className="soft"
                                disabled={!vision.id}
                                onClick={() => task(() => convertFormulas([at]))}
                            >
                                本题转 LaTeX
                            </button>
                        )}
                        {formulaCount > 0 && (
                            <button
                                className="soft"
                                disabled={busy || !vision.id}
                                onClick={() => task(() => convertFormulas(formulas))}
                            >
                                公式转 LaTeX {formulaCount} 题
                            </button>
                        )}
                    </div>
                    {(mode === 1 || mode === 2) && aiCount > 0 && (
                        <small>
                            点击后把上方数量的原题文字和已匹配答案发往所选模型，每批最多 10
                            题。识别不补写答案。
                        </small>
                    )}
                    {(formulaCount > 0 || current?.latex) && (
                        <small>
                            {vision.id ? "公式题单独处理。转 LaTeX" : "请先连接云端 AI 或在设置中添加视觉模型。转 LaTeX"}
                            会把题图逐题发给所选服务及其视觉模型，保留已有答案。使用云端时每题成功扣 1 次。
                        </small>
                    )}
                    {current ? (
                        <>
                            <div className="line wrap">
                                <button disabled={pos <= 0} onClick={() => select(visible[pos - 1])}>
                                    上一题
                                </button>
                                <select
                                    className="grow"
                                    aria-label="定位题目"
                                    value={at}
                                    onChange={(e) => select(+e.target.value)}
                                >
                                    {visible.map((i) => (
                                        <option key={i} value={i}>
                                            第 {i + 1} 题 · {types[list[i].type]} ·{' '}
                                            {list[i].text.replace(/\$[^$\n]+\$/g, '〔公式〕').slice(0, 24)}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    disabled={pos >= visible.length - 1}
                                    onClick={() => select(visible[pos + 1])}
                                >
                                    下一题
                                </button>
                            </div>
                            <Compare
                                check={checksByRow[at]}
                                key={at + '-' + current.source?.raw}
                                q={current}
                                pages={pages}
                                patch={patch}
                                remove={() => replace(1, [])}
                                merge={at ? merge : null}
                                split={split}
                                rerun={reparse}
                                ai={(raw) => task(() => singleAI(raw))}
                                busy={busy}
                            />
                        </>
                    ) : (
                        <p>此分类暂无题目。</p>
                    )}
                </fieldset>
            )}
            {!list.length && previous && <button onClick={undo}>撤销删除</button>}
        </div>
    )
}
