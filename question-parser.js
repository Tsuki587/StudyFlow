import { pdfMath } from './math-detect.js'

// 题型顺序与已有题库一致，旧题库的索引不能调整。
const names = [
    '单项选择题|单项选择|单选题|单选|选择题',
    '多项选择题|多项选择|多选题|多选|不定项选择题',
    '判断正误题|判断题|判断正误|是非题|判断',
    '填空题|填空',
    '简答题|问答题|论述题|简答',
    '计算分析题|计算题',
    '名词解释题|名词解释',
    '材料分析题|案例分析题|材料题',
    '综合应用题|综合题|应用题',
]
const typeNames = names.flatMap((group, i) => group.split('|').map((name) => [name, i]))
const typeIndex = new Map(typeNames)
const labels = [...typeIndex.keys()].sort((a, b) => b.length - a.length).join('|')
const header = new RegExp(
    '^(?:第?[一二三四五六七八九十百0-9]+(?:大题|部分)?[、.．:：)\\s]+)?[【[(]?(' + labels + ')[】\\])]?(.*)$',
)
const inlineType = new RegExp('^(?:[【[(](' + labels + ')[】\\])]|(' + labels + ')[：:])\\s*')
const number =
    /^(?:第\s*(\d+)\s*题[.:、：]?|[【\[(](\d+)[】\])][.、]?|(\d+)\s*(?:[、):：]|[.。](?!\d)|(?=\s+(?!分(?:[）)]|$))[\u4e00-\u9fff])))\s*/
const solution =
    /(?:[【\[(]\s*(?:正确答案|参考答案|标准答案|正确选项|答案|答)\s*[】\])]\s*[:：]?|(?:正确答案|参考答案|标准答案|正确选项|答案)\s*[:：]|(?:^|[\s\n])答\s*[:：]|(?:^|\n)(?:参考答案|正确答案|答案)\s*[:：]?(?=\s|[A-H√×]|$))\s*/
const explanation =
    /(?:[【\[(]\s*(?:答案解析|试题解析|解析|解题思路|分析|详解)\s*[】\])]\s*[:：]?|(?:答案解析|试题解析|解析|解题思路|分析|详解)\s*[:：]|(?:^|\n)解析(?=\s))\s*/
const keyHeading =
    /^[【\[]?(?:参考答案(?:及解析|与解析)?|标准答案|答案汇总|答案与解析|答案及解析|答案解析|答案)[】\]]?\s*[:：]?\s*$/
const option = /[（(【\[]\s*([A-Ha-h])\s*[)）】\]]|([A-Ha-h])\s*[.．、:：)）]|(?:^|\s)([A-H])(?=[ \t]+\S)/g
const yes = /^(?:正确|对|是|真|√|✓|✔|T|TRUE)$/i
const no = /^(?:错误|错|否|假|×|✗|✘|X|F|FALSE)$/i

function normalize(text) {
    return text
        .replace(/[Ⓐ-Ⓗⓐ-ⓗ]/g, c => '(' + String.fromCharCode(65 + c.charCodeAt(0) - (c >= 'ⓐ' ? 9424 : 9398)) + ')')
        .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
        .replace(/[（]/g, '(')
        .replace(/[）]/g, ')')
        .replace(/［/g, '[')
        .replace(/］/g, ']')
        .replace(/．/g, '.')
        .replace(/[\u200b\ufeff\uf0a7\uf0b7]/g, '')
        .replace(/^[•▪◦●○■□➢➤]\s*/, '')
        .replace(/[ \u00a0\u3000\t]+/g, ' ')
        .trim()
}

// PDF 试卷常在左边缘把“得分/阅卷人/学院”等栏目标签和题目拼进同一行；
// 只在这些标签后面跟着空格时去掉，避免改动题干里正常出现的“学院”。
function cleanMargin(line) {
    let out = line
    for (;;) {
        const next = out.replace(
            /^(?:姓名|考号|专业|学院|班级|学号|得分|阅卷人|阅卷|装订线|密封线|座位号|考场|总分|统分签字)\s+/,
            '',
        )
        if (next === out) return out
        out = next
    }
}

