import MarkdownIt from 'markdown-it'
import cjk from 'markdown-it-cjk-friendly'
import katex from 'katex'
import { safeHttps } from './updater.js'

// 在 Markdown 的反斜杠转义和强调之前读取公式，代码跨度和围栏仍由原解析器处理。
const pairs = [
    ['$$', '$$', true],
    ['\\[', '\\]', true],
    ['\\(', '\\)', false],
    ['$', '$', false],
]
const environment = /^\\begin\{((?:aligned?|align|equation|gather|cases|[bpvVB]?matrix)\*?)\}/
const bare =
    /^\\(?:(?:[dt]?frac)\{(?:[^{}\n]|\{[^{}\n]*\})*\}\{(?:[^{}\n]|\{[^{}\n]*\})*\}|sqrt(?:\[\d+\])?\{(?:[^{}\n]|\{[^{}\n]*\})*\})/

export function hasMath(text) {
    return /\$|\\[([]|\\(?:[dt]?frac|sqrt|begin)\b/.test(text)
}

// 导入编辑器只有在原文包含排版标记时才额外显示预览，避免重复显示普通文字。
export function hasFormat(text) {
    return (
        hasMath(text) ||
        /\*[^\n*]+\*|_\S+_|~~|\x60|!\[|\]\(|<(?:br|sup|sub|mark|u)\b|^(?:#{1,6} |[->*+] |\d+\. |\s*\|.+\|)/im.test(
            text,
        )
    )
}

// 公式之间可含转义美元符、换行和多行矩阵。保留未配对的定界符及常见价格写法。
function formula(src, pos) {
    if (src[pos] === '\\') {
        const tail = src.slice(pos)
        const env = environment.exec(tail)
        if (env) {
            const end = '\\end{' + env[1] + '}'
            const at = tail.indexOf(end)
            if (at > 0) return { size: at + end.length, cut: 0, display: true }
        }
        const raw = bare.exec(tail)
        if (raw) return { size: raw[0].length, cut: 0, display: false }
    }
    for (const [open, close, display] of pairs) {
        if (!src.startsWith(open, pos)) continue
        const start = pos + open.length
        let end = src.indexOf(close, start)
        while (end > start && src[end - 1] === '\\' && src[end - 2] !== '\\') {
            end = src.indexOf(close, end + close.length)
        }
        if (end <= start) return
        const body = src.slice(start, end)
        if (open === '$' && (body.includes('\n') || (/\d/.test(src[end + 1]) && /\s$/.test(body)))) return
        return { size: end - pos + close.length, cut: open.length, display }
    }
}

// 静默扫描用于解析链接标签，不能在该阶段写入 token。
function studyInline(state, silent) {
    const { src, pos } = state
    const ch = src[pos]
    if (ch === '$' || ch === '\\') {
        const match = formula(src, pos)
        if (!match && ch === '\\' && /[()[\]]/.test(src[pos + 1])) {
            if (!silent) state.pending += src.slice(pos, pos + 2)
            state.pos += 2
            return true
        }
        if (!match || pos + match.size > state.posMax) return false
        if (!silent) {
            const token = state.push('tex', '', 0)
            token.content = src.slice(pos, pos + match.size)
            token.meta = match
        }
        state.pos += match.size
        return true
    }
    // AI 表格内常用换行和上下标。只认无属性的成对标签，不开启 HTML 解析。
    if (ch !== '<' && ch !== '_') return false
    const match = /^(?:<br\s*\/?>|<(sup|sub|mark|u)>([^<\n]+)<\/\1>|_{3,})/i.exec(src.slice(pos))
    if (!match || pos + match[0].length > state.posMax) return false
    if (!silent) {
        const token = state.push('study_tag', '', 0)
        token.tag = match[1]?.toLowerCase() || (ch === '_' ? 'blank' : 'br')
        token.content = match[2] || match[0]
    }
    state.pos += match[0].length
    return true
}

const md = new MarkdownIt({ html: false, breaks: true, linkify: true }).use(cjk)
const escape = md.utils.escapeHtml
md.linkify.set({ fuzzyEmail: false, fuzzyLink: false })
md.validateLink = (url) => Boolean(safeHttps(url))
md.inline.ruler.before('escape', 'study', studyInline)

// 先识别独占一行的公式边界，防止其中的空行、减号、等号被解释成段落或标题。
md.block.ruler.before(
    'fence',
    'displayMath',
    (state, start, end, silent) => {
        const line = (i) => state.src.slice(state.bMarks[i] + state.tShift[i], state.eMarks[i]).trim()
        const open = line(start)
        if (open !== '$$' && open !== '\\[') return false
        const close = open === '$$' ? '$$' : '\\]'
        let i = start + 1
        while (i < end && line(i) !== close) i++
        if (i >= end) return false
        if (silent) return true
        const token = state.push('tex', '', 0)
        token.content = state.getLines(start, i + 1, state.blkIndent, false).trim()
        token.meta = { cut: 2, display: true }
        token.map = [start, i + 1]
        state.line = i + 1
        return true
    },
    { alt: ['paragraph'] },
)

// 题目与 AI 原文只经过禁用 HTML 的 Markdown 解析器，公式只信任 KaTeX 自身的排版。
function typeset(raw, cut, display) {
    const tex = raw.slice(cut, raw.length - cut).trim()
    try {
        const html = katex.renderToString(tex, {
            displayMode: display,
            output: 'htmlAndMathml',
            throwOnError: true,
            trust: false,
            maxSize: 20,
            strict: 'ignore',
        })
        return '<span class="' + (display ? 'mathBlock' : 'mathInline') + '">' + html + '</span>'
    } catch {
        return '<code class="texSource">' + escape(raw) + '</code>'
    }
}

const rules = md.renderer.rules
rules.tex = (tokens, i) => {
    const { content, meta } = tokens[i]
    return typeset(content, meta.cut, meta.display)
}
rules.study_tag = (tokens, i) => {
    const { tag, content } = tokens[i]
    if (tag === 'br') return '<br>'
    if (tag === 'blank') return content
    return '<' + tag + '>' + escape(content) + '</' + tag + '>'
}
rules.image = (tokens, i) =>
    '<span class="imageLabel">[图片 · ' + escape(tokens[i].content || '未加载') + ']</span>'
rules.link_open = (tokens, i, options, env) => {
    if (env.static) return '<span>'
    const href = escape(tokens[i].attrGet('href'))
    return '<a href="' + href + '" rel="noopener noreferrer" target="_blank">'
}
rules.link_close = (tokens, i, options, env) => (env.static ? '</span>' : '</a>')
rules.table_open = () => '<div class="tableScroll"><table>'
rules.table_close = () => '</table></div>'
rules.fence = (tokens, i) => {
    const { info, content } = tokens[i]
    const lang = info.trim().split(/\s+/)[0]
    if (/^(math|latex|katex|tex)$/i.test(lang)) return typeset(content, 0, true)
    const label = lang ? '<span class="codeLang">' + escape(lang) + '</span>' : ''
    return '<pre>' + label + '<code>' + escape(content) + '</code></pre>'
}

// 单题与选项保留开头的题号、填空线和原文换行。长篇讲解、笔记按文档排版。
export function formatText(text, document, passive) {
    const env = { static: passive }
    const blocks = document || /^ *(?:\x60{3}|~{3}|\|? *:?-{2,}:? *\|)/m.test(text)
    return (blocks ? md.render(text, env) : md.renderInline(text, env)).trimEnd()
}
