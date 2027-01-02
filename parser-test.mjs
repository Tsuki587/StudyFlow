import assert from 'node:assert/strict'
import { parseQuestions, matchAnswers, review } from './question-parser.js'
import { pdfRows, readingOrder, regions } from './layout.js'
import { makeRun } from './model.js'

const exam = `期末复习
一、单项选择题（每题 2 分）
1、数值为 3.14 的是？
A.1 B.2 C.3.14 D.4
2．第二问
（A）甲（B）乙（C）丙
二、多项选择题
1) 请选择
A、红B、橙C、黄D、蓝
三、判断题
1. 地球是圆的。
2. 1=2。
四、填空题
1. x=______
五、计算题
1. 计算 1 + 3
六、名词解释
1. 极限
七、材料分析题
1. 阅读下文
（1）问题甲
（2）问题乙
八、综合题
1. 综合应用
九、简答题
1. 写出定义`
const key = `参考答案
一、单项选择题
题号 1 2
答案 C B
二、多项选择题
1. D、B、A 解析：多色
三、判断题
1.√ 2.×
四、填空题
1. 12
五、计算题
1. 4
六、名词解释
1. 趋近值
七、材料分析题
1. 问题甲及乙的答案
八、综合题
1. 综合解答
九、简答题
1. 定义`
const expected = ['C', 'B', 'ABD', 'A', 'B', '12', '4', '趋近值', '问题甲及乙的答案', '综合解答', '定义']
for (const list of [parseQuestions(exam + '\n' + key), parseQuestions(exam, key)]) {
    assert.deepEqual(
        list.map((v) => v.type),
        [0, 0, 1, 2, 2, 3, 5, 6, 7, 8, 4],
    )
    assert.deepEqual(
        list.map((v) => v.answer),
        expected,
    )
    assert.equal(list[2].why, '多色')
    assert.deepEqual(list[2].opts, ['红', '橙', '黄', '蓝'])
    assert.match(list[8].text, /问题乙/)
    assert.deepEqual(
        list.map((v) => review(v)[0]),
        list.map(() => 0),
    )
}
const pending = parseQuestions(exam)
const updated = matchAnswers(pending, key)
assert.deepEqual(
    pending.map((q) => updated.get(q).answer),
    expected,
)
const ambiguous = parseQuestions(exam, '1. A 2. B')
assert.ok(ambiguous.every((q) => q.answer === '' && q.source.ambiguous))
const sample = parseQuestions(`第1题【单选题】 选择（B）
A：苹果 B：梨
【解析】说明
【2】[多选题] 下面选哪个？
Ａ．北京Ｂ．上海Ｃ．广东
正确答案：A、C
【答案解析】解释
3. 判断（×）
4. 填入正确答案是____
答：12.3
5. Test?
A. 0
B. 1
答案 : A`)
assert.deepEqual(
    sample.map((q) => [q.type, q.answer]),
    [
        [0, 'B'],
        [1, 'AC'],
        [2, 'B'],
        [3, '12.3'],
        [0, 'A'],
    ],
)
assert.equal(sample[0].text, '选择（　）')
assert.equal(sample[1].why, '解释')
const simple = '1. q\nA. 甲 B. 乙\n2. z\nA. 一 B. 二'
for (const k of ['1-2 BA', '1.B2.A', '1、B 2、A', '1. B  2. A'])
    assert.deepEqual(
        parseQuestions(simple, k).map((q) => q.answer),
        ['B', 'A'],
    )
assert.equal(review(parseQuestions('1. q A. 红 C. 蓝 答案：C')[0])[0], 2)
const rect = (text, x, y) => ({ text, x, end: x + 0.2, y, bottom: y + 0.03 })
const rows = readingOrder(
    [
        rect('2. 第二问', 0.55, 0.1),
        rect('1. 第一问', 0.08, 0.1),
        rect('A. 甲 B. 乙', 0.08, 0.3),
        rect('A. 一 B. 二', 0.55, 0.2),
    ],
    0,
)
const page = {}
const paper = parseQuestions(rows.map((r) => ({ ...r, page })))
assert.deepEqual(
    paper.map((v) => v.opts),
    [
        ['甲', '乙'],
        ['一', '二'],
    ],
)
assert.equal(regions(paper).get(paper[1])[0].x, 0.49)

