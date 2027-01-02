import { readingOrder } from './layout'
import { createWorker } from 'tesseract.js'
import * as CFB from 'cfb'
import { unzipSync, unzlibSync, strFromU8 } from 'fflate'
import 'katex/dist/katex.min.css'
import { memo, useRef, useState } from 'react'
import { formatText } from './format'
import { openExternal } from './updater'
import { equationNativeToLatex, MtefParseError } from './mtef-v3'
import { isMathTypeProgId, mtefToOmml } from './mtef-v5'
import { renderToContext } from 'wmf-emf-renderer'
export { hasMath } from './format'

// 保持原始文本和排版分离。考试计时和手写刷新不重新解析整道题的公式。
export const MathText = memo(function MathText({ text, full = false, passive = false }) {
    const Tag = full ? 'div' : 'span'
    function visit(event) {
        const link = event.target.closest('a[href]')
        if (!link) return
        event.preventDefault()
        event.stopPropagation()
        openExternal(link.href)
    }
    return (
        <Tag
            className={'studyText' + (full ? ' fullText' : '')}
            onClick={visit}
            dangerouslySetInnerHTML={{ __html: formatText(text, full, passive) }}
        />
    )
})

export function Pictures({ q }) {
    return q.images?.map((src, i) => <img key={i} className="figure" src={src} alt="题目配图" />)
}

// 答案、解答图与题图分开保存，刷题、记录和打印共用同一个揭晓视图。
export function Solution({ q, answer = q.answer, preview = false }) {
    return (
        <div className="solution">
            {!preview && (
                <b>
                    参考答案　
                    {answer || !q.answerImages?.length ? <MathText text={answer || '待补充'} /> : null}
                </b>
            )}
            {!!q.answerImages?.length && (
                <div className="answerImages">
                    {q.answerImages.map((src, i) => <img key={i} src={src} alt="原卷答案" />)}
                </div>
            )}
            {q.solutionImage ? (
                <>
                    <small>原卷解析</small>
                    <img className="solutionImage" src={q.solutionImage} alt="原卷解析" />
                </>
            ) : !preview && <MathText text={q.why || '暂无解析'} full />}
        </div>
    )
}

// Word 97–2003 正文流与 piece table 字段位置可对照 word-extractor 1.0.4
// lib/word-ole-extractor.js 第 315–322、446–485 行。仅取正文，不把页眉和脚注混入答案。
function wordPieces(header, table, body) {
    let pos = header.getUint32(0x1a2, true)
    while (table.getUint8(pos) === 1) {
        pos += 3 + table.getUint16(pos + 1, true)
    }
    if (table.getUint8(pos) !== 2) {
        throw Error('无法读取 Word 正文，请另存为 DOCX。')
    }
    const count = (table.getUint32(pos + 1, true) - 4) / 12
    pos += 5
    let text = ''
    const pieces = []
    for (let i = 0; i < count; i++) {
        const cpStart = table.getUint32(pos + 4 * i, true)
        const cpEnd = table.getUint32(pos + 4 * (i + 1), true)
        const offset = table.getUint32(pos + 4 * (count + 1) + 8 * i + 2, true)
        const compressed = offset & 0x40000000
        const start = compressed ? (offset & 0x3fffffff) / 2 : offset
        const n = cpEnd - cpStart
        const decoder = new TextDecoder(compressed ? 'windows-1252' : 'utf-16le')
        text += decoder.decode(body.subarray(start, start + n * (compressed ? 1 : 2)))
        pieces.push({ cpStart, cpEnd, fc: start, compressed: Boolean(compressed) })
    }
    return { text, pieces }
}

