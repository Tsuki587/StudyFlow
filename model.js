// 本地日历日期，用来安排复习和考试。按自然日计算，不把夜间跨日算成同一天。
export function day(offset = 0, time = Date.now()) {
    const date = new Date(time)
    date.setDate(date.getDate() + offset)
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
    ].join('-')
}
export function days(date) {
    return (Date.parse(date) - Date.parse(day())) / 86400000
}
export const modes = [
    '顺序练习',
    '随机练习',
    '背题模式',
    '错题重练',
    '收藏练习',
    '智能复习',
    '模拟考试',
    '考前冲刺',
    '自定义组卷',
]
export const types = [
    '单选题',
    '多选题',
    '判断题',
    '填空题',
    '简答题',
    '计算题',
    '名词解释',
    '材料分析题',
    '综合题',
]
export const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

// 示例题按科目分组，选项使用竖线隔开，客观题答案固定指向原始顺序。
const banks = [
    [
        [
            '栈和队列的共同特点是？',
            '都只能在一端进行操作|都具有先进先出的特点|都属于线性结构|都具有后进先出的特点',
            'C',
            '栈与队列都是操作受限的线性表。栈后进先出，队列先进先出。',
        ],
        [
            '链表的结点在内存中必须连续存放。',
            '正确|错误',
            'B',
            '链表通过指针建立逻辑顺序，不要求物理相邻。',
            2,
        ],
        [
            '哪些属于线性结构？',
            '栈|队列|二叉树|顺序表',
            'ABD',
            '二叉树是非线性结构，其余都可以排成一条序列。',
            1,
        ],
        [
            '有 8 个元素的顺序表，删除第 3 个元素需前移多少个元素？',
            '',
            '5',
            '第 4 至第 8 个元素都要前移，共 8 − 3 = 5 个。',
            3,
        ],
        ['简述栈的主要特点。', '', '后进先出，插入和删除都在栈顶进行。', '最后入栈的元素总是先出栈。', 4],
        [
            '单链表中，已知结点 p，如何将新结点 s 插入 p 之后？',
            'p.next = s|s.next = p.next，再令 p.next = s|s.next = p|p = s',
            'B',
            '先让 s 指向原后继，再让 p 指向 s，才能保留剩余链表。',
        ],
        ['依次将 1、2、3 入栈后，连续出栈两次，栈顶是？', '1|2|3|空栈', 'A', '3 和 2 先后出栈，只剩 1。'],
        [
            '循环队列用空出一个位置区分队空和队满，数组长度为 10，最多存放几个元素？',
            '8|9|10|11',
            'B',
            '需要保留一个空位置，可存放 10 − 1 = 9 个。',
        ],
        [
            '顺序表按下标读取一个元素的时间复杂度是？',
            'O(1)|O(log n)|O(n)|O(n²)',
            'A',
            '地址可以由首地址与下标直接算出。',
        ],
        ['空链表一定没有头结点。', '正确|错误', 'B', '带头结点的空链表仍然有一个头结点。', 2],
        [
            '广度优先遍历通常借助什么结构？',
            '栈|队列|散列表|堆',
            'B',
            '队列按发现顺序处理结点，适合逐层访问。',
        ],
        [
            '长度为 n 的顺序表在表头插入一个元素，要移动多少个原有元素？',
            '',
            'n',
            '所有原有元素都向后移动一位。',
            3,
        ],
    ],
    [
        [
            '函数 f(x) = x³ 在 x = 2 处的导数值是多少？',
            '4|6|8|12',
            'D',
            '由幂函数求导法则得 f′(x) = 3x²，代入 2 得 12。',
        ],
        [
            '可导函数在可导点一定连续。',
            '正确|错误',
            'A',
            '有限的差商极限乘以趋近 0 的增量，函数增量趋近 0。',
            2,
        ],
        ['求 ∫₀¹ (2x + 1) dx。', '', '2', '原函数为 x² + x，上限代入得 2，下限代入得 0。', 5],
        ['当 x 趋近于 0 时，sin x / x 的极限为多少？', '', '1', '弧度制下的第一重要极限。', 3],
        ['以下哪些函数在实数域上是奇函数？', 'x³|sin x|cos x|x²', 'AB', '对奇函数有 f(−x) = −f(x)。', 1],
        [
            '函数 y = ln x 在 x = 1 处的切线是？',
            'y = x|y = x − 1|y = 1 − x|y = 0',
            'B',
            '切点为 (1,0)，斜率为 1。',
        ],
        ['连续函数在闭区间上一定能取得最大值。', '正确|错误', 'A', '由闭区间上连续函数的最值定理可知。', 2],
        [
            '求 y = eˣ sin x 的导数。',
            '',
            'eˣ(sin x + cos x)',
            '使用乘积求导法则，分别对两个因子求导后相加。',
            5,
        ],
    ],
    [
        [
            'She ___ here since 2020.',
            'lives|has lived|living|live',
            'B',
            'since 引出起始时间，持续到现在的动作常用现在完成时。',
        ],
        ['Choose the synonym of “rapid”.', 'slow|quiet|fast|late', 'C', 'rapid 和 fast 都表示快速的。'],
        [
            'I look forward to ___ you.',
            'meet|met|meeting|have met',
            'C',
            'look forward to 中的 to 是介词，其后接动名词。',
        ],
        ['写出 child 的复数形式。', '', 'children', 'child 的复数是不规则变化。', 3],
        [
            'If I ___ you, I would take the offer.',
            'am|were|will be|have been',
            'B',
            '对现在情况的虚拟假设可用 were。',
        ],
        [
            'Which words are adjectives?',
            'careful|quickly|warm|slowly',
            'AC',
            'careful 和 warm 可作形容词，另外两个是副词。',
            1,
        ],
        [
            'Translate “Practice makes perfect.” into Chinese.',
            '',
            '熟能生巧。',
            '这条谚语强调反复练习能够提高熟练度。',
            4,
        ],
        [
            'Neither of the answers ___ correct.',
            'is|were|be|have',
            'A',
            '在正式语体中 neither 作主语时通常采用单数谓语。',
        ],
    ],
]
export function newData() {
    return { subjects: [], questions: [], logs: [], runs: [], stars: [], unsure: [], goal: 30 }
}