// 这些行是试卷版式而不是题目内容。单字“人/线/分”来自扫描或 PDF 把“阅卷人/装订线/得分”拆开的情况。
const pageArtifact =
    /^(?:姓名|考号|专业|学院|班级|学号|得分|阅卷人|阅卷|装订线|密封线|座位号|考场|总分|统分签字|人|线|分|第?\s*\d+\s*页(?:\s*[\/／]?\s*共\s*\d+\s*页)?)$/
const pageLine = /^[…\.·\s\-—装订密封线]+$/

function heading(line) {
    const match = line.match(header)
    if (match) {
        const tail = match[2].trim()
        if (number.test(line) && (tail.startsWith(':') || tail.startsWith('：') || /^\([对错√×A-H]\)/.test(tail)))
            return null
        if (tail && !/^(?:[(:：，,、。]|共|每题|每小题|本题|本大题|\d+\s*题)/.test(tail)) return null
        return typeIndex.get(match[1])
    }
    // “四、推导、计算问答题（共5小题）”这类复合标题不是某个固定别名。
    // 只在带中文大序号的行里查找题型名，并继续要求标题后的内容像分数说明。
    const composite = line.match(/^第?[一二三四五六七八九十百]+(?:大题|部分)?[、.．:：)\s]+([^（(：:。]{1,24})/)
    if (!composite) return null
    const label = composite[1]
    let name = ''
    for (const candidate of typeIndex.keys()) {
        if (candidate.length > name.length && label.includes(candidate)) name = candidate
    }
    if (!name) return null
    const tail = line.slice(composite[0].length).trim()
    if (tail && !/^(?:[(:：，,、。]|共|每题|每小题|本题|本大题|\d+\s*题)/.test(tail)) return null
    return typeIndex.get(name)
}

function fields(value) {
    value = value.replace(/(?:^|\n)我的答案[：:].*?(?=正确答案|\n|$)/g, '\n')
    const trim = (s) => s.replace(/^[:：]\s*/, '').trim()
    const answer = solution.exec(value)
    const why = explanation.exec(value)
    const marks = [
        answer && { kind: 'answer', match: answer },
        why && { kind: 'why', match: why },
    ]
        .filter(Boolean)
        .sort((a, b) => a.match.index - b.match.index)
    if (!marks.length) return { question: value.trim(), answer: '', why: '' }
    const first = marks[0]
    const second = marks[1]
    const question = value.slice(0, first.match.index).trim()
    if (!second) {
        const rest = trim(value.slice(first.match.index + first.match[0].length))
        return first.kind === 'answer'
            ? { question, answer: rest, why: '' }
            : { question, answer: '', why: rest }
    }
    const between = trim(value.slice(first.match.index + first.match[0].length, second.match.index))
    const rest = trim(value.slice(second.match.index + second.match[0].length))
    return first.kind === 'answer'
        ? { question, answer: between, why: rest }
        : { question, answer: rest, why: between }
}

function filledOption(text, opts) {
    for (const match of text.matchAll(/\(([^()]{1,120})\)/g)) {
        const inside = match[1].trim()
        if (!inside) continue
        const whole = opts.findIndex((option) => option && compact(option) === compact(inside))
        let picked = whole >= 0 ? [whole] : []
        if (!picked.length) {
            const parts = inside
                .split(/[、,，;；和及]/)
                .map((value) => value.trim())
                .filter(Boolean)
            if (parts.length > 1) {
                const indices = parts.map((part) =>
                    opts.findIndex((option) => option && compact(option) === compact(part)),
                )
                if (indices.every((index) => index >= 0) && new Set(indices).size === indices.length) picked = indices
            }
        }
        if (!picked.length) continue
        const letters = picked
            .map((index) => String.fromCharCode(65 + index))
            .sort()
            .join('')
        return {
            text: text.slice(0, match.index) + '（　）' + text.slice(match.index + match[0].length),
            answer: letters,
        }
    }
    return null
}

export function splitOptions(value) {
    const tokens = []
    for (const match of value.matchAll(option)) {
        const letter = (match[1] || match[2] || match[3]).toUpperCase()
        const index = letter.charCodeAt(0) - 65
        if (match[3] && index > 0 && !tokens.length) continue
        if (match[2] && index > 0 && !tokens.length) continue
        if (match[2] && index === 0 && !tokens.length) {
            // 题干里的「A、B、C」「a、b」是列举，不是选项起点。
            const prev = value[match.index - 1]
            if (prev && !/[\s。；;，,：:？?）)\]】]/.test(prev)) continue
        }
        if (index === 0) {
            // 先看有无真正的 A 选项，避免把题干里的 (A) 当选项。
            if (tokens.length < 2) tokens.length = 0
            else continue
        } else if (tokens.length && index <= tokens.at(-1).index) continue
        const prev = value[match.index - 1]
        if (match[2] && prev && /[A-Za-z]/.test(prev)) continue
        tokens.push({ index, at: match.index, after: match.index + match[0].length })
    }
    if (tokens.length < 2) return { text: value, opts: [] }
    const opts = Array(tokens.at(-1).index + 1).fill('')
    for (const [i, t] of tokens.entries()) {
        opts[t.index] = value
            .slice(t.after, tokens[i + 1]?.at)
            .trim()
            .replace(/\s*\n\s*/g, ' ')
    }
    return { text: value.slice(0, tokens[0].at).trim(), opts }
}