// OLE 对象与字段分隔符的绑定记录在字符属性 sprmCPicLocation(0x6A03) 中；
// 字段分隔符之后不能再按 ObjectPool 的目录顺序猜公式。
function wordPicLocation(header, table, body, pieces, cp) {
    const piece = pieces.find((part) => cp >= part.cpStart && cp < part.cpEnd)
    const fc = piece.fc + (cp - piece.cpStart) * (piece.compressed ? 1 : 2)
    // FIB 的 fcPlcfBteChpx / lcbPlcfBteChpx 位于 0xFA / 0xFE，指向字符格式分页表。
    const bin = header.getUint32(250, true)
    const size = (header.getUint32(254, true) - 4) / 8
    let index = 0
    while (index < size && table.getUint32(bin + 4 * (index + 1), true) <= fc) index++
    const pn = table.getUint32(bin + 4 * (size + 1) + 4 * index, true) & 0x3fffff
    const page = pn * 512
    const word = new DataView(body.buffer, body.byteOffset, body.byteLength)
    const crun = body[page + 511]
    let run = 0
    while (run < crun && word.getUint32(page + 4 * (run + 1), true) <= fc) run++
    const chpx = page + body[page + 4 * (crun + 1) + run] * 2
    let pos = chpx + 1
    const end = pos + body[chpx]
    while (pos < end) {
        const sprm = word.getUint16(pos, true)
        pos += 2
        const spra = (sprm >> 13) & 7
        let length = [1, 1, 2, 4, 2, 2, -1, 3][spra]
        if (length < 0) {
            length = word.getUint8(pos)
            pos++
        }
        if (sprm === 0x6a03) return word.getInt32(pos, true)
        pos += length
    }
    return null
}

// Word 97 把公式和图形的预览存成 OfficeArt BLIP；SPRM 的 sprmCPicLocation 指向 Data 流中的 PICF。
function wordBlip(data, offset) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const end = offset + view.getUint32(offset, true)
    let pos = offset + view.getUint16(offset + 4, true)
    while (pos + 8 <= end) {
        const type = view.getUint16(pos + 2, true)
        const length = view.getUint32(pos + 4, true)
        if (type === 0xf007) {
            const body = pos + 8
            const inner = body + 36 + data[body + 33]
            const version = view.getUint16(inner, true)
            const kind = view.getUint16(inner + 2, true)
            const size = view.getUint32(inner + 4, true)
            const uid = [0x3d5, 0x217].includes(version >> 4) ? 32 : 16
            if (kind === 0xf01a || kind === 0xf01b) {
                const header = inner + 8 + uid
                const raw = data.subarray(header + 34, inner + 8 + size)
                return {
                    type: kind === 0xf01a ? 'image/emf' : 'image/wmf',
                    data: data[header + 32] === 0 ? unzlibSync(raw) : raw,
                }
            }
            if (kind === 0xf01d || kind === 0xf01e) {
                return {
                    type: kind === 0xf01d ? 'image/jpeg' : 'image/png',
                    data: data.subarray(inner + 8 + uid + 1, inner + 8 + size),
                }
            }
            return null
        }
        pos += 8 + length
    }
    return null
}

function wordImage(data, offset) {
    const blip = wordBlip(data, offset)
    if (!blip) return ''
    if (blip.type !== 'image/wmf' && blip.type !== 'image/emf') {
        let text = ''
        for (const byte of blip.data) text += String.fromCharCode(byte)
        return 'data:' + blip.type + ';base64,' + btoa(text)
    }
    return metafileImage(blip.data)
}

