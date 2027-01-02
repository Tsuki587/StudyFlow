import { readingOrder } from './layout.js'
import { pdfMath } from './math-detect.js'
import { splitOptions } from './question-parser.js'

// 一类讲义把题号和分值独立排成标题，正文下直接接推导，答案只用细框或末尾的「选 X」标出。
const header = /^(\d{1,4})[.、．\s]+.+?\s*(填空题|单选题|选择题|多选题|计算题|简答题)\s*\d+(?:\.\d+)?\s*分$/
const kind = { 填空题: 3, 选择题: 0, 单选题: 0, 多选题: 1, 简答题: 4, 计算题: 5 }
const selected = /(?:故?选(?:择)?|答案[：:为]?)\s*([A-H](?:[、,\s]*[A-H])*)[。.]?\s*$/
const join = (rows) => rows.map((row) => row.text).join('\n')

// 在已渲染的解析区内找成对的等宽横线，必须同时有两条竖边，避免把分式横线当答案。
function rectangles(ctx, top, bottom) {
    const { width } = ctx.canvas
    const height = bottom - top
    const pixels = ctx.getImageData(0, top, width, height).data
    const ink = (x, y) => pixels[4 * (y * width + x)] < 242
    const lines = [],
        boxes = []
    function side(x, y1, y2) {
        let hits = 0
        for (let y = y1; y <= y2; y++) {
            if (ink(x, y) || ink(x - 1, y) || ink(x + 1, y) || ink(x - 2, y) || ink(x + 2, y)) hits++
        }
        return hits > (y2 - y1) * 0.9
    }
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!ink(x, y)) continue
            const left = x
            while (x < width && ink(x, y)) x++
            if (x - left < width * 0.018) continue
            const match = lines.find(
                (line) =>
                    y - line.y > width * 0.018 &&
                    y - line.y < width * 0.16 &&
                    Math.abs(line.left - left) <= 3 &&
                    Math.abs(line.right - x) <= 3 &&
                    side(left, line.y, y) &&
                    side(x - 1, line.y, y),
            )
            if (match) {
                if (!boxes.some((b) => Math.abs(b.x - left) < 4 && Math.abs(b.bottom - y - top) < 4))
                    boxes.push({ x: left, y: top + match.y, right: x, bottom: top + y })
            } else lines.push({ left, right: x, y })
        }
    }
    return boxes
}

function crop(ctx, x, y, w, h) {
    const out = document.createElement('canvas')
    out.width = w
    out.height = h
    out.getContext('2d').drawImage(ctx.canvas, -x, -y)
    return out.toDataURL('image/jpeg', 0.95)
}

// 只把简单数值、分式和指数转成可编辑文字。多行推导、分区间的结果以原框为准。
function shortAnswer(parts, box, width, height) {
    const tokens = parts.filter((p) => {
        // PDF 可能把框外的等号和框内的数字合为一个字串。
        const x = width * (p.text.includes('=') && p.x * width < box.x ? p.end - 0.002 : (p.x + p.end) / 2)
        const y = (height * (p.y + p.bottom)) / 2
        return x > box.x && x < box.right && y > box.y && y < box.bottom && p.text.trim()
    })
    const eq = tokens.findLastIndex((p) => p.text.trim().endsWith('='))
    const rhs = tokens.slice(eq + 1)
    const value = (items) =>
        items
            .map((p) => p.text.trim())
            .join('')
            .split('=')
            .at(-1)
            .trim()
            .replaceAll('−', '-')
    if (!rhs.length || !/^[\w+πθω∞αβγ.-]{1,20}$/.test(value(rhs))) return ''
    const high = Math.min(...rhs.map((p) => p.base))
    const upper = rhs.filter((p) => p.base - high < 0.003)
    const lower = rhs.filter((p) => p.base - high >= 0.003)
    if (!lower.length) return value(rhs)
    if (lower.some((p) => Math.abs(p.base - lower[0].base) > 0.003)) return ''
    if (upper[0].x >= lower.at(-1).end - 0.001) return '$' + value(lower) + '^{' + value(upper) + '}$'
    return '$\\frac{' + value(upper) + '}{' + value(lower) + '}$'
}

// 积分路径下标里的小分式比普通上下标还小，先按重叠的横坐标合并上下两层。
function pathFraction(parts) {
    const integral = parts.find(p => /^[∫∮]$/.test(p.text))
    if (!integral) return parts
    const small = parts.filter(p => p.bottom - p.y < (integral.bottom - integral.y) * 0.6 &&
        p.base > integral.base && /^\d+$/.test(p.text))
    const skip = new Set()
    const merged = new Map()
    for (const top of small) {
        const bottom = small.find(p => p.base > top.base && p.base - top.base < 2 * (top.bottom-top.y) &&
            p.x < top.end && top.x < p.end)
        if (!bottom) continue
        skip.add(bottom)
        merged.set(top, { ...top, text: '\\frac{' + top.text + '}{' + bottom.text + '}' })
    }
    return parts.filter(p => !skip.has(p)).map(p => merged.get(p) || p)
}

