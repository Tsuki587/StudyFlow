import { zipSync, strToU8 } from 'fflate'
import { readFile } from 'node:fs/promises'

// 使用自建、可重复的题库输入，检查文件解码、判分和本地恢复。
export async function exercise(page, click, title, shot) {
    await click('全屏')
    await click('分屏')
    await page.mouse.move(760, 280)
    await page.mouse.down()
    await page.mouse.move(870, 385, { steps: 12 })
    await page.mouse.move(970, 290, { steps: 12 })
    await page.mouse.up()
    await page.locator('.option').first().click()
    await click('提交答案')
    await page.getByText('回答错误 · 已加入错题本').waitFor()
    await shot('graded')
    await title('保存并退出')
    await page.reload()
    await click('继续刷题')
    await page.getByText('回答错误 · 已加入错题本').waitFor()
    await page.getByRole('button', { name: /历史记录/ }).click()
    await page.locator('dialog canvas').first().waitFor()
    await title('关闭')
    await title('保存并退出')
    for (const name of ['我的题库', '智能复习', '错题本', '我的收藏', '学习统计', '设置']) {
        await click(name)
    }
    await click('个人空间')
    await click('我的题库')
    await click('导入题库')

    const docx = zipSync({
        'word/document.xml': strToU8(`<w:document xmlns:w="test"><w:body>
        <w:p><w:r><w:t>1. 计算 2+2</w:t></w:r></w:p>
        <w:p><w:r><w:t>A. 3 B. 4</w:t></w:r></w:p>
        <w:p><w:r><w:t>答案：B 解析：2+2=4</w:t></w:r></w:p></w:body></w:document>`),
    })
    const pdfPage = await page.context().newPage()
    await pdfPage.setContent('<div>1. 5 + 3 = ?</div><div>A. 8 B. 6</div><div>答案：A</div>')
    const pdf = await pdfPage.pdf()
    await pdfPage.close()
    await page.locator('.importBar').getByRole('button', { name: '高级设置', exact: true }).click()
    await page.getByPlaceholder('选择或输入科目').fill('测试课')
    await page.locator('.importSheet').getByRole('button', { name: '关闭面板', exact: true }).click()
    await page.locator('input[multiple]').setInputFiles([
        { name: '第一课.docx', mimeType: 'application/zip', buffer: Buffer.from(docx) },
        { name: '第二课.pdf', mimeType: 'application/pdf', buffer: pdf },
    ])
    await page.getByText('确认导入 2 题').waitFor({ timeout: 12000 })
    console.log(await page.locator('dialog .importNotice').last().textContent())
    await page.getByRole('button', { name: '编辑', exact: true }).click()
    console.log(
        '导入预览',
        await page.locator('.edit textarea, .edit input').evaluateAll((nodes) => nodes.map((n) => n.value)),
    )
    await click('确认导入 2 题')
    await click('查看题库')
    await click('新建练习')
    await click('顺序练习')
    await click('开始练习')
    await page.locator('.option').last().click()
    await click('提交答案')
    await page.getByText('回答正确').waitFor()
    await click('下一题')
    await page.locator('.option').first().click()
    await click('提交答案')
    await page.getByText('回答正确').waitFor()
    await click('结束练习')
    await page.getByText(/正确率 100%/).waitFor()
    await click('完成')
    await click('新建练习')
    await click('模拟考试')
    await click('开始练习')
    await click('下一题')
    await click('交卷')
    await click('确认交卷')
    await page.getByText(/得分 0/).waitFor()
    await click('完成')
    await click('设置')
    const done = page.waitForEvent('download')
    await click('导出备份')
    const backup = await done
    const buffer = await readFile(await backup.path())
    await click('示例空间')
    await page
        .locator('input[type=file]')
        .setInputFiles({ buffer, name: 'test.json', mimeType: 'application/json' })
    await page.locator('.sfModal .primary').click()
    await page.getByText('已恢复 2 道题。').waitFor()
    console.log('练习、笔迹、历史、批量导入、模拟考试和跨空间恢复完成')
}
