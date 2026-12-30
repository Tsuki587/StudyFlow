import { useState } from 'react'
import { unzipSync, strFromU8 } from 'fflate'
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
async function extract(file) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (/\.docx$/i.test(file.name)) {
        const xml = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' })
        const doc = new DOMParser().parseFromString(strFromU8(xml['word/document.xml']), 'text/xml')
        return [...doc.getElementsByTagNameNS('*', 'p')].map((p) => p.textContent).join('\n')
    }
    if (!/\.pdf$/i.test(file.name)) {
        return strFromU8(bytes)
    }
    const pdf = await getDocument({ data: bytes, CMapReaderFactory: Maps, isEvalSupported: false }).promise
    const lines = []
    for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n)
        const content = await page.getTextContent()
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
    const keys = new Map(
        [...('\n' + tail + '\n' + key).matchAll(/(?:^|\s)(\d+)[.、)．]\s*([A-Za-z]+|正确|错误|√|×)/g)].map(
            (m) => [m[1], m[2]],
        ),
    )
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
        let answer = raw.trim() || keys.get(num?.[1]) || ''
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
        out.push({ text, opts, why: why.trim(), answer, type, chapter })
    }
    return out
}

function Editor({ q, edit, remove }) {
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
                <button onClick={remove} title="移除本题">
                    <Trash2 />
                </button>
            </div>
            <textarea value={q.text} placeholder="题干" onChange={(e) => edit({ text: e.target.value })} />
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

export function Importer({ db, save, open }) {
    const [name, setName] = useState(db.subjects[0]?.name || '')
    const [text, setText] = useState('')
    const [key, setKey] = useState('')
    const [list, setList] = useState([])
    const [msg, setMsg] = useState('')
    async function read(files, isKey) {
        const bank = []
        setMsg('正在读取…')
        try {
            for (const file of files) {
                const raw = await extract(file)
                if (!raw.trim()) {
                    throw Error('没有提取到文字，扫描件需要先做 OCR。')
                }
                if (isKey) {
                    setKey(raw)
                } else {
                    bank.push(...parse(raw, key, file.name.replace(/\.\w+$/, '')))
                }
            }
            if (!isKey) {
                setList([...list, ...bank])
            }
            setMsg(isKey ? '答案已读取，请继续导入题目。' : '')
        } catch (err) {
            setMsg('读取失败。' + err.message)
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
        db.questions.push(...list.map((q, i) => ({ ...q, id: Date.now() + i, subject })))
        save()
        open('')
    }
    return (
        <>
            <p>
                支持文字版 PDF、DOCX、TXT，可多选。按「1. 题干　A. 选项　B.
                选项　答案：A　解析：…」识别。扫描件、图片和公式请手动核对。
            </p>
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
                <input type="file" accept=".docx,.txt,.pdf" onChange={(e) => read(e.target.files, true)} />
                <textarea value={key} placeholder="1. A  2. BC" onChange={(e) => setKey(e.target.value)} />
            </details>
            <div className="line wrap">
                <label className="soft file">
                    <FileUp />
                    选择文件
                    <input
                        hidden
                        type="file"
                        accept=".pdf,.docx,.txt"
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
            <p className="no">{msg}</p>
            {list.map((q, i) => (
                <Editor
                    key={i}
                    q={q}
                    edit={(patch) => setList(list.map((x, j) => (i === j ? { ...x, ...patch } : x)))}
                    remove={() => setList(list.filter((_, j) => i !== j))}
                />
            ))}
            <button className="primary" disabled={!list.length || !name.trim()} onClick={commit}>
                确认导入 {list.length} 题
            </button>
        </>
    )
}
