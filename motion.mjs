import gif from 'gifenc'
import { PNG } from 'pngjs'
import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'

// 以固定的浏览器时钟采集真实 DOM，每帧记录镜片位置和折射强度。
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    offline: true,
    deviceScaleFactor: 1.5,
})
const encoder = gif.GIFEncoder()
await mkdir('preview', { recursive: true })
await page.clock.install({ time: new Date('2026-12-30T08:00:00Z') })
await page.clock.pauseAt(new Date('2026-12-30T08:00:01Z'))
await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
await page.clock.runFor(100)
await page.getByTitle('切换主题').dispatchEvent('click')
await page.clock.runFor(100)
const clip = { x: 320, y: 300, width: 640, height: 200 }
async function frame(delay, name) {
    const buffer = await page.screenshot({ clip })
    if (name) {
        await writeFile('preview/' + name + '.png', buffer)
    }
    const { data, width, height } = PNG.sync.read(buffer)
    const palette = gif.quantize(data, 256)
    encoder.writeFrame(gif.applyPalette(data, palette), width, height, { palette, delay })
}
await frame(550, 'rest')
for (const theme of ['青柠', '纸上时光', '灵动', '极简白']) {
    await page.getByRole('button', { name: theme, exact: true }).dispatchEvent('click')
    const values = []
    for (let i = 1; i <= 14; i++) {
        await page.clock.runFor(40)
        const scale = await page.locator('dialog feDisplacementMap').getAttribute('scale')
        values.push(Math.round(Number(scale)))
        await frame(i === 14 ? 580 : 40, theme === '青柠' && i === 4 ? 'refraction' : '')
    }
    console.log(theme, values.join(' '))
}
encoder.finish()
await writeFile('preview/Glass.gif', encoder.bytes())
await browser.close()