function compact(value) {
    return value.toUpperCase().replace(/[\s,，、;；。()【】\[\]和及]/g, '')
}

// 先取出选项上方的方括号答案，避免 [A] 自己成为 A 选项。
const choiceKey = /[【\[]\s*([A-H](?:[、,， ]*[A-H])*)\s*[】\]]\s*[。. ]*$/i
const firstOption = /^(?:\(A\)|\[A\]|【A】|A[.、:：)])/i
const picture = /^【图\d+】$/

// 有的教师卷没写“解”，但题干已经列完小问，解答从 (1) 重新编号并带评分点。
function examFields(block) {
    const { lines, hint } = block
    let value = lines.join('\n')
    if (hint === 5 || hint === 4) {
        const explicit = lines.findIndex((line, i) => i > 0 && /^解\s*[:：]/.test(line))
        const restart = lines.findIndex((line, i) => i > 0 && /^\(1\)/.test(line))
        let cut = explicit
        if (cut < 0 && restart > 0 && /\(1\)/.test(lines[0]) &&
            lines.slice(restart).some(line => /\d+\s*分\)?$/.test(line))) cut = restart
        if (cut > 0) value = lines.slice(0, cut).join('\n') + '\n答案：' +
            lines.slice(cut).join('\n').replace(/^解\s*[:：]\s*/, '')
    }
    // 教师卷常把答案标注放在题目与 A 项之间，先分离短答案，避免后续选项被当作答案正文。
    let early = ''
    if (hint == null || hint < 2) {
        const mark = solution.exec(value)
        if (mark) {
            const rest = value.slice(mark.index + mark[0].length)
            const match = /^([A-H](?:[、,， ]*[A-H])*)[。.]?\s+(?=\(A\)|A[.、:：)]|\[A\]|【A】)/i.exec(rest)
            if (match && splitOptions(rest.slice(match[0].length)).opts.length >= 2) {
                early = match[1]
                value = value.slice(0, mark.index) + '\n' + rest.slice(match[0].length)
            }
        }
    }
    const result = fields(value)
    if (early) result.answer ||= early
    if (hint === 3) {
        const key = result.question.match(/【(?!图\d+】|公式】)([^【】]+)】[。. ]*$/)
        if (key && /_{2,}|[。.]\s*$/.test(result.question.slice(0, key.index))) {
            result.answer ||= key[1].trim()
            result.question = result.question.slice(0, key.index).trim()
        }
    } else if (hint == null || hint < 2) {
        const parts = result.question.replace(/([】\]])[ \t]*(?=\(A\)|A[.、:：)]|\[A\]|【A】)/gi, '$1\n').split('\n')
        const index = parts.findIndex((line, i) => choiceKey.test(line) && firstOption.test(parts[i + 1]))
        if (index >= 0 && splitOptions(parts.slice(index + 1).join('\n')).opts.length >= 2) {
            const key = choiceKey.exec(parts[index])
            result.answer ||= key[1]
            parts[index] = parts[index].slice(0, key.index).trimEnd() + '（　）'
            result.question = parts.join('\n')
        }
    }
    return result
}

