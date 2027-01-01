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

    // 最小 DOCX 内嵌 OLE 公式：MTEF 3 与 MTEF 5 都应直接还原成 LaTeX。
    function nativeData(mtef) {
        const stream = new Uint8Array(28 + mtef.length)
        const header = new DataView(stream.buffer)
        header.setUint16(0, 28, true)
        header.setUint32(2, 0x20000, true)
        header.setUint32(8, mtef.length, true)
        stream.set(mtef, 28)
        return stream
    }
    function nativeStream(mtef) {
        const compound = CFB.utils.cfb_new()
        CFB.utils.cfb_add(compound, '/Equation Native', nativeData(mtef))
        return CFB.write(compound, { type: 'buffer' })
    }
    function equationDocx(mtef, progId) {
        return zipSync({
            'word/document.xml': strToU8(
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
                    'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
                    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                    '<w:body><w:p><w:r><w:object>' +
                    '<o:OLEObject Type="Embed" ProgID="' +
                    progId +
                    '" ShapeID="_x0000_i1025" DrawAspect="Content" ObjectID="_1" r:id="rId1"/>' +
                    '</w:object></w:r></w:p></w:body></w:document>',
            ),
            'word/_rels/document.xml.rels': strToU8(
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" ' +
                    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" ' +
                    'Target="embeddings/oleObject1.bin"/></Relationships>',
            ),
            'word/embeddings/oleObject1.bin': nativeStream(mtef),
        })
    }
    const mtef3 = Uint8Array.from([3, 1, 1, 3, 0x0a, 0x0a, 0x01, 0x12, 0x83, 0x78, 0x00, 0x00, 0x00])
    assert.deepEqual(await extract(equationDocx(mtef3, 'Equation.3'), '公式3.doc'), ['$x$'])
    const mtef5 = Uint8Array.from([5, 1, 0, 7, 0, 68, 83, 77, 84, 55, 0, 1, 1, 0, 2, 0, 131, 120, 0, 0, 0])
    assert.deepEqual(await extract(equationDocx(mtef5, 'Equation.DSMT4'), '公式5.doc'), ['$x$'])

    // 旧版 DOC 的公式对象编号不在 ObjectPool 目录顺序里，而是字段分隔符的 sprmCPicLocation。
    function legacyEquationDoc(mtef) {
        const text = '1. \x13EMBED Equation.3\x14\x01\x15'
        const body = new Uint8Array(4608)
        const word = new DataView(body.buffer)
        word.setUint16(10, 0, true)
        word.setUint32(0x4c, text.length, true)
        word.setUint32(0x1a2, 100, true)
        word.setUint32(250, 200, true)
        word.setUint32(254, 12, true)
        body.set(Buffer.from(text, 'utf16le'), 2048)
        const table = new Uint8Array(256)
        const tab = new DataView(table.buffer)
        tab.setUint8(100, 2)
        tab.setUint32(101, 16, true)
        tab.setUint32(105, 0, true)
        tab.setUint32(109, text.length, true)
        tab.setUint32(115, 2048, true)
        tab.setUint32(200, 2048, true)
        tab.setUint32(204, 4096, true)
        tab.setUint32(208, 8, true)
        word.setUint32(4096, 2048, true)
        word.setUint32(4100, 4096, true)
        word.setUint8(4104, 5)
        word.setUint8(4106, 6)
        word.setUint16(4107, 0x6a03, true)
        word.setInt32(4109, 1234567890, true)
        word.setUint8(4607, 1)
        const compound = CFB.utils.cfb_new()
        CFB.utils.cfb_add(compound, '/ObjectPool/_1234567890/Equation Native', nativeData(mtef))
        CFB.utils.cfb_add(compound, '/WordDocument', body)
        CFB.utils.cfb_add(compound, '/0Table', table)
        return CFB.write(compound, { type: 'buffer' })
    }
    assert.deepEqual(await extract(legacyEquationDoc(mtef3), '旧版公式.doc'), ['1. $x$'])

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
    console.log('伪装成 .doc 的 DOCX、旧版 Word 主文档及 MTEF 3/5 内嵌公式转换通过')
} finally {
    await browser.close()
}
