import { createWorker } from 'tesseract.js'
import * as CFB from 'cfb'
import { unzipSync, strFromU8 } from 'fflate'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { useRef, useState } from 'react'

// 公式输出限制为 KaTeX 支持的数学标记。普通题干和 AI 返回文本仍由 React 转义。
export function MathText({ text }) {
    return text.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/).map((part, i) => {
        if (i % 2 === 0) {
            return part
        }
        const block = part.startsWith('$$')
        const tex = part.slice(block ? 2 : 1, block ? -2 : -1)
        return (
            <span
                key={i}
                dangerouslySetInnerHTML={{
                    __html: katex.renderToString(tex, {
                        displayMode: block,
                        throwOnError: false,
                        trust: false,
                        maxSize: 20,
                    }),
                }}
            />
        )
    })
}

export function Pictures({ q }) {
    return q.images?.map((src, i) => <img key={i} className="figure" src={src} alt="题目配图" />)
}

// Word 97–2003 正文流与 piece table 字段位置可对照 word-extractor 1.0.4
// lib/word-ole-extractor.js 第 315–322、446–485 行。仅取正文，不把页眉和脚注混入答案。
export function binaryWord(bytes) {
    const doc = CFB.read(bytes, { type: 'array' })
    const stream = (name) => Uint8Array.from(CFB.find(doc, name).content)
    const body = stream('WordDocument')
    const header = new DataView(body.buffer)
    const tab = new DataView(stream(header.getUint16(10, true) & 512 ? '1Table' : '0Table').buffer)
    const length = header.getUint32(0x4c, true)
    let pos = header.getUint32(0x1a2, true)
    while (tab.getUint8(pos) === 1) {
        pos += 3 + tab.getUint16(pos + 1, true)
    }
    if (tab.getUint8(pos) !== 2) {
        throw Error('无法读取 Word 正文，请另存为 DOCX。')
    }
    const count = (tab.getUint32(pos + 1, true) - 4) / 12
    pos += 5
    let text = ''
    for (let i = 0; i < count; i++) {
        const offset = tab.getUint32(pos + 4 * (count + 1) + 8 * i + 2, true)
        const compressed = offset & 0x40000000
        const start = compressed ? (offset & 0x3fffffff) / 2 : offset
        const n = tab.getUint32(pos + 4 * i + 4, true) - tab.getUint32(pos + 4 * i, true)
        const decoder = new TextDecoder(compressed ? 'windows-1252' : 'utf-16le')
        text += decoder.decode(body.subarray(start, start + n * (compressed ? 1 : 2)))
    }
    return text
        .slice(0, length)
        .replace(/[\r\u0007\u000b]/g, '\n')
        .replace(/[\0-\x08]/g, '')
}

