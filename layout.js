// 用页面实际坐标而不是 PDF 内容流的绘制顺序阅读。OCR 的行框也走相同的分栏逻辑。
const startsQuestion = /^(?:第\s*\d+\s*题|[（(【]\d+[）)】]|\d+\s*[.．、)）])/

function joinParts(parts) {
    let text = '',
        end = 0
    for (const part of parts) {
        if (text && part.x - end > 0.003 && !text.endsWith(' ')) text += ' '
        text += part.text
        end = part.end
    }
    return text
}

// 题号和选项字母所在行是基线。分子、积分上限等可能比题号还高，
// 只吸收同栏紧邻的数学碎行，不跨过中文正文、答案或其他题号。
function pdfBands(rows, stem) {
    const anchors = []
    for (const row of rows) {
        row.parts.sort((a, b) => a.x - b.x)
        const first = row.parts[0]
        row.display = (stem && /^d[a-z]\s*=\s*。?$/.test(joinParts(row.parts))) || /^d[a-z][.。]?$/.test(joinParts(row.parts))
        if ((stem && /^[\u4e00-\u9fff]/.test(first.text)) || row.display || startsQuestion.test(first.text) || /^[A-H][.．、:：]/.test(first.text)) {
            row.base = first.base
            row.height = first.bottom - first.y
            anchors.push(row)
        }
    }
    let i = 0
    for (const row of rows) {
        if (row.base != null || row.parts.some((p) => /[\u4e00-\u9fff\uf8f1-\uf8f3]/.test(p.text))) continue
        const first = row.parts[0]
        while (i < anchors.length && anchors[i].base < first.base) i++
        const distance = (a) => Math.abs(a.base - first.base)
        const near =
            anchors[i]?.display && /^[∫∮]$/.test(first.text)
                ? anchors[i]
                : anchors.slice(Math.max(0, i - 1), i + 1).sort((a, b) => distance(a) - distance(b))[0]
        // 大号积分符和伸缩括号的字形起点可高出正文约 1.4 个字高。
        if (!near || (!near.display && first.x <= near.parts[0].x)) continue
        const reach = /^[∫∮()]$/.test(first.text) ? 1.5 : 1
        if (distance(near) > reach * near.height) continue
        near.parts.push(...row.parts)
        // TeX 的大积分符和伸缩括号从字形原点向下绘制。
        const top = row.parts.map((p) => (/^[∫∮()]$/.test(p.text) ? p.base : p.y))
        near.y = Math.min(near.y, ...top)
        near.bottom = Math.max(near.bottom, row.bottom)
        row.merged = true
    }
    return rows.filter((row) => !row.merged)
}

// 只在同一个基线空隙中组合分子和分母，横排的 A/B/C/D 各自独立。
// 文字供检索和编辑，复杂公式的精确排版由原题图保留。
function stackText(parts, row) {
    const small = (p) => p.bottom - p.y < row.height * 0.85
    if (parts[0].text === '√' && parts.length > 1 && small(parts[1]))
        return '\\sqrt[' + joinParts(parts.slice(1)) + ']'
    if (parts.every(small)) {
        const raised = parts.slice().sort((a, b) => a.base - b.base)
        if (
            raised.length === 2 &&
            raised[0].x < raised[1].end &&
            raised[1].x < raised[0].end &&
            raised[1].base - raised[0].base > row.height / 4
        )
            return '^{\\frac{' + raised[0].text + '}{' + raised[1].text + '}}'
        return (parts[0].base < row.base ? '^{' : '_{') + joinParts(parts) + '}'
    }
    // 积分限用小字号排在积分符右侧，不能和相邻分式共用分母。
    let start = 0
    if (/^[∫∮]$/.test(parts[0].text)) {
        start = 1
        while (start < parts.length && small(parts[start])) start++
    }
    const limits = parts.slice(1, start)
    const high = joinParts(limits.filter((p) => p.base < row.base))
    const low = joinParts(limits.filter((p) => p.base >= row.base))
    const prefix = start ? parts[0].text + (low && '_{' + low + '}') + (high && '^{' + high + '}') : ''
    const body = parts.slice(start)
    const upper = body.filter((p) => p.base < row.base)
    const lower = body.filter((p) => p.base >= row.base)
    if (!upper.length || !lower.length) return prefix + joinParts(body)
    const wrapped =
        upper[0].text === '(' && upper.at(-1).text === ')' && upper[0].base < row.base - row.height
    const numerator = wrapped ? upper.slice(1, -1) : upper
    const fraction = '\\dfrac{' + scriptText(numerator) + '}{' + scriptText(lower) + '}'
    return prefix + (wrapped ? '\\left(' + fraction + '\\right)' : fraction)
}

// 分式内部的指数相对于各自的分子、分母判断。
function scriptText(parts) {
    const height = Math.max(...parts.map((p) => p.bottom - p.y))
    const runs = []
    for (const part of parts) {
        const small = part.bottom - part.y < height * 0.85
        if (small && runs.at(-1)?.small) runs.at(-1).text += part.text
        else runs.push({ ...part, small })
    }
    return joinParts(runs.map((p) => (p.small ? { ...p, text: '^{' + p.text + '}' } : p)))
}

