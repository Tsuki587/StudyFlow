import { strToU8, zipSync } from 'fflate'

// 单工作表 OOXML。inlineStr 将兑换码按文本保存，保留前导零并避免公式解释。
export function workbook(rows) {
    const ns = 'http://schemas.openxmlformats.org/'
    const sheet = ns + 'spreadsheetml/2006/main'
    const links = ns + 'officeDocument/2006/relationships'
    const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
    function rel(type, target) {
        return strToU8(
            `<Relationships xmlns="` +
                ns +
                `package/2006/relationships">
            <Relationship Id="rId1" Type="` +
                links +
                '/' +
                type +
                `" Target="` +
                target +
                `"/></Relationships>`,
        )
    }
    function cell(value) {
        const text = String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
        return '<c t="inlineStr"><is><t>' + text + '</t></is></c>'
    }
    const body = rows.map((row) => '<row>' + row.map(cell).join('') + '</row>').join('')
    return zipSync({
        '[Content_Types].xml': strToU8(
            `<Types xmlns="` +
                ns +
                `package/2006/content-types">
            <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
            <Override PartName="/xl/workbook.xml" ContentType="` +
                mime +
                `sheet.main+xml"/>
            <Override PartName="/xl/worksheets/sheet1.xml" ContentType="` +
                mime +
                `worksheet+xml"/></Types>`,
        ),
        '_rels/.rels': rel('officeDocument', 'xl/workbook.xml'),
        'xl/workbook.xml': strToU8(
            `<workbook xmlns="` +
                sheet +
                `" xmlns:r="` +
                links +
                `">
            <sheets><sheet name="兑换码" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        ),
        'xl/_rels/workbook.xml.rels': rel('worksheet', 'worksheets/sheet1.xml'),
        'xl/worksheets/sheet1.xml': strToU8(
            `<worksheet xmlns="` +
                sheet +
                `">
            <cols><col min="1" max="4" width="45" customWidth="1"/></cols><sheetData>` +
                body +
                '</sheetData></worksheet>',
        ),
    })
}