// 把 DOCX 常用 OMML 分式、根式和上下标转换为可在预览里修改的 LaTeX。
function equation(el) {
    const children = [...el.children].filter((x) => !x.localName.endsWith('Pr'))
    const parts = children.map(equation)
    const [a, b, c] = parts
    if (el.localName === 't') {
        return el.textContent
    }
    if (el.localName === 'f') {
        return `\\frac{${a}}{${b}}`
    }
    if (el.localName === 'sSup') {
        return `{${a}}^{${b}}`
    }
    if (el.localName === 'sSub') {
        return `{${a}}_{${b}}`
    }
    if (el.localName === 'sSubSup') {
        return `{${a}}_{${b}}^{${c}}`
    }
    if (el.localName === 'rad') {
        return `\\sqrt[${a}]{${b}}`
    }
    return parts.join('')
}
export async function docx(bytes, images) {
    const data = unzipSync(bytes, {
        filter: (f) => /^word\/(media\/|document.xml|_rels\/document.xml.rels)/.test(f.name),
    })
    const xml = (path) => new DOMParser().parseFromString(strFromU8(data['word/' + path]), 'text/xml')
    const doc = xml('document.xml')
    const media = new Map()
    if (data['word/_rels/document.xml.rels']) {
        const links = xml('_rels/document.xml.rels')
        for (const rel of links.documentElement.children) {
            const path = 'word/' + rel.getAttribute('Target')
            if (!data[path] || !/\.(png|jpe?g|webp|gif)$/i.test(path)) {
                continue
            }
            const bmp = await createImageBitmap(new Blob([data[path]]))
            const canvas = document.createElement('canvas')
            canvas.width = bmp.width
            canvas.height = bmp.height
            canvas.getContext('2d').drawImage(bmp, 0, 0)
            bmp.close()
            media.set(rel.getAttribute('Id'), images.push(canvas.toDataURL()) - 1)
        }
    }
    for (const node of [...doc.getElementsByTagNameNS('*', 'oMath')]) {
        node.replaceWith('$' + equation(node) + '$')
    }
    for (const node of [...doc.getElementsByTagNameNS('*', 'blip')]) {
        const i = media.get(node.getAttribute('r:embed'))
        if (i !== undefined) {
            node.replaceWith('【图' + i + '】')
        }
    }
    for (const node of [...doc.getElementsByTagNameNS('*', 'tab')]) {
        node.replaceWith(' ')
    }
    for (const node of [...doc.getElementsByTagNameNS('*', 'br')]) {
        node.replaceWith('\n')
    }
    return [...doc.getElementsByTagNameNS('*', 'p')].map((p) => p.textContent).join('\n')
}

let reader
// Tesseract 的 worker 与 LSTM 核心都在当前安装包内。扫描页只在本地解码。
export async function recognize(image) {
    if (!reader) {
        const url = URL.createObjectURL(new Blob([OCR_SOURCE], { type: 'application/javascript' }))
        reader = createWorker('chi_sim+eng', 1, {
            workerPath: url,
            workerBlobURL: false,
            cacheMethod: 'none',
            langPath: 'https://studyflow.invalid/model',
        })
        await reader
        URL.revokeObjectURL(url)
    }
    const result = await (await reader).recognize(image)
    return result.data.text.replace(/([\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g, '$1')
}

// 选区映射回原页像素，避免预览缩放导致截图错位。
export function Crop({ pages, attach }) {
    const [page, setPage] = useState(0)
    const [box, setBox] = useState(null)
    const img = useRef()
    function point(e) {
        const r = img.current.getBoundingClientRect()
        return [
            Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
            Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
        ]
    }
    function cut() {
        const src = img.current
        const out = document.createElement('canvas')
        out.width = box.w * src.naturalWidth
        out.height = box.h * src.naturalHeight
        out.getContext('2d').drawImage(src, -box.x * src.naturalWidth, -box.y * src.naturalHeight)
        attach(out.toDataURL('image/jpeg', 0.93))
    }
    return (
        <details>
            <summary>从原页截取插图或公式</summary>
            <select
                value={page}
                onChange={(e) => {
                    setPage(+e.target.value)
                    setBox(null)
                }}
            >
                {pages.map((p, i) => (
                    <option key={i} value={i}>
                        {p.title}
                    </option>
                ))}
            </select>
            <div
                className="crop"
                onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    const [a, b] = point(e)
                    setBox({ a, b, x: a, y: b, w: 0, h: 0 })
                }}
                onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
                        return
                    }
                    const [x, y] = point(e)
                    setBox(({ a, b }) => ({
                        a,
                        b,
                        x: Math.min(a, x),
                        y: Math.min(b, y),
                        w: Math.abs(a - x),
                        h: Math.abs(b - y),
                    }))
                }}
            >
                <img src={pages[page].src} ref={img} draggable="false" />
                {box && (
                    <i
                        style={{
                            left: box.x * 100 + '%',
                            top: box.y * 100 + '%',
                            width: box.w * 100 + '%',
                            height: box.h * 100 + '%',
                        }}
                    />
                )}
            </div>
            <button className="soft" disabled={!box?.w || !box.h} onClick={cut}>
                将选区附到此题
            </button>
        </details>
    )
}