export function workedPage(lines, parts, ctx) {
    if (!lines.some((row) => /逐题解析|逐题详解|逐题解答/.test(row.text))) return
    const starts = lines.flatMap((row, i) => {
        const m = header.exec(row.text.trim())
        return m ? [{ i, num: +m[1], type: kind[m[2]] }] : []
    })
    if (!starts.length) return
    const { width, height } = ctx.canvas
    const output = []
    for (const [index, { i, num, type }] of starts.entries()) {
        // 单题无法可靠分区时只回退这一题的原始行，不能拖累整页。
        const fallback = () => output.push(...lines.slice(i, starts[index + 1]?.i ?? lines.length))
        const body = lines
            .slice(i + 1, starts[index + 1]?.i)
            .filter((row) => row.y < 0.94 && !/逐题解析|逐题详解|逐题解答/.test(row.text))
        if (!body.length) {
            fallback()
            continue
        }
        // 题干与解答可各占多行。找左边缘第一处正文字号增大或解答标识，忽略上下标。
        const left = parts.filter(
            (p) => p.base > lines[i].bottom && p.base < body.at(-1).bottom && p.text.trim(),
        )
        const x = Math.min(...left.map((p) => p.x))
        const leads = left.filter((p) => p.x < x + 0.01)
        const first = leads[0]
        if (!first) {
            fallback()
            continue
        }
        const marker = leads.find(
            (p) =>
                p !== first &&
                (/^(?:【?(?:解析|解答|详解|解题思路)】?|解[：:])/.test(p.text) ||
                    (p.bottom - p.y > (first.bottom - first.y) * 1.035 && /[\u4e00-\u9fff]/.test(p.text))),
        )
        const cut = marker
            ? body.findIndex((r) => r.y <= marker.base && r.bottom >= marker.base)
            : type < 2
              ? body.findLastIndex((r) => /(?:^|\s)[A-H][.、．]/.test(r.text)) + 1
              : -1
        if (cut <= 0 || cut >= body.length) {
            fallback()
            continue
        }
        // 分区后只对题干重组上下标和分式，避免解析中的数学行混入题目。
        const glyphs = left.filter(p => p.base < body[cut].y)
        const stem = join(readingOrder(pathFraction(glyphs), 1, true))
        const parsed = type < 2 ? splitOptions(stem) : { text: stem, opts: [] }
        if (type < 2 && parsed.opts.length < 2) {
            fallback()
            continue
        }
        const why = join(body.slice(cut))
        const top = Math.floor((lines[i].bottom + 0.001) * height)
        const split = Math.floor((body[cut].y - 0.003) * height)
        const end = Math.min(height, Math.ceil((body.at(-1).bottom + 0.008) * height))
        if (top >= split || split >= end) {
            fallback()
            continue
        }
        const margin = Math.floor(Math.max(0, x - 0.012) * width)
        const region = {
            x: margin / width,
            y: top / height,
            w: 1 - (2 * margin) / width,
            h: (split - top) / height,
        }
        const boxes = type < 2 ? [] : rectangles(ctx, split, end)
        // 多个分段结果要保留右侧的成立条件。
        const answerImages = boxes.map((b) =>
            crop(
                ctx,
                b.x - 3,
                b.y - 3,
                boxes.length > 1 ? width - margin - b.x + 3 : b.right - b.x + 7,
                b.bottom - b.y + 7,
            ),
        )
        const answer =
            type < 2
                ? selected.exec(why)?.[1].replace(/[、,\s]/g, '') || ''
                : type === 3 && boxes.length === 1
                  ? shortAnswer(parts, boxes[0], width, height)
                  : ''
        const worked = {
            type,
            text: pdfMath(parsed.text.replace(/¯\s*([a-z])/gi, '\\bar{$1}').replace(/\barg z/g, '\\arg z').replace(/=\s*。$/, '= \\underline{\\hspace{2em}}。')),
            opts: parsed.opts.map(pdfMath),
            answer,
            answerImages,
            why: type < 2 ? why.replace(selected, '').trim() : why,
            solutionImage: crop(ctx, margin, split, width - 2 * margin, end - split),
        }
        output.push({
            num,
            region,
            worked,
            text: num + '. ' + stem + '\n答案：' + answer + '\n解析：' + worked.why,
        })
    }
    return output
}
