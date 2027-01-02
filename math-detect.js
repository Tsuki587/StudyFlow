// 先切题和选项，再标出 PDF 中的公式，避免把题号、选项字母和中文一起送进 KaTeX。
export function pdfMath(text) {
    if (text.includes('$')) return text
    // TeX 大括号分成顶、中、底三段绘制。将两行方程恢复为同一个数学环境。
    const source = text.replace(
        /\uf8f1\s*\uf8f2([^\n]+)\n\uf8f3([^\n]+)/g,
        '\\begin{cases}$1\\\\$2\\end{cases}',
    )
    return source.replace(/[^\u4e00-\u9fff，。？！：；、（）\n]+/g, (span) => {
        const expr = span.trim()
        if (
            !/\\(?:d?frac|sqrt|begin|arg|bar)|[\^_]\{|[∫∮∑∏∞∂∈′α-ωΑ-Ω]|^[a-zA-Z]\s*=|\b[a-zA-Z]\([a-zA-Z0-9, −+-]+\)|\b(?:sin|cos|ln|Ln|Re|Im)\b/.test(
                expr,
            )
        )
            return span
        const math = expr
            .replace(/∮/g, '\\oint ')
            .replace(/∫/g, '\\int ')
            .replace(/′/g, "'")
            .replace(/(?<!\\)\b(sin|cos|tan|ln|log)\b\s*/g, '\\$1 ')
            .replace(/(?<!\\)\b(Ln|Re|Im)\b/g, '\\operatorname{$1}')
        return span.replace(expr, () => '$' + math + '$')
    })
}

export function hasFormula(text) {
    return /[=<>≤≥≠≈±×÷−+\/√∫∮∑∏∞∂∇^_$α-ωΑ-Ω]/.test(text)
}

export function hasFigure(text) {
    return /图\s*(?:\d+|[一二三四五六七八九十]+|[A-Za-z])|如图|见图|电路图|波形图/.test(text)
}

// 只有 PDF/图片页产生的题目才需要这条路径，Word 的 OMML 已经直接转成 LaTeX。
export function formulaOnly(q) {
    if (q.latex) return false
    // 逐题解析的原文行已由分区器消费，裁剪区域仍指向单独的题干。
    if (q.solutionImage && q.source?.regions?.length) return true
    if (!q.source?.rows?.some((row) => row.page)) return false
    const text = [q.source?.raw || '', q.text, ...(q.opts || []), q.why || ''].join('\n')
    return hasFormula(text) && !hasFigure(text)
}