// 模拟文字层将分子提前绘制、四组选项共用基线、幂指数本身又是分式的试卷。
const view = { height: 800, width: 600, scale: 1, convertToViewportPoint: (x, y) => [x, y] }
function glyph(str, x, y, height = 12) {
    return { str, width: (str.length * height) / 2, height, transform: [1, 0, 0, 1, x, y] }
}
const mathRows = pdfRows(
    [
        glyph('一 填空题', 60, 50),
        glyph('1. 计算', 55, 90),
        glyph('x', 145, 82),
        glyph('y', 145, 98),
        glyph('二 选择题', 60, 145),
        glyph('∮', 120, 164),
        glyph('2. 求值', 55, 180),
        glyph('z', 152, 172),
        glyph('π', 152, 188),
        ...['A.', 'B.', 'C.', 'D.'].flatMap((label, i) => [
            glyph(label, 60 + i * 125, 220),
            glyph(String(i + 1), 105 + i * 125, 212),
            glyph('x+1', 98 + i * 125, 228),
        ]),
        glyph('3. 计算', 55, 290),
        glyph('z', 146, 290),
        glyph('3', 153, 289, 6),
        glyph('2', 153.01, 282, 6),
        glyph('A. 甲 B. 乙', 60, 320),
    ],
    view,
    0,
)
const math = parseQuestions(mathRows.map((r) => ({ ...r, page })))
assert.deepEqual(
    math.map((q) => q.type),
    [3, 0, 0],
)
assert.ok(math[0].text.includes('\\dfrac{x}{y}'))
assert.ok(!math[0].source.raw.includes('∮'))
assert.ok(regions(math).get(math[0])[0].bottom < 145 / view.height)
assert.ok(math[1].text.includes('\\oint'))
assert.deepEqual(
    math[1].opts,
    [1, 2, 3, 4].map((n) => '$\\dfrac{' + n + '}{x+1}$'),
)
assert.ok(math[2].text.includes('z^{\\frac{2}{3}}'))
assert.ok(math.every((q) => !q.answer && review(q)[0] === 1))
const system = parseQuestions(
    ['四、应用题', '4. 解方程组', '\uf8f1', '\uf8f2x+y=2', '\uf8f3x-y=0'].map((text) => ({ page, text })),
)
assert.ok(system[0].text.includes('\\begin{cases}x+y=2\\\\x-y=0\\end{cases}'))
assert.deepEqual(makeRun([{ ...sample[1], paper: true, id: 1 }], 0, { mix: true }).items[0].order, [0, 1, 2])

// 单栏试卷的一行被 PDF 拆成左右片段时，不能因为右半片段以“(1)”开头就误判为双栏。
const single = readingOrder(
    [
        { text: '24. 已知图7所示电路中，A为理想运放，', x: 0.08, end: 0.48, y: 0.1, bottom: 0.13 },
        { text: '(1)欲满足正弦波振荡的相位平衡条件，', x: 0.47, end: 0.8, y: 0.1, bottom: 0.13 },
        { text: '(1)第二行继续', x: 0.55, end: 0.8, y: 0.2, bottom: 0.23 },
    ],
    0,
)
assert.equal(single.length, 2)
assert.match(single[0].text, /\(1\)欲满足/)

// 页面左栏标签、不同题型和“分析在前、答案在后”的真实试卷格式。
const messy = parseQuestions(
    [
        '一、判断题',
        '1、判断题题干。',
        '阅卷人 二、选择题：(每小题2分)',
        '学院 12、选择题干？',
        'A. 甲 B. 乙 C. 丙 D. 丁',
        '答案：B',
        '得分 三、简答题。（共2小题）',
        '21. 简答题干',
        '分析：推导过程',
        '答案：结论',
    ].join('\n'),
    '',
    '试卷',
)
assert.deepEqual(
    messy.map((q) => [q.source.num, q.type, q.answer]),
    [
        [1, 2, ''],
        [12, 0, 'B'],
        [21, 4, '结论'],
    ],
)
assert.equal(messy[2].why, '推导过程')
assert.equal(messy[2].text, '简答题干')

// 括号里直接写入选项原文的答案，例如“世界的统一性在于（物质性）”。
const filled = parseQuestions(
    '1. 马克思主义认为世界的统一性在于（物质性）。\nA. 实践性\nB. 物质性\nC. 运动性\nD. 发展性',
    '',
    '马原',
)
assert.equal(filled[0].answer, 'B')
assert.equal(filled[0].text, '马克思主义认为世界的统一性在于（　）。')