function lineText(row) {
    row.parts.sort((a, b) => a.x - b.x)
    if (row.base == null) return joinParts(row.parts)
    const line = []
    let stack = []
    function flush() {
        if (!stack.length) return
        line.push({ x: stack[0].x, end: stack.at(-1).end, text: stackText(stack, row) })
        stack = []
    }
    for (const part of row.parts) {
        const offset = Math.abs(part.base - row.base)
        const height = part.bottom - part.y
        const shifted = offset > row.height / 4 || (offset > height / 12 && height < row.height * 0.85)
        if (shifted && !/[\u4e00-\u9fff]/.test(part.text)) stack.push(part)
        else {
            flush()
            // 填空横线是绘制的路径。记录句号前大于三个字宽的间隔，交给填空题处理。
            if (part.text === '。' && part.x - line.at(-1)?.end > 3 * (part.end - part.x)) row.blank = true
            line.push(part)
        }
    }
    flush()
    return joinParts(line)
}

export function readingOrder(fragments, layout, stem) {
    const items = fragments.filter((v) => v.text.trim())
    // PDF 浮点坐标可能略小于正中线，使用同一条边界进行排序和裁剪。
    const split = 0.5 - 1e-5
    // 单栏试卷的一行经常被 PDF 拆成多个文字片段，其中一些片段会跨过页面中线。
    // 这种连续正文跨线时不能再按左右两栏切开，否则同一行会被分到两栏后互相错位。
    // 通栏标题通常很宽，宽度超过 0.35 的片段不参与这个判断。
    const bodyCrossesCenter = items.some((v) => v.x < split && v.end > 0.5 + 0.04 && v.end - v.x < 0.35)
    const left = items.filter((v) => v.x < split)
    const right = items.filter((v) => v.x >= split)
    const starts = (column) => column.filter((v) => startsQuestion.test(v.text.trim()))
    const two =
        layout === 2 ||
        (layout === 0 &&
            !bodyCrossesCenter &&
            starts(left).length > 0 &&
            starts(right).some((v) => v.x < 0.67) &&
            !left.some((v) => v.end > 0.53 && startsQuestion.test(v.text)))
    return (two ? [left, right] : [items]).flatMap((column, index) => {
        const rows = []
        for (const part of column.sort((a, b) => a.y - b.y)) {
            let row = rows.at(-1)
            if (!row || Math.abs(row.y - part.y) > 0.52 * Math.max(row.height, part.bottom - part.y)) {
                row = { y: part.y, height: part.bottom - part.y, parts: [], bottom: part.bottom }
                rows.push(row)
            }
            row.parts.push(part)
            row.bottom = Math.max(row.bottom, part.bottom)
        }
        const lines = column[0]?.base != null ? pdfBands(rows, stem) : rows
        return lines.map((row, i) => ({
            text: lineText(row),
            blank: row.blank,
            nextY: lines[i + 1]?.y,
            y: row.y,
            bottom: row.bottom,
            left: two && index ? 0.49 : 0,
            width: two ? (index ? 0.51 : 0.5) : 1,
        }))
    })
}
export function pdfParts(items, view) {
    return items
        .filter((v) => v.str)
        .map((part) => {
            const [x, y] = view.convertToViewportPoint(part.transform[4], part.transform[5])
            const h = part.height * view.scale
            return {
                text: part.str,
                base: y / view.height,
                x: x / view.width,
                end: (x + part.width * view.scale) / view.width,
                y: (y - h * 0.88) / view.height,
                bottom: (y + h * 0.22) / view.height,
            }
        })
}

export function pdfRows(items, view, layout) {
    return readingOrder(pdfParts(items, view), layout)
}

// 一题可跨栏或跨页。下题题号或行首答案标记限定题图下界，给公式、插图留空间。
export function regions(questions) {
    const result = new Map()
    for (const [i, q] of questions.entries()) {
        const parts = []
        const rows = q.source.rows
        for (const [j, row] of rows.entries()) {
            if (!row.page) continue
            if (j && /^(?:[【\[(]?(?:(?:参考|正确|标准)?答案|解析|答)[】\]):：]|参考答案$)/.test(row.text))
                break
            const last = parts.at(-1)
            if (!last || last.page !== row.page || last.x !== row.left) {
                parts.push({
                    page: row.page,
                    x: row.left,
                    y: Math.max(0, row.y - 0.005),
                    w: row.width,
                    bottom: row.bottom,
                })
            } else last.bottom = row.bottom
        }
        const last = parts.at(-1)
        const next = questions[i + 1]?.source.rows[0]
        if (
            last &&
            next &&
            rows.at(-1).bottom === last.bottom &&
            next.page === last.page &&
            next.left === last.x &&
            next.y > last.bottom
        ) {
            // 题型标题在解析时被消耗，不能把标题和分值裁进上一题。
            const edge = Math.min(next.y, rows.at(-1).nextY ?? next.y)
            last.bottom = Math.max(last.bottom, edge - 0.009)
        }
        result.set(
            q,
            parts.map((p) => ({ ...p, h: Math.min(1, p.bottom + 0.004) - p.y })),
        )
    }
    return result
}

export async function cropSource(page, box) {
    const img = new Image()
    img.src = page.src
    await img.decode()
    const out = document.createElement('canvas')
    out.width = Math.round(img.naturalWidth * box.w)
    out.height = Math.round(img.naturalHeight * box.h)
    out.getContext('2d').drawImage(img, -box.x * img.naturalWidth, -box.y * img.naturalHeight)
    return out.toDataURL('image/jpeg', 0.94)
}