function wordFormulaText(text, header, table, body, pieces, doc, data, images) {
    if (!text.includes('\x13')) return text
    const output = []
    let pos = 0
    while (pos < text.length) {
        const begin = text.indexOf('\x13', pos)
        if (begin < 0) break
        const sep = text.indexOf('\x14', begin + 1)
        const end = text.indexOf('\x15', sep + 1)
        if (sep < 0 || end < 0) break
        output.push(text.slice(pos, begin))
        const instruction = text.slice(begin + 1, sep).trim()
        if (/^EMBED\s+(?:Equation|MathType)/i.test(instruction)) {
            const pic = wordPicLocation(header, table, body, pieces, sep)
            const stream = pic == null ? null : CFB.find(doc, '/ObjectPool/_' + pic + '/Equation Native')
            const latex = stream ? mtefToLatex(Uint8Array.from(stream.content)) : ''
            if (latex) {
                output.push('$' + latex + '$')
            } else {
                const offset = data && wordPicLocation(header, table, body, pieces, sep + 1)
                const image = offset == null ? '' : wordImage(data, offset)
                output.push(image ? '【图' + (images.push(image) - 1) + '】' : '【公式】')
            }
        } else if (/^EMBED\s+Word\.Picture/i.test(instruction) && data) {
            const offset = wordPicLocation(header, table, body, pieces, sep + 1)
            const image = offset == null ? '' : wordImage(data, offset)
            output.push(image ? '【图' + (images.push(image) - 1) + '】' : text.slice(begin, end + 1))
        } else {
            output.push(text.slice(begin, end + 1))
        }
        pos = end + 1
    }
    output.push(text.slice(pos))
    return output.join('')
}

export function binaryWord(bytes, images) {
    const doc = CFB.read(bytes, { type: 'array' })
    // 嵌入的旧 Word 对象也带同名 WordDocument、Table 流，正文必须取复合文档根目录下的主文档。
    const stream = (name) => Uint8Array.from(CFB.find(doc, '/' + name).content)
    const body = stream('WordDocument')
    const header = new DataView(body.buffer, body.byteOffset, body.byteLength)
    const tableBytes = stream(header.getUint16(10, true) & 512 ? '1Table' : '0Table')
    const tab = new DataView(tableBytes.buffer, tableBytes.byteOffset, tableBytes.byteLength)
    const length = header.getUint32(0x4c, true)
    const { text, pieces } = wordPieces(header, tab, body)
    const content = text.slice(0, length)
    const data = content.includes('\x13') ? CFB.find(doc, '/Data') : null
    return wordFormulaText(
        content,
        header,
        tab,
        body,
        pieces,
        doc,
        data ? Uint8Array.from(data.content) : null,
        images,
    )
        .replace(/\uf070/g, 'π')
        .replace(/[\r\u0007\u000b]/g, '\n')
        .replace(/[\0-\x08]/g, '')
}

// Word 的公式在 DOCX 里是 OMML。以下只做结构转换，不做 OCR 猜测；
// 常见的分式、根式、上下标、求和/积分、定界符、函数、矩阵和方程组都保留原结构。
const ommlOperators = {
    '∑': '\\sum',
    '∏': '\\prod',
    '∐': '\\coprod',
    '∫': '\\int',
    '∬': '\\iint',
    '∭': '\\iiint',
    '∮': '\\oint',
    '∯': '\\oiint',
    '⋃': '\\bigcup',
    '⋂': '\\bigcap',
    '⨁': '\\bigoplus',
    '⨂': '\\bigotimes',
}
const ommlFunctions = {
    lim: '\\lim',
    max: '\\max',
    min: '\\min',
    sup: '\\sup',
    inf: '\\inf',
    det: '\\det',
    gcd: '\\gcd',
    ker: '\\ker',
    deg: '\\deg',
    dim: '\\dim',
    exp: '\\exp',
    ln: '\\ln',
    lg: '\\lg',
    log: '\\log',
    sin: '\\sin',
    cos: '\\cos',
    tan: '\\tan',
    cot: '\\cot',
    sec: '\\sec',
    csc: '\\csc',
    arcsin: '\\arcsin',
    arccos: '\\arccos',
    arctan: '\\arctan',
    sinh: '\\sinh',
    cosh: '\\cosh',
    tanh: '\\tanh',
    coth: '\\coth',
    Pr: '\\Pr',
    mod: '\\bmod',
}
const ommlAccents = {
    '\u0302': '\\hat',
    '^': '\\hat',
    '\u0303': '\\tilde',
    '~': '\\tilde',
    '\u0304': '\\bar',
    '\u0305': '\\bar',
    '\u00af': '\\bar',
    '\u0307': '\\dot',
    '\u0308': '\\ddot',
    '\u20d7': '\\vec',
    '\u2192': '\\vec',
    '\u20d6': '\\overleftarrow',
    '\u20e1': '\\overleftrightarrow',
    '\u030c': '\\check',
    '\u0301': '\\acute',
    '\u0300': '\\grave',
    '\u0332': '\\underline',
}
const ommlDelimiters = {
    '': '.',
    '(': '(',
    ')': ')',
    '[': '[',
    ']': ']',
    '{': '\\{',
    '}': '\\}',
    '|': '|',
    '‖': '\\|',
    '⟨': '\\langle',
    '⟩': '\\rangle',
    '〈': '\\langle',
    '〉': '\\rangle',
    '⌈': '\\lceil',
    '⌉': '\\rceil',
    '⌊': '\\lfloor',
    '⌋': '\\rfloor',
}

