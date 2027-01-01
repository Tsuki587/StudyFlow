// 用页面实际坐标而不是 PDF 内容流的绘制顺序阅读。OCR 的行框也走相同的分栏逻辑。
const startsQuestion = /^(?:第\s*\d+\s*题|[（(【]\d+[）)】]|\d+\s*[.．、)）])/
export function readingOrder(fragments, layout) {
    const items = fragments.filter((v) => v.text.trim())
    // PDF 浮点坐标可能略小于正中线，使用同一条边界进行排序和裁剪。
    const split = 0.5 - 1e-5
    // 单栏试卷的一行经常被 PDF 拆成多个文字片段，其中一些片段会跨过页面中线。
    // 这种连续正文跨线时不能再按左右两栏切开，否则同一行会被分到两栏后互相错位。
    // 通栏标题通常很宽，宽度超过 0.35 的片段不参与这个判断。
    const bodyCrossesCenter = items.some(
        (v) => v.x < split && v.end > 0.5 + 0.04 && v.end - v.x < 0.35,
    )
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
        return rows.map((row) => {
            let text = '',
                end = 0
            for (const part of row.parts.sort((a, b) => a.x - b.x)) {
                if (text && part.x - end > 0.003 && !text.endsWith(' ')) text += ' '
                text += part.text
                end = part.end
            }
            return {
                text,
                y: row.y,
                bottom: row.bottom,
                left: two && index ? 0.49 : 0,
                width: two ? (index ? 0.51 : 0.5) : 1,
            }
        })
    })
}
export function pdfRows(items, view, layout) {
    return readingOrder(
        items
            .filter((v) => v.str)
            .map((part) => {
                const [x, y] = view.convertToViewportPoint(part.transform[4], part.transform[5])
                const h = part.height * view.scale
                return {
                    text: part.str,
                    x: x / view.width,
                    end: (x + part.width * view.scale) / view.width,
                    y: (y - h * 0.88) / view.height,
                    bottom: (y + h * 0.22) / view.height,
                }
            }),
        layout,
    )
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
            last.bottom = next.y - 0.009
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
