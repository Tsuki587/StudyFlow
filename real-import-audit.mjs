import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { access, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

// 只在本机离线浏览器中逐份读取真实试卷并输出结构审计；不联网、不提交源文件。
const files = [
    'D:\\Downloads\\马原自测题库（自测一至五合集）.docx',
    'D:\\Downloads\\课堂测试10.pdf',
    'D:\\Downloads\\课堂测试09-逐题解析.pdf',
    'D:\\Downloads\\2023年秋大物A2期末考试 A卷--含答案.doc',
    'D:\\Downloads\\2024秋季大学物理A2考试卷A--含答案.doc',
]
const url = pathToFileURL(resolve('dist/StudyFlow.html')).href
await mkdir('preview', { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const report = []
const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)

async function readCurrent(page) {
    return page.evaluate(() => {
        const view = document.querySelector('.questionView')
        if (!view) return null
        const details = [...view.querySelectorAll('.qaDetails')].map((item) => {
            const copy = item.cloneNode(true)
            copy.querySelector('summary')?.remove()
            return {
                label: item.querySelector('summary')?.textContent.trim() || '',
                text: (copy.textContent || '').replace(/\s+/g, ' ').trim(),
            }
        })
        const answer = details.find((item) => item.label.startsWith('参考答案'))
        const why = details.find((item) => item.label.startsWith('详细解析'))
        const tags = [...view.querySelectorAll('.questionTags .tag, .questionTags .questionType')].map((item) =>
            item.textContent.trim(),
        )
        const raw = document.querySelector('.compare .original textarea[aria-label="原题文字"]')
        return {
            type: view.querySelector('.questionType')?.textContent.trim() || '',
            text: (view.querySelector('.questionText')?.innerText || '').replace(/\s+/g, ' ').trim(),
            opts: [...view.querySelectorAll('.readOptions li')].map((item) =>
                (item.innerText || '').replace(/^[A-Z][.、]\s*/, '').replace(/\s+/g, ' ').trim(),
            ),
            answer: answer?.text || '',
            answerMissing: /未识别到/.test(answer?.label || ''),
            why: why?.text || '',
            whyMissing: /暂无/.test(why?.label || ''),
            raw: raw?.value || '',
            sourceNum: document.querySelector('.compare .original .paneHeading .tag')?.textContent.trim() || '',
            check: document.querySelector('.checkLabel')?.textContent.trim() || '',
            tags,
            figures: view.querySelectorAll('img.figure').length,
            answerImages: view.querySelectorAll('.answerImages img').length,
            solutionImage: view.querySelectorAll('img.solutionImage').length,
            pageImage: document.querySelectorAll('.compare .original .crop img').length,
            katex: view.querySelectorAll('.katex').length,
            katexErrors: view.querySelectorAll('.katex-error').length,
            paper: Boolean(document.querySelector('.paperToggle input')?.checked),
            hasFormulaSource: details.some((item) => item.label.startsWith('公式源码')),
        }
    })
}

try {
    for (const file of files) {
        const name = file.split('\\').pop()
        let stat
        try {
            await access(file)
            stat = (await import('node:fs/promises')).stat
            stat = await stat(file)
        } catch {
            report.push({ file: name, exists: false, note: '本机未找到，未测试' })
            console.log(name, '未找到，跳过')
            continue
        }
        const context = await browser.newContext({ offline: true, viewport: { width: 1280, height: 800 } })
        const page = await context.newPage()
        page.setDefaultTimeout(30000)
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        const entry = { file: name, exists: true, bytes: stat.size, questions: [], errors }
        try {
            await page.goto(url)
            await page.getByRole('button', { name: '我的题库', exact: true }).first().click()
            await page.getByRole('button', { name: '导入题库', exact: true }).first().click()
            await page.locator('input[multiple]').setInputFiles(file)
            const started = Date.now()
            try {
                await page.locator('.intake.stage-preview').waitFor({ timeout: 240000 })
            } catch {
                entry.stage = 'processing'
                entry.notice = await page.locator('.importNotice').allInnerTexts()
                entry.fileRows = await page.locator('.fileItem').allInnerTexts()
                console.log(name, '未进入预览', entry.notice)
                report.push(entry)
                await context.close()
                continue
            }
            entry.stage = 'preview'
            entry.elapsedMs = Date.now() - started
            entry.summary = (await page.locator('.summaryCard').innerText()).replace(/\s+/g, ' ')
            entry.confirm = await page.getByRole('button', { name: /确认导入 \d+ 题/ }).innerText()
            entry.chipCounts = await page.locator('.filterRow .filterChip').allInnerTexts()
            entry.notice = await page.locator('.importNotice').allInnerTexts()
            const select = page.locator('.questionNav select')
            const count = await select.locator('option').count()
            entry.count = count
            for (let i = 0; i < count; i++) {
                await select.selectOption(String(i))
                await page.waitForTimeout(55)
                const item = await readCurrent(page)
                entry.questions.push({ index: i + 1, ...item })
            }
            entry.duplicates = (() => {
                const keys = entry.questions.map((q) => q.text.trim()).filter(Boolean)
                return keys.length - new Set(keys).size
            })()
            entry.inlineAnswerInText = entry.questions.filter((q) => /答案\s*[:：]|【\s*答案\s*】|（\s*答案\s*）/.test(q.text)).length
            entry.emptyStem = entry.questions.filter((q) => !q.text.trim()).length
            entry.emptyOptions = entry.questions.filter((q) => q.tags.includes('单选题') || q.tags.includes('多选题')).filter((q) => q.opts.some((x) => !x) || q.opts.length < 2).length
            entry.missingOptionLabels = entry.questions.filter((q) => /仅 \d+ 项/.test(q.check)).length
            entry.formulaErrors = entry.questions.reduce((sum, q) => sum + q.katexErrors, 0)
            entry.images = entry.questions.reduce((sum, q) => sum + q.figures, 0)
            entry.answerImages = entry.questions.reduce((sum, q) => sum + q.answerImages, 0)
            entry.solutionImages = entry.questions.reduce((sum, q) => sum + q.solutionImage, 0)
            entry.sourcePageImages = entry.questions.filter((q) => q.pageImage > 0).length
            entry.emptyAnswers = entry.questions.filter((q) => q.answerMissing || (!q.answer && !q.answerImages)).length
            entry.emptyWhy = entry.questions.filter((q) => q.whyMissing || !q.why).length
            entry.typeCounts = entry.questions.reduce((all, q) => {
                all[q.type] = (all[q.type] || 0) + 1
                return all
            }, {})
            entry.rawHashes = [...new Set(entry.questions.map((q) => digest(q.raw || q.text)).values())]
            console.log(name, JSON.stringify({ count: entry.count, types: entry.typeCounts, answers: entry.emptyAnswers, why: entry.emptyWhy, duplicate: entry.duplicates, errors: entry.formulaErrors }))
        } catch (error) {
            entry.failure = error.message
            entry.bodyTail = (await page.locator('body').innerText().catch(() => '')).slice(-600)
            console.log(name, '审计失败', error.message)
        }
        report.push(entry)
        await context.close()
    }
    await writeFile('preview/real-import-audit.json', JSON.stringify(report, null, 2))
    console.log('审计已写入 preview/real-import-audit.json')
} finally {
    await browser.close()
}