function ommlChild(el, name) {
    return [...el.children].find((x) => x.localName === name)
}

function ommlAttr(el, name) {
    const entry = [...el.attributes].find((x) => x.localName === name)
    return entry ? entry.value : null
}

function ommlProp(el, name) {
    const node = ommlChild(el, name)
    return node ? ommlAttr(node, 'val') : null
}

function ommlPr(el, pr, name) {
    const node = ommlChild(el, pr)
    return node ? ommlProp(node, name) : null
}

function ommlArg(el, name) {
    const node = ommlChild(el, name)
    return node ? equation(node) : ''
}

function ommlFunction(value) {
    const name = value.trim()
    const bare = name.replace(/^\\/, '')
    if (/^[A-Za-z]+$/.test(bare)) {
        if (name.startsWith('\\')) return ommlFunctions[bare] || name
        return ommlFunctions[bare] || `\\operatorname{${name}}`
    }
    return value
}

function ommlLimit(base, limit, below) {
    const name = base.trim()
    if (/^\\?[A-Za-z]+$/.test(name)) {
        const op = ommlFunction(name)
        return `${op}${below ? '_' : '^'}{${limit}}`
    }
    return `\\${below ? 'underset' : 'overset'}{${limit}}{${base}}`
}

function ommlHidden(value) {
    return value === '1' || value === 'true' || value === 'on'
}

