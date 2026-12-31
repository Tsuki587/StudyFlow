import { chromium } from 'playwright-core'
import { zipSync, strToU8 } from 'fflate'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
page.setDefaultTimeout(7000)
page.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
})
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const field = (name) => page.getByPlaceholder(name, { exact: true })
const answer = () => field('参考答案，选择题填字母，留空则自评').inputValue()
const opts = () => field('每行填写一个选项，不含 A、B 等序号').inputValue()
async function start() {
    await click('我的题库')
    await click('导入题库')
    await field('选择或输入科目').fill('导入验收')
}
async function upload(name, buffer, count) {
    await page
        .locator('input[multiple]')
        .setInputFiles({ name, buffer: Buffer.from(buffer), mimeType: 'application/octet-stream' })
    await page.getByText('确认导入 ' + count + ' 题', { exact: true }).waitFor()
}
const shot = async (name) => {
    await page.locator('.compare').scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'preview/' + name + '.png' })
}
const close = () => page.getByTitle('关闭', { exact: true }).click()
const para = (str, id) =>
    '<w:p>' +
    (id ? '<w:pPr><w:numPr><w:numId w:val="' + id + '"/></w:numPr></w:pPr>' : '') +
    '<w:r><w:t>' +
    str +
    '</w:t></w:r></w:p>'
const row = (values) => '<w:tr>' + values.map((v) => '<w:tc>' + para(v) + '</w:tc>').join('') + '</w:tr>'
const word = zipSync({
    'word/numbering.xml': strToU8(
        '<w:numbering xmlns:w="test">' +
            ['decimal', 'upperLetter']
                .map(
                    (fmt, i) =>
                        `<w:abstractNum w:abstractNumId="${i}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/></w:lvl></w:abstractNum><w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`,
                )
                .join('') +
            '</w:numbering>',
    ),
    'word/document.xml': strToU8(
        '<w:document xmlns:w="test"><w:body>' +
            para('一、单项选择题') +
            para('以下哪种结构遵循后进先出？', 1) +
            para('队列', 2) +
            para('栈', 2) +
            para('散列表', 2) +
            para('大顶堆的根节点存放哪个元素？', 1) +
            para('A. 最大值 B. 最小值') +
            para('参考答案') +
            '<w:tbl>' +
            row(['题号', '1', '2']) +
            row(['答案', 'B', 'A']) +
            '</w:tbl></w:body></w:document>',
    ),
})
await mkdir('preview', { recursive: true })
let calls = 0
try {
    const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
    await page.route('https://model.invalid/**', (route) => {
        calls++
        const data = route.request().postDataJSON()
        const batch = JSON.parse(data.messages[1].content)
        assert.equal(batch.length, 2)
        const result = batch
            .reverse()
            .map((v) => ({
                id: v.id,
                type: 0,
                text: '模型整理' + v.id,
                opts: ['甲', '乙'],
                answer: 'B',
                why: '猜测',
            }))
        if (calls === 1) result[0].id = 99
        return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(result) } }] } })
    })
    await page.goto(url)
    await click('设置')
    await click('个人空间')
    await start()
    await upload('练习.docx', word, 2)
    assert.equal(await answer(), 'B')
    assert.equal(await opts(), '队列\n栈\n散列表')
    await shot('import-review')
    await click('下一题')
    assert.equal(await answer(), 'A')
    await close()
    const paper = await browser.newPage()
    await paper.setContent(
        '<style>body{display:grid;grid-template-columns:1fr 1fr;font:19px/2 Arial;margin:64px}</style><div>1. What is 1+1?<br>A. 1<br>B. 2</div><div>2. What is 3+4?<br>A. 7<br>B. 8</div>',
    )
    const pdf = await paper.pdf()
    await paper.close()
    await start()
    await click('原卷刷题')
    await upload('双栏.pdf', pdf, 2)
    assert.equal(await opts(), '1\n2')
    await page.getByText('独立答案与题号匹配').click()
    await field('1. A  2. BC').fill('1. B  2. A')
    await click('匹配当前缺答题')
    assert.equal(await answer(), 'B')
    await click('下一题')
    assert.equal(await answer(), 'A')
    assert.equal(await opts(), '7\n8')
    await page.locator('img.figure').waitFor()
    await shot('import-paper')
    await click('确认导入 2 题')
    await click('新建练习')
    await click('顺序练习')
    await click('开始练习')
    await page.locator('.question img.figure').waitFor()
    await page.locator('.option').last().click()
    await click('提交答案')
    await page.getByText('回答正确').waitFor()
    await click('保存并退出')
    await click('设置')
    await click('AI 讲解')
    await page.getByLabel('完整接口地址').fill('https://model.invalid/test')
    await page.getByLabel('模型名称').fill('test')
    await click('保存服务设置')
    await start()
    await click('混合识别')
    await upload('AI.txt', '1. 甲 A. 1 B. 2\n2. 乙 A. 11 B. 22', 2)
    assert.equal(calls, 0)
    await click('AI 识别 2 题')
    await page.getByText(/处理失败/).waitFor()
    assert.equal(await field('题干').inputValue(), '甲')
    await click('AI 识别 2 题')
    await page.getByText(/AI 已整理/).waitFor()
    assert.equal(await field('题干').inputValue(), '模型整理1')
    assert.equal(await answer(), '')
    await click('撤销上次批改')
    assert.equal(await field('题干').inputValue(), '甲')
    console.log('Word 编号、答案表、双栏 PDF、原卷判分与自配 AI 的乱序响应和撤销通过')
} catch (e) {
    console.log((await page.locator('body').innerText()).slice(-550))
    await page.screenshot({ path: 'preview/import-error.png' })
    throw e
} finally {
    await browser.close()
}