function asQuestion(block, reference, chapter) {
    const { rows, num, hint } = block
    const raw = rows.map((r) => r.original || r.text).join('\n')
    const body = examFields(block)
    const key = fields(reference || '')
    let answer = body.answer || key.answer || key.question
    let why = body.why || key.why
    let { text, opts } = hint >= 3 ? { text: body.question, opts: [] } : splitOptions(body.question)
    const marked = text.match(/\(\s*([A-H](?:[、,， ]*[A-H])*|对|错|√|×|正确|错误)\s*\)/i)
    if (marked && (opts.length || hint === 2 || yes.test(marked[1]) || no.test(marked[1]))) {
        answer = answer || marked[1]
        text = text.replace(marked[0], '（　）')
    }
    const filled = opts.length ? filledOption(text, opts) : null
    if (filled) {
        answer = answer || filled.answer
        text = filled.text
    }
    let type = hint
    const flag = compact(answer)
    const judgeOptions =
        opts.length === 2 &&
        ((yes.test(opts[0]) && no.test(opts[1])) || (no.test(opts[0]) && yes.test(opts[1])))
    if (type == null) {
        if (judgeOptions || (!opts.length && (yes.test(flag) || no.test(flag)))) type = 2
        else if (opts.length) type = /^[A-H]{2,}$/.test(flag) ? 1 : 0
        else if (/_{2,}|＿{2,}|\(\s*\)/.test(text)) type = 3
        else type = 4
    }
    if (hint === 0 && block.generic && /^[A-H]{2,}$/.test(flag)) type = 1
    if (type === 2) {
        if (yes.test(flag) || no.test(flag)) answer = yes.test(flag) ? 'A' : 'B'
        else if (judgeOptions && no.test(opts[0]) && /^[AB]$/.test(flag)) answer = flag === 'A' ? 'B' : 'A'
        else answer = flag
        opts = ['正确', '错误']
    } else if (type < 2) {
        const exact = opts.findIndex((o) => o && o === answer)
        const letters = answer.match(
            /^\s*[\[【(]?\s*([A-H](?:[\s、,，;；和及]*[A-H])*)\s*[\]】)]?(?:[。.，,：:；;\s]+([\s\S]+)|[。.]?)$/i,
        )
        if (letters) {
            answer = [...new Set(compact(letters[1]))].sort().join('')
            if (!why && letters[2]) why = letters[2].trim()
        } else if (exact >= 0) answer = String.fromCharCode(65 + exact)
        if (hint == null && /^[A-H]{2,}$/.test(answer)) type = 1
    }
    if (rows.some((r) => r.page && !r.ocr)) {
        text = pdfMath(text)
        if (type === 3 && rows.some((row) => row.blank)) text = text.replace(/\s*。$/, ' ______ 。')
        opts = opts.map(pdfMath)
        if (type >= 3) answer = pdfMath(answer)
        why = pdfMath(why)
    }
    return { chapter, type, text, opts, answer, why, source: { raw, num, rows, reference, hint } }
}

