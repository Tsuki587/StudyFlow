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
const panel = () => page.locator('.importSheet')
const confirm = (name) => page.locator('.sfModal').getByRole('button', { name, exact: true }).click()
async function openSettings(strategy) {
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).click()
    await panel().waitFor()
    if (strategy) await panel().getByRole('button', { name: strategy, exact: true }).click()
}
async function closePanel() {
    await panel().getByRole('button', { name: '关闭面板', exact: true }).click()
}
async function editQuestion() {
    await page.getByRole('button', { name: '编辑', exact: true }).click()
    await page.locator('.edit').waitFor()
}
async function start(strategy) {
    await click('我的题库')
    await click('导入题库')
    await openSettings(strategy)
    await field('选择或输入科目').fill('导入验收')
    await closePanel()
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
async function closeImport() {
    if (await page.locator('.intake.stage-preview').count()) {
        await page.locator('.importBar').getByRole('button', { name: '返回导入首页', exact: true }).click()
    }
    await page.locator('.importBar').getByRole('button', { name: '返回题库', exact: true }).click()
}
const para = (str, id, extra = '') =>
    '<w:p>' +
    (id ? '<w:pPr><w:numPr><w:numId w:val="' + id + '"/></w:numPr></w:pPr>' : '') +
    '<w:r><w:t>' +
    str +
    '</w:t></w:r>' +
    extra +
    '</w:p>'
const integral =
    '<m:oMath><m:nary><m:naryPr><m:chr m:val="∫"/></m:naryPr>' +
    '<m:sub><m:r><m:t>0</m:t></m:r></m:sub><m:sup><m:r><m:t>1</m:t></m:r></m:sup>' +
    '<m:e><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>' +
    '<m:r><m:t>dx</m:t></m:r></m:e></m:nary></m:oMath>'
const fraction =
    '<m:oMath><m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr>' +
    '<m:e><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num>' +
    '<m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:e></m:d></m:oMath>'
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
        '<w:document xmlns:w="test" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>' +
            para('一、单项选择题') +
            para('以下哪种结构遵循后进先出？', 1, integral) +
            para('队列', 2) +
            para('栈', 2) +
            para('散列表', 2) +
            para('大顶堆的根节点存放哪个元素？', 1, fraction) +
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
let visionCalls = 0
try {
    const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
    await page.route('https://model.invalid/**', (route) => {
        const data = route.request().postDataJSON()
        if (Array.isArray(data.messages[1].content)) {
            const content = data.messages[1].content
            assert.equal(content[0].type, 'text')
            assert.equal(data.thinking?.type, 'disabled')
            assert.ok(
                content.some(
                    (part) => part.type === 'image_url' && part.image_url.url.startsWith('data:image/'),
                ),
            )
            visionCalls++
            return route.fulfill({
                json: {
                    choices: [
                        {
                            message: {
                                content: JSON.stringify({
                                    text: '计算积分 $\\int_0^1 x^2 dx$',
                                    type: 0,
                                    opts: ['1', '2'],
                                    answer: 'A',
                                    why: '',
                                }),
                            },
                        },
                    ],
                },
            })
        }
        calls++
        const batch = JSON.parse(data.messages[1].content)
        assert.equal(batch.length, 2)
        const result = batch.reverse().map((v) => ({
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
    await editQuestion()
    assert.equal(await answer(), 'B')
    assert.equal(await opts(), '队列\n栈\n散列表')
    assert.match(await field('题干').inputValue(), /\\int_\{0\}\^\{1\}/)
    assert.ok((await page.locator('.edit .katex').count()) > 0)
    assert.equal(await page.locator('.edit .katex-error').count(), 0)
    await shot('import-review')
    await click('下一题')
    await editQuestion()
    assert.equal(await answer(), 'A')
    await closeImport()
    const paper = await browser.newPage()
    await paper.setContent(
        '<style>body{display:grid;grid-template-columns:1fr 1fr;font:19px/2 Arial;margin:64px}</style><div>1. What is 1+1?<br>A. 1<br>B. 2</div><div>2. What is 3+4?<br>A. 7<br>B. 8</div>',
    )
    const pdf = await paper.pdf()
    await paper.close()
    await start('原卷刷题')
    await upload('双栏.pdf', pdf, 2)
    await openSettings()
    await page.getByLabel('独立答案文本', { exact: true }).fill('1. B  2. A')
    await panel().getByRole('button', { name: '匹配当前缺答题', exact: true }).click()
    await closePanel()
    await editQuestion()
    assert.equal(await opts(), '1\n2')
    assert.equal(await answer(), 'B')
    await click('下一题')
    await editQuestion()
    assert.equal(await answer(), 'A')
    assert.equal(await opts(), '7\n8')
    await page.locator('img.figure').waitFor()
    await shot('import-paper')
    await click('确认导入 2 题')
    await click('查看题库')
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
    await page.getByLabel('模型名称').fill('glm-4.6v-flash')
    await click('保存服务设置')
    await start('混合识别')
    await upload('AI.txt', '1. 甲 A. 1 B. 2\n2. 乙 A. 11 B. 22', 2)
    await editQuestion()
    assert.equal(calls, 0)
    await page.locator('.suggestion').getByRole('button', { name: 'AI 识别 2 题', exact: true }).click()
    const aiPrompt = await page.locator('.sfModal').innerText()
    assert.match(aiPrompt, /处理数量：2 道题的文字/)
    assert.match(aiPrompt, /发送范围：/)
    assert.match(aiPrompt, /模型\/服务：/)
    assert.match(aiPrompt, /当前剩余额度：/)
    assert.match(aiPrompt, /glm-4\.6v-flash/)
    await confirm('确认识别')
    await page.getByText(/处理失败/).waitFor()
    assert.equal(await field('题干').inputValue(), '甲')
    await page.locator('.suggestion').getByRole('button', { name: 'AI 识别 2 题', exact: true }).click()
    await confirm('确认识别')
    await page.getByText(/AI 已整理/).waitFor()
    assert.equal(await field('题干').inputValue(), '模型整理1')
    assert.equal(await answer(), '')
    await click('撤销上次批改')
    assert.equal(await field('题干').inputValue(), '甲')

    // 公式 PDF 在默认的文字识别模式下也要自动保留原页题图，避免积分上下标被拆散。
    const formulaPage = await browser.newPage()
    await formulaPage.setContent(
        '<div style="font:20px/2 Arial;margin:64px">1. 计算积分 ∫<sub>0</sub><sup>1</sup> x<sup>2</sup> dx<br>A. 1<br>B. 2</div>',
    )
    const formulaPdf = await formulaPage.pdf()
    await formulaPage.close()
    await closeImport()
    await start()
    await upload('公式.pdf', formulaPdf, 1)
    await page.locator('.compare img.figure').first().waitFor()
    assert.equal(await page.locator('.compare input[type=checkbox]').last().isChecked(), true)
    await page
        .locator('.formulaSuggestion')
        .getByRole('button', { name: '公式转 LaTeX 1 题', exact: true })
        .click()
    await confirm('确认转换')
    await page.getByText('已把 1 道公式题转成 LaTeX，请逐题核对。', { exact: true }).waitFor()
    assert.equal(visionCalls, 1)
    await editQuestion()
    assert.equal(await answer(), '')
    assert.match(await field('题干').inputValue(), /\\int_0\^1/)
    assert.equal(await page.locator('.compare img.figure').count(), 0)
    assert.equal(await page.locator('.edit .katex-error').count(), 0)
    // 使用假凭证拦截智谱请求，确认只传单题截图，不采纳识图时推算的答案。
    await closeImport()
    await click('设置')
    await click('AI 讲解')
    await click('添加模型')
    await page.getByLabel('服务商', { exact: true }).selectOption('智谱视觉')
    const endpoint = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
    assert.equal(await page.getByLabel('完整接口地址').inputValue(), endpoint)
    assert.equal(await page.getByLabel('模型名称').inputValue(), 'glm-4.6v-flash')
    await page.getByLabel('API 密钥', { exact: true }).fill('mock-vision')
    await page.getByLabel('题库识别', { exact: true }).selectOption({ index: 2 })
    await click('保存服务设置')
    let request
    await page.route(endpoint, (route) => {
        request = route.request()
        const content = JSON.stringify({
            text: '计算 $\\dfrac{x}{y}$',
            type: 0,
            opts: ['甲', '乙'],
            answer: 'B',
        })
        return route.fulfill({ json: { choices: [{ message: { content } }] } })
    })
    await start()
    await upload('test.pdf', formulaPdf, 1)
    await click('本题转 LaTeX')
    await confirm('确认转换')
    await page.getByText(/已把 1 道公式题转成/).waitFor()
    assert.equal(request.headers().authorization, 'Bearer mock-vision')
    const data = request.postDataJSON()
    assert.equal(data.model, 'glm-4.6v-flash')
    assert.equal(data.messages[1].content.length, 2)
    assert.match(data.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/)
    await editQuestion()
    assert.equal(await answer(), '')
    assert.equal(await page.locator('.edit .mfrac').count(), 1)
    await click('撤销上次批改')
    await page.locator('.compare img.figure').first().waitFor()
    console.log('Word 编号、答案表、双栏 PDF、原卷判分、公式转 LaTeX 与自配 AI 的乱序响应和撤销通过')
} catch (e) {
    console.log((await page.locator('body').innerText()).slice(-550))
    await page.screenshot({ path: 'preview/import-error.png' })
    throw e
} finally {
    await browser.close()
}