function equation(el) {
    const children = [...el.children].filter((x) => !x.localName.endsWith('Pr'))
    const parts = children.map(equation)
    const [a, b, c] = parts
    const name = el.localName
    if (name === 't') {
        return el.textContent
    }
    if (name === 'f') {
        return `\\frac{${ommlArg(el, 'num')}}{${ommlArg(el, 'den')}}`
    }
    if (name === 'sSup') {
        return `{${ommlArg(el, 'e')}}^{${ommlArg(el, 'sup')}}`
    }
    if (name === 'sSub') {
        return `{${ommlArg(el, 'e')}}_{${ommlArg(el, 'sub')}}`
    }
    if (name === 'sSubSup') {
        return `{${ommlArg(el, 'e')}}_{${ommlArg(el, 'sub')}}^{${ommlArg(el, 'sup')}}`
    }
    if (name === 'sPre') {
        return `{}_{${ommlArg(el, 'sub')}}^{${ommlArg(el, 'sup')}}{${ommlArg(el, 'e')}}`
    }
    if (name === 'rad') {
        const deg = ommlArg(el, 'deg')
        const hidden = ommlHidden(ommlPr(el, 'radPr', 'degHide'))
        return deg && !hidden ? `\\sqrt[${deg}]{${ommlArg(el, 'e')}}` : `\\sqrt{${ommlArg(el, 'e')}}`
    }
    if (name === 'nary') {
        const chr = ommlPr(el, 'naryPr', 'chr') || '∫'
        const op = ommlOperators[chr] || `\\mathop{${chr}}`
        const sub = ommlPr(el, 'naryPr', 'subHide')
        const sup = ommlPr(el, 'naryPr', 'supHide')
        const lower = ommlHidden(sub) ? '' : ommlArg(el, 'sub')
        const upper = ommlHidden(sup) ? '' : ommlArg(el, 'sup')
        return `${op}${lower ? `_{${lower}}` : ''}${upper ? `^{${upper}}` : ''}{${ommlArg(el, 'e')}}`
    }
    if (name === 'd') {
        const begin = ommlPr(el, 'dPr', 'begChr')
        const end = ommlPr(el, 'dPr', 'endChr')
        const sep = ommlPr(el, 'dPr', 'sepChr') ?? ','
        const left = ommlDelimiters[begin ?? '('] ?? begin ?? '('
        const right = ommlDelimiters[end ?? ')'] ?? end ?? ')'
        const args = [...el.children]
            .filter((x) => x.localName === 'e')
            .map(equation)
            .join(sep)
        return `\\left${left}${args}\\right${right}`
    }
    if (name === 'func') {
        const head = ommlChild(el, 'fName')
        return head ? `${ommlFunction(equation(head))}{${ommlArg(el, 'e')}}` : ommlArg(el, 'e')
    }
    if (name === 'limLow') {
        return ommlLimit(ommlArg(el, 'e'), ommlArg(el, 'lim'), true)
    }
    if (name === 'limUpp') {
        return ommlLimit(ommlArg(el, 'e'), ommlArg(el, 'lim'), false)
    }
    if (name === 'acc') {
        const chr = ommlPr(el, 'accPr', 'chr')
        const command = ommlAccents[chr] || ommlAccents['\u0302']
        return `${command}{${ommlArg(el, 'e')}}`
    }
    if (name === 'bar') {
        const top = ommlPr(el, 'barPr', 'pos') !== 'bot'
        return `\\${top ? 'overline' : 'underline'}{${ommlArg(el, 'e')}}`
    }
    if (name === 'groupChr') {
        const chr = ommlPr(el, 'groupChrPr', 'chr')
        const pos = ommlPr(el, 'groupChrPr', 'pos')
        if (chr === '⏞' || chr === '⏟') {
            return `\\${chr === '⏞' ? 'overbrace' : 'underbrace'}{${ommlArg(el, 'e')}}`
        }
        return `\\${pos === 'top' ? 'overset' : 'underset'}{${chr || ''}}{${ommlArg(el, 'e')}}`
    }
    if (name === 'm') {
        const rows = [...el.children]
            .filter((x) => x.localName === 'mr')
            .map((row) =>
                [...row.children]
                    .filter((x) => x.localName === 'e')
                    .map(equation)
                    .join(' & '),
            )
            .join(' \\\\ ')
        return `\\begin{matrix}${rows}\\end{matrix}`
    }
    if (name === 'eqArr') {
        const rows = [...el.children]
            .filter((x) => x.localName === 'e')
            .map(equation)
            .join(' \\\\ ')
        return `\\begin{aligned}${rows}\\end{aligned}`
    }
    if (name === 'box' || name === 'borderBox') {
        return `\\boxed{${ommlArg(el, 'e')}}`
    }
    if (name === 'phant') {
        return ommlArg(el, 'e')
    }
    return parts.join('')
}

function ommlToLatex(omml) {
    const doc = new DOMParser().parseFromString(
        '<root xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' + omml + '</root>',
        'text/xml',
    )
    return equation(doc.getElementsByTagNameNS('*', 'oMath')[0])
}

// MathType 的扩展空格在 Windows 字体里映射到私有区；Word 预览中这里只是字间间隔。
function normalizeMtef(latex) {
    return latex.replace(/[\uEB04\uEB05]/g, '\\, ')
}

