import { valid } from './store'
import { generate } from './Services'
import { useState, useRef, useEffect } from 'react'
import { strFromU8 } from 'fflate'
import { binaryWord, docx, recognize, MathText, Pictures, Crop } from './Documents'
import { getDocument } from 'pdfjs-dist/build/pdf.mjs'
import { WorkerMessageHandler } from 'pdfjs-dist/build/pdf.worker.mjs'
import { letters, types } from './model'
import { FileUp, Plus, Trash2 } from 'lucide-react'

// PDF.js 4.10 的内置 worker 接口见 build/pdf.mjs:12420。
// 通过内嵌 CMap 取代网络请求，接口格式见同一文件第 6032 行。
globalThis.pdfjsWorker = { WorkerMessageHandler }
class Maps {
    async fetch({ name }) {
        return { cMapData: Uint8Array.from(atob(CMAPS[name]), (c) => c.charCodeAt(0)), isCompressed: true }
    }
}
async function extract(file, images, pages, scan, report) {
    if (file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(file.name)) {
        const src = URL.createObjectURL(file)
        pages.push({ src, title: file.name })
        report('正在离线识别 ' + file.name)
        return await recognize(file)
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (/\.doc$/i.test(file.name)) {
        return binaryWord(bytes)
    }
    if (/\.docx$/i.test(file.name)) {
        return docx(bytes, images)
    }
    if (!/\.pdf$/i.test(file.name)) {
        return strFromU8(bytes)
    }
    const pdf = await getDocument({ data: bytes, CMapReaderFactory: Maps, isEvalSupported: false }).promise
    const lines = []
    for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n)
        const content = await page.getTextContent()
        const title = file.name + ' · 第 ' + n + ' 页'
        const ocr = scan || !content.items.some((i) => i.str.trim())
        report((ocr ? '正在离线识别 ' : '读取 ') + title + ' / ' + pdf.numPages)
        const canvas = document.createElement('canvas')
        const viewport = page.getViewport({ scale: 1600 / page.getViewport({ scale: 1 }).width })
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
        pages.push({ title, src: URL.createObjectURL(blob) })
        page.cleanup()
        if (ocr) {
            lines.push(await recognize(canvas), '\n')
            continue
        }
        let y
        for (const part of content.items) {
            const row = part.transform[5]
            if (y !== undefined && Math.abs(row - y) > 3) {
                lines.push('\n')
            }
            lines.push(part.str)
            y = row
        }
        lines.push('\n')
    }
    await pdf.destroy()
    return lines.join('')
}

// 解析题号与原始选项。尾部集中答案和单独答案文件均按题号匹配。
function parse(text, key, chapter) {
    const [body, tail = ''] = text.split(
        /(?:^|\n)\s*(?:参考答案|答案汇总|答案与解析|答案)\s*[:：]?\s*(?=\d+[.、)．])/,
    )
    const keys = new Map()
    const answers = (tail + '\n' + key).trim()
    const matches = [...answers.matchAll(/(?:^|\s)(\d+)[.、)．]\s*/g)]
    for (const [i, m] of matches.entries()) {
        const value = answers.slice(m.index + m[0].length, matches[i + 1]?.index).trim()
        keys.set(m[1], value)
    }
    const blocks = body.trim().split(/\n\s*(?=\d+[.、)．])/)
    const numbered = blocks.some((x) => /^\d+[.、)．]/.test(x))
    const out = []
    for (const b of blocks) {
        const num = b.match(/^(\d+)[.、)．]\s*/)
        if (numbered && !num) {
            continue
        }
        const [stem, why = ''] = b.slice(num ? num[0].length : 0).split(/【?解析】?\s*[:：]?/)
        const [question, raw = ''] = stem.split(/【?(?:参考)?答案】?\s*[:：]?/)
        const [text, ...opts] = question.split(/(?:^|\s)[A-H][.、)．]\s*/).map((x) => x.trim())
        const [reference, explanation = ''] = (keys.get(num?.[1]) || '').split(/【?解析】?\s*[:：]?/)
        let answer = raw.trim() || reference.trim()
        const judge = /^(正确|错误|√|×)$/.test(answer)
        if (judge) {
            answer = /^(正确|√)$/.test(answer) ? 'A' : 'B'
        }
        if (judge && !opts.length) {
            opts.push('正确', '错误')
        }
        if (opts.length) {
            answer = answer
                .toUpperCase()
                .replace(/[、,\s，]/g, '')
                .split('')
                .sort()
                .join('')
        }
        const type = judge ? 2 : opts.length ? (answer.length > 1 ? 1 : 0) : /_{2,}/.test(text) ? 3 : 4
        out.push({ text, opts, why: (why || explanation).trim(), answer, type, chapter })
    }
    return out
}