// 填空题多个空用 (1)(2) 分段落写答案时，后续空位不能变成没有答案的新题。
const blankAnswer = parseQuestions(
    '二、填空题\n36. 从 ____、____ 认识世界\n答案：(1) 实践\n(2) 主体\n37. 下一题 ____\n答案：X',
    '',
    '马原',
)
assert.equal(blankAnswer.length, 2)
assert.equal(blankAnswer[0].source.num, 36)
assert.equal(blankAnswer[0].answer, '(1) 实践\n(2) 主体')
assert.equal(blankAnswer[1].source.num, 37)
assert.equal(blankAnswer[1].answer, 'X')

// 主观题答案本身用“1：…；2：…”分点书写时，后续分点仍是答案，不是新题。
const listedAnswer = parseQuestions(
    '三、简答题\n1. 请说明本章的结构。\n答案：1：世界的物质统一性；\n2：普遍联系与永恒发展；\n3：对立统一规律。\n2. 下一题题干。',
    '',
    '马原',
)
assert.equal(listedAnswer.length, 2)
assert.equal(listedAnswer[0].source.num, 1)
assert.match(listedAnswer[0].answer, /2：普遍联系与永恒发展/)
assert.match(listedAnswer[0].answer, /3：对立统一规律/)
assert.equal(listedAnswer[1].source.num, 2)

// 行首“10 分）”属于上一题的分数，不是第 10 题；独立的版式行也不进入题干。
const score = parseQuestions(
    ['四、计算题', '26. 计算题题干', '(1)小问', '10 分）', '考号', '（ ）'].join('\n'),
    '',
    '试卷',
)
assert.equal(score.length, 1)
assert.equal(score[0].source.num, 26)
assert.ok(!score[0].text.includes('考号'))
assert.match(score[0].text, /10 分/)

const reversed = parseQuestions('1. 题干\n分析：过程\n答案：结论', '', '试卷')[0]
assert.equal(reversed.answer, '结论')
assert.equal(reversed.why, '过程')

// 物理题里的「A、B、C」「a、b」是正文列举，不能被当成选项起点。
const enumerated = parseQuestions(
    '一、单项选择题\n1. 容器中有A、B、C三种气体，则a、b两点的相位差是？\nA. 0 B. 1 C. 2 D. 3',
    '',
    '物理',
)
assert.equal(enumerated[0].type, 0)
assert.match(enumerated[0].text, /A、B、C/)
assert.match(enumerated[0].text, /a、b/)
assert.deepEqual(enumerated[0].opts, ['0', '1', '2', '3'])

console.log('题型分区、答案表、重复题号、跨行小题、混排、单栏防误判、公式答案与双栏裁剪测试通过')

// 含答案的教师卷：缺失自动编号、前置题图、连续小问和无“解”字的分步评分。
const teacher = parseQuestions([
    '一、单项选择题', '7. 题干［ D ］', '(A) 甲 (B) 乙 (C) 丙 (D) 丁',
    '【图0】', '如图所示 [ A ]', '（A）一 (B) 二', '(C) 三 (D) 四',
    '9. 请选择 [ B ] A.红 B.橙 C.黄 D.绿',
    '二、填空题', '10. 读图：', '(1) 甲为     ，', '(2) 乙为________。', '【12；34】',
    '三、计算题', '11. 求：(1)长度；(2)面积。', '(1) 先求长度', '长为4 2分', '(2) 面积为8 2分',
    '12. 已知条件，求：', '(1)甲', '(2)乙', '解：(1)推导', '(2)结论',
].map(text => ({text,legacy:true})))
assert.deepEqual(teacher.map(q=>q.source.num), [7,8,9,10,11,12])
assert.deepEqual(teacher.slice(0,3).map(q=>q.answer), ['D','A','B'])
assert.deepEqual(teacher.slice(0,3).map(q=>q.opts.length), [4,4,4])
assert.equal(teacher[0].opts[3],'丁')
assert.match(teacher[1].text,/【图0】/)
assert.equal(teacher[3].answer,'12；34')
assert.match(teacher[3].text,/\(1\).*_{4,}[\s\S]*\(2\)/)
assert.doesNotMatch(teacher.map(q=>q.text).join(''),/\[ [ADB] \]|12；34|先求长度|推导/)
assert.match(teacher[4].answer,/面积为8/)
assert.match(teacher[5].text,/\(2\)乙/)
assert.match(teacher[5].answer,/推导/)