// Equation Native 以 28 字节的 EQNOLEFILEHDR 开头；MTEF 3 直接转 LaTeX，MTEF 5 先转 OMML 再复用现有转换器。
function mtefToLatex(stream) {
    const header = new DataView(stream.buffer, stream.byteOffset, stream.byteLength)
    const start = header.getUint16(0, true)
    const version = stream[start]
    let omml = ''
    if (version === 3) {
        try {
            return normalizeMtef(equationNativeToLatex(stream).latex)
        } catch (error) {
            if (!(error instanceof MtefParseError)) throw error
        }
    } else if (version === 5) {
        const size = header.getUint32(8, true)
        omml = mtefToOmml(stream.subarray(start, start + size)) || ''
    }
    return omml ? normalizeMtef(ommlToLatex(omml)) : ''
}

// DOCX 的 OLE 公式对象通常还带一张 WMF/EMF 预览图；解析器无法还原时用预览图保住公式外观。
function metafileImage(bytes) {
    const canvas = document.createElement('canvas')
    renderToContext(bytes, canvas.getContext('2d'), { viewWidth: 1600, viewHeight: 800 })
    return canvas.toDataURL('image/png')
}

function oleEquation(bytes) {
    try {
        const doc = CFB.read(bytes, { type: 'array' })
        const stream = CFB.find(doc, '/Equation Native')
        return stream ? mtefToLatex(Uint8Array.from(stream.content)) : ''
    } catch {
        return ''
    }
}