// 逐行收集，保留原页坐标给左右对照和裁剪。题型标题只影响后续题目。
function blocksOf(rows) {
    const blocks = []
    let hint = null,
        block = null,
        generic = false
    const numbered = rows.some((r) => number.test(r.text) && heading(r.text) === null)
    for (const [i, row] of rows.entries()) {
        const section = heading(row.text)
        if (section !== null) {
            hint = section
            generic = /(?:^|[一二三四五六七八九十、.\s])选择题/.test(row.text)
            block = null
            continue
        }
        let line = row.text
        // 旧 Word 的自动题号可能不在文本流中。前题已有选项且新题带独立答案和 A 项才补号。
        if (block && (hint === 0 || hint === 1) && !number.test(line) &&
            choiceKey.test(line) && firstOption.test(rows[i + 1]?.text) && block.lines.some(v => firstOption.test(v))) {
            line = (block.num + 1) + '. ' + line
        }
        const match = line.match(number)
        // 填空题的多个空可能按 (1)(2) 分段落书写答案；上一题答案已以 (1) 开头时，
        // 后续 (2) 是同一题的空位，不是新题，不能拆走它的答案。
        const numberedBlanks = block?.lines.some((value) => solution.test(value) && /\(\s*1\s*\)/.test(value))
        const numberedAnswer = block?.lines.some(
            (value) => /^\s*1\s*[:：]/.test(value) || (solution.test(value) && /1\s*[:：]/.test(value)),
        )
        const colonSubitem =
            match?.[3] &&
            /[:：]/.test(match[0]) &&
            block &&
            !block.parenthesized &&
            block.hint >= 4 &&
            numberedAnswer &&
            Number(match[3]) > 1
        const subitem =
            (match?.[2] &&
                block &&
                !block.parenthesized &&
                (block.hint >= 4 ||
                    (block.hint === 3 && (/[：:]$/.test(block.lines[0]) || numberedBlanks)))) ||
            colonSubitem
        if (match && !subitem) line = line.slice(match[0].length)
        const tag = line.match(inlineType)
        if (tag) line = line.slice(tag[0].length)
        const taggedNumber = tag && !match && line.match(number)
        if (taggedNumber) line = line.slice(taggedNumber[0].length)
        const explicit = taggedNumber || match
        if (
            (match && !subitem) ||
            tag ||
            (!numbered &&
                (!block ||
                    (block.lines.some((v) => solution.test(v)) &&
                        !explanation.test(line) &&
                        !solution.test(line) &&
                        /[?？]$/.test(line))))
        ) {
            // 旧版 Word 浮动题图常锚定在题号之前，不能算作上一题最后一个选项。
            const prefix = []
            if (block && row.legacy && /图/.test(line)) {
                while (picture.test(block.lines.at(-1))) {
                    prefix.unshift(block.rows.pop())
                    block.lines.pop()
                }
            }
            block = {
                generic,
                parenthesized: !!match?.[2],
                num:
                    explicit && !subitem
                        ? Number(explicit[1] || explicit[2] || explicit[3])
                        : blocks.length + 1,
                hint: tag ? typeIndex.get(tag[1] || tag[2]) : hint,
                lines: prefix.map(r => r.text),
                rows: prefix,
            }
            blocks.push(block)
        }
        if (!block) continue
        block.rows.push(row)
        // 填空卷中的连续空格在普通文本归一化后会消失，保留作答位置。
        if (block.hint === 3) {
            const blanks = row.original
                .replace(/_[ \u3000]{3,}_+/g, '________')
                .replace(/(?<=\S)[ \u3000]{4,}(?=[，。；、.级条(（])/g, '________')
            if (blanks !== row.original) line = normalize(blanks).slice(row.text.length - line.length)
        }
        block.lines.push(line)
    }
    return blocks
}

// 答案索引按题型与原始题号建立，遇到重复项保留歧义，不使用后出现的记录覆盖。
function answerIndex(text) {
    const entries = []
    let hint = null,
        current,
        columns = []
    function add(num, value) {
        current = { hint, num: Number(num), value }
        entries.push(current)
    }
    for (let line of text
        .split(/\r?\n/)
        .map((value) => cleanMargin(normalize(value)))
        .filter((value) => value && !pageArtifact.test(value) && !pageLine.test(value))) {
        if (keyHeading.test(line)) continue
        const section = heading(line)
        if (section !== null) {
            hint = section
            current = null
            columns = []
            line = line.replace(/^.*?[:：]\s*(?=\d)/, '')
            if (heading(line) !== null) continue
        }
        const table = line.match(/^(?:题号|序号)\s*[:：]?\s*([\d\s]+)$/)
        if (table) {
            columns = table[1].trim().split(/\s+/)
            current = null
            continue
        }
        if (columns.length) {
            const cells = line.replace(/^(?:参考)?答案\s*[:：]?\s*/, '').split(/\s+/)
            if (cells.length === columns.length) columns.forEach((n, i) => add(n, cells[i]))
            columns = []
            continue
        }
        const range = line.match(/^(\d+)\s*[-~—–至]\s*(\d+)\s*[:：.、]?\s*([A-H√×对错TF\s,，、]+)$/i)
        if (range) {
            const count = Number(range[2]) - Number(range[1]) + 1
            let values = range[3].split(/[\s,，、]+/)
            if (values.length === 1) values = Array.from(values[0])
            if (count === values.length) values.forEach((v, i) => add(Number(range[1]) + i, v))
            continue
        }
        if (!explanation.test(line)) line = line.replace(/^(?:参考)?答案\s*[:：]\s*(?=\d)/, '')
        const matches = [
            ...line.matchAll(
                /(?:^|[\s,，;；、]|(?<=[A-H√×]))(?:第(\d+)题|[【(](\d+)[】)]|(\d+)\s*(?:[、:：)]|[.。](?!\d)|(?=\s*[A-H√×])))[ \t]*/gi,
            ),
        ]
        if (matches.length) {
            for (const [i, m] of matches.entries()) {
                add(m[1] || m[2] || m[3], line.slice(m.index + m[0].length, matches[i + 1]?.index).trim())
            }
        } else if (current) current.value += '\n' + line
    }
    return entries
}

