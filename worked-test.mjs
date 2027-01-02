import assert from 'node:assert/strict'
import { formulaOnly } from './math-detect.js'
import { normalizeFormula, formulaResult } from './cloud/formula.mjs'
import { chromium } from 'playwright-core'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'

// 用合成 PDF 覆盖按页眉、题号标题分区的逐题解析导入。真实试卷仅在显式传入路径时检查。
assert.equal(normalizeFormula('已知 \\frac{1}{2}，求解'), '已知 $\\frac{1}{2}$，求解')
assert.equal(normalizeFormula('\\(x^2\\)'), '$x^2$')
assert.throws(() => formulaResult('{"text":"1/2","type":3,"opts":[]}', {mathRequired:true}), /LaTeX/)
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
    const generator = await browser.newPage()
    const page = await browser.newPage()
    page.on('pageerror', (error) => console.error(error))
    const source = await build({
        entryPoints: ['extract.js'],
        bundle: true,
        write: false,
        globalName: 'api',
        define: { CMAPS: '{}' },
        loader: { '.css': 'empty' },
    })
    await page.addScriptTag({ content: source.outputFiles[0].text })

    async function pdf(html) {
        await generator.setContent(html)
        return generator.pdf({ format: 'A4', printBackground: true })
    }
    async function parse(buffer, name) {
        return page.evaluate(
            async ({ base64, fileName }) => {
                const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
                const pages = []
                const rows = await api.extract(
                    new File([bytes], fileName),
                    [],
                    pages,
                    false,
                    0,
                    () => {},
                )
                return (await api.prepare(rows, '', '合成题', [], pages, false, true)).map(
                    ({ images, answerImages, solutionImage, source, ...q }) => ({
                        ...q,
                        source: {regions: source.regions?.map(()=>({}))}, imageCount: images?.length || 0,
                        answerImageCount: answerImages?.length || 0,
                        hasSolutionImage: !!solutionImage,
                    }),
                )
            },
            { base64: buffer.toString('base64'), fileName: name },
        )
    }

    const style = `<style>
        @page { size: A4; margin: 12mm; }
        body { font-family: "Microsoft YaHei", Arial, sans-serif; font-size: 17px; line-height: 1.8; color: #000; }
        .title { text-align: center; font-size: 21px; font-weight: bold; margin-bottom: 12px; }
        .q { margin-top: 14px; font-weight: bold; }
        .opt { margin-left: 24px; }
        .box { display: inline-block; border: 1px solid #000; padding: 2px 10px; margin-left: 8px; min-width: 22px; text-align: center; }
        .fraction { display: inline-block; vertical-align: middle; text-align: center; line-height: 1.05; font-size: 15px; }
        .fraction .num { border-bottom: 1px solid #000; padding: 0 4px; }
        .fraction .den { padding: 0 4px; }
    </style>`
    const synthetic = await pdf(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">${style}</head><body>
        <div class="title">逐题解析</div>
        <div class="q">1. 基础填空 填空题 5 分</div>
        <div>计算 1+1，结果是______。</div>
        <div>解析：</div>
        <div>直接利用加法定义。</div>
        <div><span class="box">2</span></div>
        <div class="q">2. 选择题一 单选题 5 分</div>
        <div>下列哪个是偶数？</div>
        <div class="opt">A. 1</div>
        <div class="opt">B.</div>
        <div class="opt">2</div>
        <div class="opt">C. 3</div>
        <div class="opt">D. 5</div>
        <div>解析：</div>
        <div>A. 这里只是说明，不是选项。</div>
        <div>B. 2 是偶数，故选 B。</div>
        <div class="q">3. 分式填空 填空题 5 分</div>
        <div>计算 1/2 + 1/4 = ______。</div>
        <div>解析：</div>
        <div>先通分。</div>
        <div><span class="box"><span class="fraction"><span class="num">3</span><span class="den">4</span></span></span></div>
        <div class="q">4. 多结果 计算题 10 分</div>
        <div>解方程，得到两个区间。</div>
        <div>解析：</div>
        <div>分段讨论。</div>
        <div><span class="box">1</span> 或 <span class="box">2</span></div>
    </body></html>`)
    const questions = await parse(synthetic, '合成逐题解析.pdf')
    assert.equal(questions.length, 4)
    assert.deepEqual(
        questions.map((q) => q.type),
        [3, 0, 3, 5],
    )
    assert.equal(questions[0].answer, '2')
    assert.equal(questions[0].answerImageCount, 1)
    assert.equal(questions[0].hasSolutionImage, true)
    assert.equal(questions[0].paper, true)
    assert.deepEqual(questions[1].opts, ['1', '2', '3', '5'])
    assert.equal(questions[1].answer, 'B')
    assert.match(questions[1].why, /A\. 这里只是说明/)
    assert.ok(!questions[1].text.includes('只是说明'))
    assert.equal(questions[2].answerImageCount, 1)
    assert.equal(questions[2].hasSolutionImage, true)
    assert.equal(questions[3].answer, '')
    assert.equal(questions[3].answerImageCount, 2)
    assert.equal(questions[3].hasSolutionImage, true)
    for (const q of questions) assert.equal(q.imageCount, 1)

    // 单题缺少解析分界时只回退这一题，不能把整页其余题也交给普通解析器。
    const broken = await pdf(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">${style}</head><body>
        <div class="title">逐题解析</div>
        <div class="q">1. 正常填空 填空题 5 分</div>
        <div>计算 1+1，结果是______。</div>
        <div>解析：</div>
        <div>直接利用加法定义。</div>
        <div><span class="box">2</span></div>
        <div class="q">2. 缺解析 单选题 5 分</div>
        <div>没有解答部分的选择题？</div>
        <div class="opt">A. 甲</div>
        <div class="opt">B. 乙</div>
        <div class="q">3. 正常填空 填空题 5 分</div>
        <div>计算 3+4，结果是______。</div>
        <div>解析：</div>
        <div>直接利用加法定义。</div>
        <div><span class="box">7</span></div>
    </body></html>`)
    const mixed = await parse(broken, '单题回退.pdf')
    assert.equal(mixed.length, 3)
    assert.equal(mixed[0].answer, '2')
    assert.equal(mixed[0].hasSolutionImage, true)
    assert.equal(mixed[1].hasSolutionImage, false)
    assert.match(mixed[1].text, /缺解析/)
    assert.match(mixed[1].text, /没有解答部分的选择题/)
    assert.equal(mixed[2].answer, '7')
    assert.equal(mixed[2].hasSolutionImage, true)

    const plain = await pdf(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">${style}</head><body>
        <div>1. 下列哪个是偶数？</div>
        <div>A. 1 B. 2 C. 3 D. 5</div>
        <div>答案：B</div>
        <div>2. 计算 1+1</div>
        <div>答案：2</div>
    </body></html>`)
    const ordinary = await parse(plain, '普通试卷.pdf')
    assert.equal(ordinary.length, 2)
    assert.equal(ordinary[0].type, 0)
    assert.deepEqual(ordinary[0].opts, ['1', '2', '3', '5'])
    assert.equal(ordinary[0].answer, 'B')
    assert.equal(ordinary[1].answer, '2')
    assert.equal(ordinary[0].hasSolutionImage, false)

    const real = process.argv[2] || process.env.WORKED_PDF
    if (real && existsSync(real)) {
        const actual = await parse(await readFile(real), '逐题解析.pdf')
        assert.equal(actual.length, 15)
        assert.equal(actual.filter(q => formulaOnly({ ...q, solutionImage: q.hasSolutionImage })).length,15)
        assert.ok(actual[1].text.includes('\\dfrac{z}{1 + z^{2}}'))
        assert.ok(actual[2].text.includes('\\frac{1}{3}'))
        assert.ok(actual[14].text.includes('\\begin{cases}'))
        assert.deepEqual(
            actual.map((q) => q.type),
            [3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 5, 5, 5, 5, 5],
        )
        assert.deepEqual(
            actual.slice(0, 5).map((q) => q.answer),
            ['$\\frac{π}{2}$', '-1', '0', '$\\frac{πi}{e}$', '$e^{-iω}$'],
        )
        assert.deepEqual(
            actual.slice(5, 10).map((q) => q.answer),
            ['C', 'D', 'D', 'B', 'A'],
        )
        assert.deepEqual(
            actual.map((q) => q.answerImageCount),
            [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 2, 1, 1],
        )
        for (const q of actual) {
            assert.equal(q.hasSolutionImage, true)
            assert.equal(q.paper, true)
        }
        assert.ok(!actual[10].text.includes('写出右端的全部辐角'))
        assert.ok(!actual[5].text.includes('分子、分母同乘'))
        assert.ok(!actual[12].text.includes('换元并划分圆环'))
    }
    console.log('逐题解析分区、跨行选项、框内数字、分式、多结果、单题回退、无标题回退与真实 PDF 导入通过')
} finally {
    await browser.close()
}
