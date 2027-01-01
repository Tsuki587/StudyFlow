import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { manualAnswer } from './model.js'

// 普通题仍按字符串判分；等价公式写法、答案图和主观题交给用户判分。
assert.equal(manualAnswer({ type: 0, answer: 'A' }), false)
assert.equal(manualAnswer({ type: 3, answer: '2' }), false)
assert.equal(manualAnswer({ type: 3, answer: '$\\frac{π}{2}$' }), true)
assert.equal(manualAnswer({ type: 3, answer: '\\(x^2\\)' }), true)
assert.equal(manualAnswer({ type: 3, answer: '\\[x^2\\]' }), true)
assert.equal(manualAnswer({ type: 3, answer: '', answerImages: ['data:image/jpeg;base64,x'] }), true)
assert.equal(manualAnswer({ type: 3, answer: '' }), true)
assert.equal(manualAnswer({ type: 4, answer: '参考答案' }), true)

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, offline: true })
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
    await click('设置')
    await click('个人空间')
    const base = {
        id: 1,
        subject: 1,
        chapter: '判分验收',
        opts: [],
        why: '验收解析',
        type: 3,
    }
    const backup = {
        version: 1,
        db: {
            subjects: [{ id: 1, name: '判分验收', date: '' }],
            questions: [
                { ...base, id: 11, text: '公式填空一', answer: '$\\frac{π}{2}$' },
                { ...base, id: 12, text: '数字填空二', answer: '2' },
            ],
            logs: [],
            runs: [],
            stars: [],
            unsure: [],
            goal: 30,
        },
    }
    page.once('dialog', (dialog) => dialog.accept())
    await page.locator('.settingsLayout input[type=file][accept=".json"]').setInputFiles({
        name: 'grading.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(backup)),
    })
    await page.getByText('已恢复 2 道题。', { exact: true }).waitFor()
    await click('我的题库')
    await click('新建练习')
    await click('模拟考试')
    await click('开始练习')
    await page.getByRole('button', { name: /1 \/ 2/ }).waitFor()
    // 模考会打乱题序，按当前题面填写，结果记录也按题目定位。
    const first = await page.locator('.practice .question h3').innerText()
    const formulaFirst = first.includes('公式填空一')
    await page.getByPlaceholder('输入答案', { exact: true }).fill(formulaFirst ? 'π/2' : '2')
    await page.waitForTimeout(100)
    await click('下一题')
    await page.getByText(formulaFirst ? '数字填空二' : '公式填空一', { exact: true }).waitFor()
    assert.equal(await page.getByPlaceholder('输入答案', { exact: true }).inputValue(), '')
    await page.getByPlaceholder('输入答案', { exact: true }).fill(formulaFirst ? '2' : 'π/2')
    await page.waitForTimeout(100)
    await click('交卷')
    await click('确认交卷')
    await page.getByText(/正确率 \d+%/).waitFor()
    const resultText = await page.locator('.popup').innerText()
    if (!/正确率 50%/.test(resultText)) throw Error(resultText)
    assert.equal(await page.getByText(/得分\s*50\.0\s*\/\s*100/).count(), 1)
    const formula = page.locator('.popup details').filter({ hasText: '公式填空一' })
    const numeric = page.locator('.popup details').filter({ hasText: '数字填空二' })
    assert.equal(await formula.count(), 1)
    assert.equal(await numeric.count(), 1)
    assert.match(await formula.locator('summary').innerText(), /^错误/)
    assert.match(await numeric.locator('summary').innerText(), /^正确/)
    if (!(await formula.evaluate((el) => el.open))) await formula.locator('summary').click()
    await formula.getByRole('button', { name: '修正判分', exact: true }).click()
    await page.getByText(/正确率 100%/).waitFor()
    assert.match(await formula.locator('summary').innerText(), /^正确/)
    assert.equal(await page.getByText(/得分\s*100\.0\s*\/\s*100/).count(), 1)
    await page.getByRole('button', { name: '完成', exact: true }).click()
    await click('我的题库')
    await click('错题本')
    await page.getByText('这里暂时没有题目。', { exact: true }).waitFor()
    assert.equal(await page.locator('.chapterPanel .row').count(), 0)
    console.log('考试公式填空先记为未得分并可修正，普通填空自动判分，修正后移出错题本')
    await context.close()
} finally {
    await browser.close()
}