export async function docx(bytes, images) {
    const data = unzipSync(bytes, {
        filter: (f) =>
            /^word\/(media\/|embeddings\/|document.xml|numbering.xml|styles.xml|_rels\/document.xml.rels)/.test(
                f.name,
            ),
    })
    const xml = (path) => new DOMParser().parseFromString(strFromU8(data['word/' + path]), 'text/xml')
    const doc = xml('document.xml')
    const media = new Map()
    const targets = new Map()
    if (data['word/_rels/document.xml.rels']) {
        const links = xml('_rels/document.xml.rels')
        for (const rel of links.documentElement.children) {
            const path = 'word/' + rel.getAttribute('Target')
            if (!data[path]) {
                continue
            }
            targets.set(rel.getAttribute('Id'), path)
            if (!/\.(png|jpe?g|webp|gif)$/i.test(path)) continue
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
    for (const node of [...doc.getElementsByTagNameNS('*', 'object')]) {
        const ole = node.getElementsByTagNameNS('*', 'OLEObject')[0]
        if (!ole || !isMathTypeProgId(ole.getAttribute('ProgID'))) continue
        const target = targets.get(ole.getAttribute('r:id'))
        const latex = target ? oleEquation(data[target]) : ''
        if (latex) {
            node.replaceWith('$' + latex + '$')
            continue
        }
        const image = node.getElementsByTagNameNS('*', 'imagedata')[0]
        const id = image?.getAttribute('r:id')
        let index = media.get(id)
        if (index === undefined) {
            const path = targets.get(id)
            if (path && /\.(wmf|emf)$/i.test(path)) {
                index = images.push(metafileImage(data[path])) - 1
                media.set(id, index)
            }
        }
        node.replaceWith(index === undefined ? '【公式】' : '【图' + index + '】')
    }
    // VML 独立配图使用 r:id。公式预览已由上面的 OLE 处理，不能重复插入。
    for (const node of [...doc.getElementsByTagNameNS('*', 'imagedata')]) {
        const i = media.get(node.getAttribute('r:id'))
        if (i !== undefined && !node.closest('Fallback')) node.replaceWith('【图' + i + '】')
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
    // 自动编号并不在 w:t 中。按列表实例和级别分别计数，处理重启值与字母选项。
    const nodes = (el, name) => [...el.getElementsByTagNameNS('*', name)]
    const attr = (el, key = 'val') => el?.getAttribute('w:' + key)
    const property = (el, key) => attr(nodes(el, key)[0])
    const lists = new Map(),
        styles = new Map()
    if (data['word/styles.xml']) {
        for (const el of nodes(xml('styles.xml'), 'style')) styles.set(attr(el, 'styleId'), el)
    }
    if (data['word/numbering.xml']) {
        const defs = xml('numbering.xml')
        const abstract = new Map(nodes(defs, 'abstractNum').map((el) => [attr(el, 'abstractNumId'), el]))
        for (const el of nodes(defs, 'num')) {
            const def = abstract.get(property(el, 'abstractNumId'))
            if (!def) continue
            const levels = new Map()
            for (const level of nodes(def, 'lvl')) {
                const index = attr(level, 'ilvl')
                const override = nodes(el, 'lvlOverride').find((v) => attr(v, 'ilvl') === index)
                const start = Number(
                    (override && property(override, 'startOverride')) || property(level, 'start') || 1,
                )
                levels.set(index, { fmt: property(level, 'numFmt'), start, value: start })
            }
            lists.set(attr(el, 'numId'), levels)
        }
    }
    function paragraph(p) {
        const text = p.textContent.trim()
        const style = styles.get(property(p, 'pStyle'))
        const num = nodes(p, 'numPr')[0] || (style && nodes(style, 'numPr')[0])
        if (!num || !text) return text
        const list = lists.get(property(num, 'numId'))
        const index = property(num, 'ilvl') || '0'
        const level = list?.get(index)
        if (!level) return text
        for (const [id, item] of list) if (+id > +index) item.value = item.start
        const value = level.value++
        if (level.fmt === 'decimal') return value + '. ' + text
        if (['upperLetter', 'lowerLetter'].includes(level.fmt))
            return String.fromCharCode(64 + value) + '. ' + text
        return text
    }
    const lines = []
    // 表格保留单元格边界，以便识别题号行和答案行。
    const body = nodes(doc, 'body')[0] || doc.documentElement
    for (const el of body.children) {
        if (el.localName === 'tbl') {
            for (const tr of nodes(el, 'tr')) {
                const cells = nodes(tr, 'tc').map((cell) => nodes(cell, 'p').map(paragraph).join(' '))
                lines.push(cells.join('\t'))
            }
        } else if (el.localName === 'p') lines.push(paragraph(el))
        else lines.push(...nodes(el, 'p').map(paragraph))
    }
    return lines.join('\n')
}

let reader
// Tesseract 的 worker 与 LSTM 核心都在当前安装包内。扫描页只在本地解码。
export async function recognize(image, layout) {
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
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.filter = 'grayscale(1) contrast(1.2)'
    ctx.drawImage(image, 0, 0)
    const { data } = await (
        await reader
    ).recognize(canvas, { rotateAuto: true }, { text: true, blocks: true })
    const clean = (text) => text.replace(/([\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g, '$1')
    const fragments = (data.blocks || []).flatMap((b) =>
        b.paragraphs.flatMap((p) =>
            p.lines.map(({ text, bbox }) => ({
                text: clean(text.trim()),
                x: bbox.x0 / canvas.width,
                end: bbox.x1 / canvas.width,
                y: bbox.y0 / canvas.height,
                bottom: bbox.y1 / canvas.height,
            })),
        ),
    )
    return readingOrder(fragments, layout).map((row) => ({ ...row, ocr: true }))
}

// 选区映射回原页像素，避免预览缩放导致截图错位。
export function Crop({ pages, attach, region, replace }) {
    const [page, setPage] = useState(region ? pages.indexOf(region.page) : 0)
    const [box, setBox] = useState(region || null)
    const img = useRef()
    function point(e) {
        const r = img.current.getBoundingClientRect()
        return [
            Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
            Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
        ]
    }
    function cut(action) {
        const src = img.current
        const out = document.createElement('canvas')
        out.width = box.w * src.naturalWidth
        out.height = box.h * src.naturalHeight
        out.getContext('2d').drawImage(src, -box.x * src.naturalWidth, -box.y * src.naturalHeight)
        action(out.toDataURL('image/jpeg', 0.93))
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
            <button className="soft" disabled={!box?.w || !box.h} onClick={() => cut(attach)}>
                将选区附到此题
            </button>
            {replace && (
                <button className="soft" disabled={!box?.w || !box.h} onClick={() => cut(replace)}>
                    用选区替换题图
                </button>
            )}
        </details>
    )
}