// 生成教学样例，不写入个人空间。练习和复习共用同一种作答记录。
export function demoData() {
    const db = newData()
    db.subjects = ['数据结构', '高等数学', '大学英语'].map((name, i) => ({
        id: i + 1,
        name,
        date: day([3, 6, 9][i]),
    }))
    const titles = ['第二章  线性表、栈与队列', '第一章  极限与微积分', 'Unit 1  词汇与语法']
    banks.forEach((bank, i) =>
        bank.forEach(([text, opts, answer, why, type = 0], j) => {
            db.questions.push({
                id: 100 * (i + 1) + j,
                subject: i + 1,
                chapter: titles[i],
                text,
                opts: opts ? opts.split('|') : [],
                answer,
                why,
                type,
            })
        }),
    )
    const start = new Date().setHours(0, 0, 0, 0)
    for (let n = 6; n >= 0; n--) {
        const list = n ? db.questions.slice(n % 3, 26 - (n % 4)) : db.questions.slice(0, 18)
        const time = n ? start - n * 86400000 + 43200000 : start
        list.forEach((q, j) => {
            const ok = (j + n) % 5 !== 1
            const value = ok ? q.answer : q.opts.length ? (q.answer === 'A' ? 'B' : 'A') : '未作答'
            db.logs.push({ id: q.id, ok, time, seconds: 150 + n, run: time, value, ink: [], note: [] })
        })
    }
    db.stars = [103, 200, 302]
    const run = makeRun(db.questions.slice(0, 12), 0, {})
    run.at = 5
    run.items.slice(0, 5).forEach((item, i) => {
        db.logs[i + db.logs.length - 18].run = run.id
        item.value = db.logs[i + db.logs.length - 18].value
    })
    db.runs.push(run)
    return db
}

// 同一轮展示复用作答索引，避免大题库每道题都扫描整张记录表。
const index = new WeakMap()
function histories(db) {
    if (!index.has(db)) {
        const table = new Map()
        for (const entry of db.logs) {
            if (!table.has(entry.id)) {
                table.set(entry.id, [])
            }
            table.get(entry.id).push(entry)
        }
        index.set(db, table)
    }
    return index.get(db)
}
// 同一题的错题归档与复习间隔都从历史记录推导，订正判分后不需要额外同步。
export function progress(db, q) {
    const history = histories(db).get(q.id) || []
    const wrong = history.filter((x) => !x.ok).length
    const streak = history.length - 1 - history.findLastIndex((x) => !x.ok)
    const uncertain = db.unsure.includes(q.id)
    const mastered = streak >= 3 && !uncertain
    const date = db.subjects.find((s) => s.id === q.subject).date
    const gap = [0, 1, 3, 7, 15, 30][Math.min(streak, 5)]
    const normal = history.length ? day(gap, history.at(-1).time) : ''
    // 考前最后一天把尚未掌握的题提前，考前已复习过的题不重复安排。
    const early =
        date &&
        days(date) >= 0 &&
        history.length &&
        !mastered &&
        day(0, history.at(-1).time) < day(-1, date + 'T12:00')
    const next = early && day(-1, date + 'T12:00') < normal ? day(-1, date + 'T12:00') : normal
    return { history, wrong, mastered, due: uncertain || Boolean(next && next <= day()), next }
}

export function shuffle(list) {
    const out = list.slice()
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
}

// 每次开始创建独立草稿。打乱的是展示下标，保存与判分使用原始选项字母。
export function makeRun(list, mode, prefs) {
    const items = list.map((q) => {
        const order = q.opts.map((_, i) => i)
        return {
            id: q.id,
            value: '',
            ink: [],
            note: [],
            seconds: 0,
            order: prefs.mix && !q.paper && q.type !== 2 ? shuffle(order) : order,
        }
    })
    const id = Date.now()
    return { id, mode, items, at: 0, prefs, end: mode === 6 ? id + prefs.minutes * 60000 : 0 }
}
export function correct(q, value) {
    const norm = (s) => s.trim().toLowerCase().replaceAll(/\s/g, '')
    return norm(q.answer) === norm(value)
}
// 公式填空和主观题不按字符串判分，避免等价的 LaTeX 写法被误判。
export function manualAnswer(q) {
    return (
        q.type >= 4 ||
        !q.answer ||
        (q.type === 3 && (!!q.answerImages?.length || /\$|\\\(|\\\[/.test(q.answer)))
    )
}
export function record(run, item, ok) {
    return { ...item, run: run.id, time: Date.now(), ok }
}
export function percent(list) {
    return list.length ? Math.round((100 * list.filter((x) => x.ok).length) / list.length) + '%' : '—'
}
export function clock(sec) {
    return [Math.floor(sec / 60), sec % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
