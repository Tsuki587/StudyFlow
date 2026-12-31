import { strFromU8 } from 'fflate'
import { binaryWord, docx, recognize } from './Documents'
import { getDocument } from 'pdfjs-dist/build/pdf.mjs'
import { WorkerMessageHandler } from 'pdfjs-dist/build/pdf.worker.mjs'
import { pdfRows, regions, cropSource } from './layout'
import { parseQuestions } from './question-parser'

globalThis.pdfjsWorker = { WorkerMessageHandler }
class Maps {
    async fetch({ name }) {
        return { cMapData: Uint8Array.from(atob(CMAPS[name]), (c) => c.charCodeAt(0)), isCompressed: true }
    }
}
const fromText = (text) => text.split(/\r\n?|\n/).map((text) => ({ text }))
export async function extract(file, images, pages, scan, layout, report) {
    const isImage = file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(file.name)
    const bytes = isImage ? null : new Uint8Array(await file.arrayBuffer())
    if (/\.doc$/i.test(file.name)) return fromText(binaryWord(bytes))
    if (/\.docx$/i.test(file.name)) return fromText(await docx(bytes, images))
    if (!isImage && !/\.pdf$/i.test(file.name)) return fromText(strFromU8(bytes))

    const pdf = isImage
        ? null
        : await getDocument({ data: bytes, CMapReaderFactory: Maps, isEvalSupported: false }).promise
    const rows = []
    try {
        for (let n = 1; n <= (pdf?.numPages || 1); n++) {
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
                if (!scan) lines = pdfRows((await page.getTextContent()).items, view, layout)
                await page.render({ canvasContext: ctx, viewport: view }).promise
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
            rows.push(
                ...lines
                    .filter((r) => !/^[-— ]*第?\s*\d+\s*页(?:\s*共\s*\d+\s*页)?[-— ]*$/.test(r.text.trim()))
                    .map((row) => ({ ...row, page })),
            )
            canvas.width = canvas.height = 1
        }
    } finally {
        await pdf?.destroy()
    }
    return rows
}

export async function prepare(rows, key, chapter, images, pages, paper) {
    const questions = parseQuestions(rows, key, chapter)
    const boxes = regions(questions)
    for (const q of questions) {
        q.images = []
        function figure(value) {
            return value.replace(/【图(\d+)】/g, (token, i) => {
                if (!images[i]) return token
                q.images.push(images[i])
                return ''
            })
        }
        q.text = figure(q.text)
        q.opts = q.opts.map(figure)
        const parts = boxes.get(q)
        q.source.regions = parts
        // 原卷模式保留可搜索的文字和真实选项，练习时用题图展示版面。
        if (paper && parts.length) {
            q.images = []
            for (const part of parts) q.images.push(await cropSource(part.page, part))
            q.paper = true
        }
        if (!q.text && q.images.length) q.text = '请参照附图作答'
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
