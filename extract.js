import { strFromU8 } from 'fflate'
import { binaryWord, docx, recognize } from './Documents'
import { getDocument } from 'pdfjs-dist/build/pdf.mjs'
import { WorkerMessageHandler } from 'pdfjs-dist/build/pdf.worker.mjs'
import { pdfParts, readingOrder, regions, cropSource } from './layout'
import { workedPage } from './worked'
import { parseQuestions } from './question-parser'
import { hasFigure, hasFormula } from './math-detect.js'

globalThis.pdfjsWorker = { WorkerMessageHandler }
class Maps {
    async fetch({ name }) {
        return { cMapData: Uint8Array.from(atob(CMAPS[name]), (c) => c.charCodeAt(0)), isCompressed: true }
    }
}
const fromText = (text) => text.split(/\r\n?|\n/).map((text) => ({ text }))
const pageNumber = /^[-— ]*第?\s*\d+\s*页(?:\s*[\/／]?\s*共\s*\d+\s*页)?[-— ]*$/
const sectionHeading =
    /(?:^|\s)[一二三四五六七八九十百]+\s*[、.．:：]?\s*(?:单项|多项|选择|判断|填空|简答|问答|论述|计算|名词|材料|案例|综合|应用|推导)/
const formHeader = /(?:姓名|学号|班级|得分|考号|专业|学院|阅卷人|统分|装订线|密封线|题号|总分)/
const titleHeader = /(?:试卷|测试|满分|共\s*\d+\s*题|每题\s*\d+\s*分|第\s*\d+\s*页|考试时间|考试日期|课程)/

// PDF 每页顶部/底部的表头、得分栏和页脚在文字坐标里会和正文混在一起。
// 页脚和表头只按页面边缘判断；带题型大序号的标题行永远保留。
function pageFurniture(row) {
    const text = row.text.trim()
    if (!text || pageNumber.test(text)) return true
    if (row.y == null) return false
    if (row.y > 0.94) return true
    if (sectionHeading.test(text)) return false
    if (row.y < 0.12 && formHeader.test(text)) return true
    return row.y < 0.08 && titleHeader.test(text)
}

// 可选的 signal 用于导入中取消；autoScan 只对文字层明显缺失或乱码的 PDF 页自动改走离线 OCR。
export async function extract(file, images, pages, scan, layout, report, options = {}) {
    const { signal, autoScan = false } = options
    if (signal?.aborted) throw new DOMException('已取消导入。', 'AbortError')
    const isImage = file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(file.name)
    const bytes = isImage ? null : new Uint8Array(await file.arrayBuffer())
    // 课程平台常把 .docx 直接改名为 .doc，按文件内容而不是扩展名选择 Word 解析器。
    if (/\.docx?$/i.test(file.name)) {
        const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
        if (zip) return fromText(await docx(bytes, images))
        return fromText(binaryWord(bytes, images)).map(row => ({ ...row, legacy: true }))
    }
    if (!isImage && !/\.pdf$/i.test(file.name)) return fromText(strFromU8(bytes))

    const pdf = isImage
        ? null
        : await getDocument({ data: bytes, CMapReaderFactory: Maps, isEvalSupported: false }).promise
    const rows = []
    try {
        for (let n = 1; n <= (pdf?.numPages || 1); n++) {
            if (signal?.aborted) throw new DOMException('已取消导入。', 'AbortError')
            const canvas = document.createElement('canvas')
            const ctx = canvas.getContext('2d')
            const title = pdf ? file.name + ' · 第 ' + n + ' 页' : file.name
            let lines = []
            report('读取 ' + title)
            if (pdf) {
                const page = await pdf.getPage(n)
                const view = page.getViewport({ scale: 1600 / page.getViewport({ scale: 1 }).width })
                canvas.width = view.width
                canvas.height = view.height
                const parts = scan ? [] : pdfParts((await page.getTextContent()).items, view)
                lines = readingOrder(parts, layout)
                if (!scan && autoScan) {
                    const text = lines.map((row) => row.text).join('').replace(/\s/g, '')
                    const bad = (text.match(/[\uFFFD\u0000-\u0008\uE000-\uF8FF]/g) || []).length
                    if (text.length < 20 || bad * 5 > text.length) lines = []
                }
                await page.render({ canvasContext: ctx, viewport: view }).promise
                lines = workedPage(lines, parts, ctx) || lines
                page.cleanup()
            } else {
                const bmp = await createImageBitmap(file)
                const scale = Math.min(1.8, 2000 / bmp.width, 3000 / bmp.height)
                canvas.width = bmp.width * scale
                canvas.height = bmp.height * scale
                ctx.fillStyle = 'white'
                ctx.fillRect(0, 0, canvas.width, canvas.height)
                ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
                bmp.close()
            }
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
            const page = { title, src: URL.createObjectURL(blob) }
            pages.push(page)
            if (!lines.length) {
                report('正在离线识别 ' + title)
                lines = await recognize(canvas, layout)
            }
            if (signal?.aborted) throw new DOMException('已取消导入。', 'AbortError')
            rows.push(
                ...lines
                    .filter((row) => row.worked || !pageFurniture(row))
                    .map((row) => ({ ...row, page })),
            )
            canvas.width = canvas.height = 1
        }
    } finally {
        await pdf?.destroy()
    }
    return rows
}