export function parseQuestions(input, key = '', chapter = '导入练习') {
    const rows = (typeof input === 'string' ? input.split(/\r\n?|\n/).map((text) => ({ text })) : input)
        .flatMap((row) => {
            // 带有独立题型标签的同一行先切开，不能用小数点或年份猜测题界。
            const parts = row.text.split(/(?<=\S)[ \t]+(?=\d+[.、．]\s*[【\[][^】\]]{1,8}题[】\]])/)
            return parts.map((original) => {
                const clean = cleanMargin(original)
                return { ...row, original: clean, text: normalize(clean) }
            })
        })
        .filter((row) => row.text && !pageArtifact.test(row.text) && !pageLine.test(row.text))
    const start = rows.findIndex(
        (r, i) =>
            (keyHeading.test(r.text) &&
                (/(?:汇总|与解析|及解析)/.test(r.text) ||
                    number.test(rows[i + 1]?.text || '') ||
                    heading(rows[i + 1]?.text || '') !== null ||
                    /^(?:题号|序号|\d+\s*[-~—–至])/.test(rows[i + 1]?.text || ''))) ||
            /^(?:参考答案|答案汇总|答案与解析|答案)\s*[:：]\s*\d+[、.](?!\d)/.test(r.text),
    )
    const blocks = blocksOf(start < 0 ? rows : rows.slice(0, start))
    const byNumber = (items) => {
        const index = new Map()
        for (const item of items) {
            if (!index.has(item.num)) index.set(item.num, [])
            index.get(item.num).push(item)
        }
        return index
    }
    const questions = byNumber(blocks)
    const embedded = byNumber(
        answerIndex(
            start < 0
                ? ''
                : rows
                      .slice(start)
                      .map((r) => r.text)
                      .join('\n'),
        ),
    )
    const external = byNumber(answerIndex(key))
    return blocks.map((block) => {
        const candidates = (entries) =>
            (entries.get(block.num) || []).filter(
                (v) => v.hint === null || block.hint === null || v.hint === block.hint,
            )
        let values = candidates(embedded)
        if (!values.length) values = candidates(external)
        const unique =
            values.length === 1 &&
            questions
                .get(block.num)
                .filter(
                    (other) =>
                        values[0].hint === null || other.hint === null || values[0].hint === other.hint,
                ).length === 1
        const q = asQuestion(block, unique ? values[0].value : '', chapter)
        if (!unique && values.length && !q.answer) q.source.ambiguous = true
        if (unique && q.answer) {
            const supplied = asQuestion(
                {
                    ...block,
                    lines: [q.text, ...q.opts.map((opt, i) => String.fromCharCode(65 + i) + '. ' + opt)],
                },
                values[0].value,
                chapter,
            )
            if (supplied.answer && supplied.answer !== q.answer) q.source.conflict = true
        }
        return q
    })
}