export function Editor({ q, edit, remove, pages = [] }) {
    return (
        <section className="edit">
            <div className="line">
                <select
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
            <textarea value={q.text} placeholder="题干" onChange={(e) => edit({ text: e.target.value })} />
            {q.text.includes('$') && (
                <div>
                    <MathText text={q.text} />
                </div>
            )}
            <Pictures q={q} />
            {q.images?.length > 0 && (
                <button onClick={() => edit({ images: q.images.slice(0, -1) })}>移除末张插图</button>
            )}
            {pages.length > 0 && (
                <Crop pages={pages} attach={(src) => edit({ images: [...(q.images || []), src] })} />
            )}
            {q.ai && <b className="tag">AI 生成 · 请核对</b>}
            {q.type < 2 && (
                <textarea
                    value={q.opts.join('\n')}
                    placeholder="每行填写一个选项，不含 A、B 等序号"
                    onChange={(e) => edit({ opts: e.target.value.split('\n') })}
                />
            )}
            <input
                value={q.answer}
                placeholder="参考答案，选择题填字母，留空则自评"
                onChange={(e) => edit({ answer: e.target.value })}
            />
            <textarea value={q.why} placeholder="解析" onChange={(e) => edit({ why: e.target.value })} />
        </section>
    )
}

export function Importer({ db, save, open, path }) {
    const [name, setName] = useState(db.subjects[0]?.name || '')
    const [text, setText] = useState('')
    const [key, setKey] = useState('')
    const [list, setList] = useState([])
    const [msg, setMsg] = useState('')
    const [scan, setScan] = useState(false)
    const [pages, setPages] = useState([])
    const resources = useRef([])
    useEffect(() => () => resources.current.forEach((x) => URL.revokeObjectURL(x.src)), [])
    const [busy, setBusy] = useState(false)
    async function read(files, isKey) {
        const bank = []
        const previews = []
        setBusy(true)
        setMsg('正在读取…')
        try {
            for (const file of files) {
                if (/\.json$/i.test(file.name)) {
                    const { bank: copy } = JSON.parse(await file.text())
                    if (!valid(copy)) {
                        throw Error('请选择导出的题库文件。')
                    }
                    bank.push(...copy.questions)
                    setName(copy.subjects[0].name)
                    continue
                }
                const images = []
                const raw = await extract(file, images, previews, scan, setMsg)
                if (!raw.trim()) {
                    if (!isKey && previews.length) {
                        for (const page of previews.filter(
                            (p) => p.title === file.name || p.title.startsWith(file.name + ' · '),
                        )) {
                            const src = await new Promise((resolve) => {
                                const reader = new FileReader()
                                reader.onload = () => resolve(reader.result)
                                fetch(page.src)
                                    .then((r) => r.blob())
                                    .then((blob) => reader.readAsDataURL(blob))
                            })
                            bank.push({
                                type: 4,
                                text: '请参照附图作答',
                                opts: [],
                                answer: '',
                                why: '',
                                chapter: file.name,
                                images: [src],
                            })
                        }
                        continue
                    }
                    throw Error('未识别出文字，请检查文件或调整清晰度。')
                }
                if (isKey) {
                    setKey(raw)
                } else {
                    for (const q of parse(raw, key, file.name.replace(/\.\w+$/, ''))) {
                        q.images = []
                        function extractFigure(value) {
                            return value.replace(/【图(\d+)】/g, (_, i) => {
                                q.images.push(images[i])
                                return ''
                            })
                        }
                        q.text = extractFigure(q.text)
                        q.opts = q.opts.map(extractFigure)
                        bank.push(q)
                    }
                }
            }
            if (!isKey) {
                setList([...list, ...bank])
                setPages([...pages, ...previews])
            }
            setMsg(isKey ? '答案已读取，请继续导入题目。' : '')
        } catch (err) {
            setMsg('读取失败。' + err.message)
        } finally {
            resources.current.push(...previews)
            setBusy(false)
        }
    }
    async function ai(material) {
        const pending = list.filter((q) => !q.answer)
        setBusy(true)
        setMsg('正在生成…')
        try {
            const batch = await generate(pending, material)
            setList(material ? [...list, ...batch] : list.map((q) => (q.answer ? q : batch.shift())))
            setMsg('已标记 AI 内容，请逐题核对。')
        } catch (e) {
            setMsg(e.message)
        } finally {
            setBusy(false)
        }
    }
    function commit() {
        const invalid = list.findIndex(
            (q) =>
                !q.text.trim() ||
                !q.chapter.trim() ||
                (q.type < 3 &&
                    (q.opts.length < 2 ||
                        q.opts.some((v) => !v.trim()) ||
                        [...q.answer].some((c) => !letters.slice(0, q.opts.length).includes(c)))),
        )
        if (invalid >= 0) {
            setMsg('请检查第 ' + (invalid + 1) + ' 题的题干、章节、选项与答案。')
            return
        }
        const known = db.subjects.find((s) => s.name === name.trim())
        const subject = known ? known.id : Date.now()
        if (!known) {
            db.subjects.push({ name: name.trim(), id: subject, date: '' })
        }
        db.questions.push(...list.map((q, i) => ({ ...q, id: Date.now() + i, subject, folder: path })))
        save()
        open('')
    }
    return (
        <>
            <p>
                支持 PDF、DOC、DOCX、TXT、题库 JSON 和图片。无文字页自动离线识别。题号请另起一行，公式用 $
                包围。
            </p>
            <label className="line">
                <input type="checkbox" checked={scan} onChange={() => setScan(!scan)} />对 PDF 每一页使用 OCR
            </label>
            <input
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
            <details>
                <summary>先载入独立答案（可选）</summary>
                <input
                    type="file"
                    disabled={busy}
                    accept=".doc,.docx,.txt,.pdf,image/*"
                    onChange={(e) => read(e.target.files, true)}
                />
                <textarea value={key} placeholder="1. A  2. BC" onChange={(e) => setKey(e.target.value)} />
            </details>
            <div className="line wrap">
                <label className="soft file">
                    <FileUp />
                    选择文件
                    <input
                        hidden
                        type="file"
                        disabled={busy}
                        accept=".pdf,.doc,.docx,.txt,.json,image/*"
                        multiple
                        onChange={(e) => read(e.target.files, false)}
                    />
                </label>
                <button
                    onClick={() =>
                        setList([
                            ...list,
                            { type: 0, opts: [], text: '', answer: '', why: '', chapter: '手动录入' },
                        ])
                    }
                >
                    <Plus />
                    手动录入
                </button>
            </div>
            <details>
                <summary>粘贴题目文本</summary>
                <textarea value={text} onChange={(e) => setText(e.target.value)} />
                <button
                    className="soft"
                    disabled={!text.trim()}
                    onClick={() => setList([...list, ...parse(text, key, '导入练习')])}
                >
                    生成预览
                </button>
            </details>
            <details>
                <summary>AI 辅助出题与补全</summary>
                <p>将向已配置的模型发送上方粘贴的资料，或缺答案的题干及选项。</p>
                <button disabled={busy || !text.trim()} onClick={() => ai(text)}>
                    用粘贴资料生成模拟题
                </button>
                <button disabled={busy || !list.some((q) => !q.answer)} onClick={() => ai('')}>
                    批量生成缺失答案和解析
                </button>
            </details>
            <p className="no">{msg}</p>
            {list.length > 0 && (
                <div className="line wrap">
                    <select
                        value=""
                        onChange={(e) =>
                            setList(
                                list.map((q) => ({
                                    ...q,
                                    type: +e.target.value,
                                    opts:
                                        +e.target.value === 2
                                            ? ['正确', '错误']
                                            : +e.target.value > 2
                                              ? []
                                              : q.opts,
                                })),
                            )
                        }
                    >
                        <option value="" disabled>
                            批量设置题型
                        </option>
                        {types.map((t, i) => (
                            <option value={i} key={t}>
                                {t}
                            </option>
                        ))}
                    </select>
                    <button
                        onClick={() => {
                            const seen = new Set(db.questions.map((q) => q.text.trim()))
                            setList(
                                list.filter((q) => {
                                    if (seen.has(q.text.trim())) {
                                        return false
                                    }
                                    seen.add(q.text.trim())
                                    return true
                                }),
                            )
                        }}
                    >
                        按题干去重
                    </button>
                </div>
            )}
            {list.map((q, i) => (
                <div key={i}>
                    <div className="line wrap">
                        <b>第 {i + 1} 题</b>
                        <button
                            disabled={i === 0}
                            onClick={() => {
                                const prev = list[i - 1]
                                const merged = {
                                    ...q,
                                    text: prev.text + '\n' + q.text,
                                    images: [...(prev.images || []), ...(q.images || [])],
                                    opts: [...prev.opts, ...q.opts],
                                    answer: q.answer || prev.answer,
                                    why: prev.why + q.why,
                                }
                                setList([...list.slice(0, i - 1), merged, ...list.slice(i + 1)])
                            }}
                        >
                            合并到上题
                        </button>
                        <button
                            disabled={!q.text.includes('\n')}
                            onClick={() => {
                                const [text, ...rest] = q.text.split('\n')
                                setList([
                                    ...list.slice(0, i),
                                    { ...q, text, answer: '', why: '', opts: [], type: 4 },
                                    { ...q, text: rest.join('\n') },
                                    ...list.slice(i + 1),
                                ])
                            }}
                        >
                            从首个换行拆分
                        </button>
                    </div>
                    <Editor
                        key={i}
                        q={q}
                        pages={pages}
                        edit={(patch) => setList(list.map((x, j) => (i === j ? { ...x, ...patch } : x)))}
                        remove={() => setList(list.filter((_, j) => i !== j))}
                    />
                </div>
            ))}
            <button className="primary" disabled={busy || !list.length || !name.trim()} onClick={commit}>
                确认导入 {list.length} 题
            </button>
        </>
    )
}