export async function prepare(rows, key, chapter, images, pages, paper, keepImage) {
    // 逐题解析页已经按印刷位置分好区，不再将推导过程交给题号识别器。
    const questions = []
    let start = 0
    for (const [i, row] of rows.entries()) {
        if (!row.worked) continue
        if (start < i) questions.push(...parseQuestions(rows.slice(start, i), key, chapter))
        const { worked, page, region } = row
        questions.push({
            ...worked, chapter,
            source: { rows: [], raw: row.text, num: row.num, hint: worked.type, regions: [{ ...region, page }] },
        })
        start = i + 1
    }
    if (start < rows.length) questions.push(...parseQuestions(rows.slice(start), key, chapter))
    const boxes = regions(questions)
    for (const q of questions) {
        if (q.solutionImage) {
            q.paper = paper || keepImage
            q.images = q.paper ? [await cropSource(q.source.regions[0].page, q.source.regions[0])] : []
            continue
        }
        q.images = []
        function figure(value) {
            return value.replace(/【图(\d+)】/g, (token, i) => {
                if (!images[i]) return token
                q.images.push(images[i])
                return ''
            })
        }
        q.text = figure(q.text).trim()
        q.opts = q.opts.map(opt => figure(opt).trim())
        q.answer = q.answer.replace(/【图(\d+)】/g, (token, i) => {
            if (!images[i]) return token
            q.answerImages ??= []
            q.answerImages.push(images[i])
            return '（见答案附图）'
        })
        const parts = boxes.get(q)
        q.source.regions = parts
        // 原卷模式保留可搜索的文字和真实选项，练习时用题图展示版面。
        if (paper && parts.length) {
            q.images = []
            for (const part of parts) q.images.push(await cropSource(part.page, part))
            q.paper = true
        }
        if (!q.text && q.images.length) q.text = '请参照附图作答'
        if (
            !paper &&
            keepImage &&
            q.source.regions.length &&
            q.source.rows.some((row) => row.page) &&
            (q.source.rows.some((row) => row.ocr) ||
                hasFormula([q.text, ...q.opts, q.why].join('\n')) ||
                hasFigure([q.text, ...q.opts, q.why].join('\n')))
        ) {
            q.images = []
            for (const part of q.source.regions) q.images.push(await cropSource(part.page, part))
            q.paper = true
        }
    }
    // 识别不到题号的整页也可以直接框选作答区域。
    if (!questions.length) {
        for (const page of pages) {
            const region = { x: 0, y: 0, w: 1, h: 1, page }
            questions.push({
                type: 4,
                text: '请参照附图作答',
                opts: [],
                answer: '',
                why: '',
                chapter,
                paper: true,
                images: [await cropSource(page, region)],
                source: { raw: '', rows: [], regions: [region] },
            })
        }
    }
    return questions
}
