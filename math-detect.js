// PDF 的文字层无法可靠还原分式、上下标和积分上下限。
// 公式题需要交给支持图片输入的模型；带电路图/插图的题则保留原卷截图。
export function hasFormula(text) {
    return /[=<>≤≥≠≈±×÷−+\/√∫∮∑∏∞∂∇^_$α-ωΑ-Ω]/.test(text)
}

export function hasFigure(text) {
    return /图\s*(?:\d+|[一二三四五六七八九十]+|[A-Za-z])|如图|见图|电路图|波形图/.test(text)
}

// 只有 PDF/图片页产生的题目才需要这条路径，Word 的 OMML 已经直接转成 LaTeX。
export function formulaOnly(q) {
    if (q.latex || !q.source?.rows?.some((row) => row.page)) return false
    const text = [q.source?.raw || '', q.text, ...(q.opts || []), q.why || ''].join('\n')
    return hasFormula(text) && !hasFigure(text)
}