export function matchAnswers(list, text) {
    const entries = answerIndex(text)
    const updated = new Map()
    for (const q of list) {
        const { num } = q.source
        const matches = entries.filter((v) => v.num === num && (v.hint === null || v.hint === q.type))
        const entry = matches[0]
        if (!entry) continue
        if (
            matches.length > 1 ||
            list.some(
                (other) =>
                    other !== q &&
                    other.source.num === num &&
                    (entry.hint === null || entry.hint === other.type),
            )
        ) {
            updated.set(q, { ...q, source: { ambiguous: true } })
            continue
        }
        const value = asQuestion(
            {
                num,
                rows: [],
                lines: [q.text, ...q.opts.map((opt, i) => String.fromCharCode(65 + i) + '. ' + opt)],
                hint: q.source.hint ?? (q.type >= 4 ? q.type : null),
            },
            entry.value,
            q.chapter,
        )
        updated.set(q, {
            type: value.type,
            opts: value.opts,
            answer: value.answer,
            why: value.why,
            source: { reference: entry.value, ambiguous: false },
        })
    }
    return updated
}

export function review(q) {
    if (!q.text.trim() || !q.chapter.trim()) return [2, '缺少题干或章节']
    if (q.type < 3) {
        if (q.opts.length < 2 || q.opts.some((v) => !v.trim())) return [2, '选项不完整']
        if (
            q.answer &&
            ([...q.answer].some((c) => !/[A-Z]/.test(c) || c.charCodeAt(0) - 65 >= q.opts.length) ||
                (q.type !== 1 && q.answer.length !== 1))
        )
            return [2, '答案与选项不符']
    }
    if (q.source?.conflict) return [1, '题内答案和答案表不一致']
    if (q.source?.ambiguous && !q.answer) return [1, '重号答案，需核对']
    if (!q.answer && !q.answerImages?.length) return [1, '缺少答案，可自评']
    if (q.solutionImage) return [1, '请核对题干与解析分界']
    if (q.paper) return [1, '请核对题图边界']
    if (q.ai) return [1, '请核对 AI 结果']
    if (q.type === 1 && q.answer.length === 1) return [1, '多选题仅有一个答案']
    if (q.source?.rows?.some((r) => r.ocr)) return [1, '请核对扫描文字']
    return [0, '结构完整']
}

// 同卷、同题型内交叉核对。提示只影响预览，不按题号猜答案，也不直接删重。
export function inspectImport(list) {
    const groups = new Map()
    const seen = new Map()
    const checks = list.map(review)
    function warn(i, text) {
        if (checks[i][0] === 2) return
        checks[i] = [1, checks[i][0] ? checks[i][1] + ' · ' + text : text]
    }
    list.forEach((q,i) => {
        const key = JSON.stringify([q.chapter,q.type])
        if (!groups.has(key)) groups.set(key,{ counts:new Map(), nums:new Map() })
        const group = groups.get(key)
        const num = Number(q.source?.num)
        if (num > 0) {
            if (group.nums.has(num)) warn(i,'原卷题号重复：' + num)
            if (num > group.last + 1) warn(i,'题号从 ' + group.last + ' 跳至 ' + num)
            group.nums.set(num,i)
            group.last = num
        }
        if (q.type < 2) {
            const count = q.opts.length
            group.counts.set(count,(group.counts.get(count)||0)+1)
            if (new Set(q.opts.map(v => v.trim())).size < count) warn(i,'存在相同选项')
        }
        if (!q.paper && !q.images?.length && q.text.trim()) {
            const content = JSON.stringify([key,q.text.trim(),q.opts])
            if (seen.has(content)) warn(i,'与第 ' + seen.get(content) + ' 题内容相同')
            else seen.set(content,i+1)
        }
    })
    for (const group of groups.values()) {
        const counts = [...group.counts].sort((a,b)=>b[1]-a[1])
        if (counts[0]?.[1] >= 2 && counts[0][1] > (counts[1]?.[1] || 0)) group.expected = counts[0][0]
    }
    list.forEach((q,i) => {
        const count = groups.get(JSON.stringify([q.chapter,q.type])).expected
        if (q.opts.length < count) warn(i,'仅 ' + q.opts.length + ' 项，同类题通常有 ' + count + ' 项')
    })
    return checks
}
