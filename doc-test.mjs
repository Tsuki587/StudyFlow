import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { build } from 'esbuild'
import { zipSync, strToU8 } from 'fflate'
import * as CFB from 'cfb'

// 课程平台把 .docx 改名成 .doc；另一些旧题库用 OLE 复合文档，内嵌对象还带同名节流。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
    const page = await browser.newPage()
    const source = await build({
        entryPoints: ['extract.js'],
        bundle: true,
        write: false,
        globalName: 'api',
        define: { CMAPS: '{}' },
        loader: { '.css': 'empty' },
    })
    await page.addScriptTag({ content: source.outputFiles[0].text })

    async function extract(bytes, name) {
        return page.evaluate(
            async ({ base64, fileName }) => {
                const content = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
                const rows = await api.extract(
                    new File([content], fileName),
                    [],
                    [],
                    false,
                    0,
                    () => {},
                )
                return rows.map((row) => row.text)
            },
            { base64: Buffer.from(bytes).toString('base64'), fileName: name },
        )
    }

    const zipped = zipSync({
        'word/document.xml': strToU8(
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
                '<w:p><w:r><w:t>1. 伪装 DOCX 题干</w:t></w:r></w:p>' +
                '<w:p><w:r><w:t>答案：B</w:t></w:r></w:p>' +
                '</w:body></w:document>',
        ),
    })
    assert.deepEqual(await extract(zipped, '伪装.doc'), ['1. 伪装 DOCX 题干', '答案：B'])

    // 最小 Word 97 文档：根目录 WordDocument 存正文，嵌套对象再放一个同名空文档作为干扰。
    const text = '主文档正文'
    const body = new Uint8Array(2048 + text.length * 2)
    const header = new DataView(body.buffer)
    header.setUint16(10, 0, true)
    header.setUint32(0x4c, text.length, true)
    header.setUint32(0x1a2, 0, true)
    body.set(Buffer.from(text, 'utf16le'), 2048)
    const table = new Uint8Array(5 + 8 + 8)
    const view = new DataView(table.buffer)
    view.setUint8(0, 2)
    view.setUint32(1, 16, true)
    view.setUint32(5, 0, true)
    view.setUint32(9, text.length, true)
    view.setUint32(15, 2048, true)
    const compound = CFB.utils.cfb_new()
    CFB.utils.cfb_add(compound, '/ObjectPool/_1/WordDocument', new Uint8Array(4096))
    CFB.utils.cfb_add(compound, '/ObjectPool/_1/1Table', new Uint8Array(4096))
    CFB.utils.cfb_add(compound, '/WordDocument', body)
    CFB.utils.cfb_add(compound, '/0Table', table)
    const legacy = CFB.write(compound, { type: 'buffer' })
    assert.deepEqual(await extract(legacy, '旧格式.doc'), [text])
    console.log('伪装成 .doc 的 DOCX 与含内嵌对象的旧版 Word 均读取主文档成功')
} finally {
    await browser.close()
}
