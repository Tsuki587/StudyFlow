import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { compareVersions, parseRelease, formatBytes } from './updater.js'

assert.equal(compareVersions('v0.3.0', '0.3.1'), -1)
assert.equal(compareVersions('0.10.0', '0.2.9'), 1)
assert.equal(compareVersions('v0.3.0', '0.3.0'), 0)
assert.equal(compareVersions('0.3.0-beta.1', '0.3.0'), -1)
assert.equal(formatBytes(512 * 1024), '512 KB')
assert.equal(formatBytes(9 * 1024 * 1024), '9.0 MB')

const sha = 'a'.repeat(64)
const gh = parseRelease(
    {
        tag_name: 'v0.3.1',
        body: '修复若干问题',
        html_url: 'https://github.com/Tsuki587/StudyFlow/releases/tag/v0.3.1',
        draft: false,
        prerelease: false,
        assets: [
            {
                name: 'StudyFlow.apk',
                size: 9123456,
                digest: 'sha256:' + sha,
                browser_download_url:
                    'https://github.com/Tsuki587/StudyFlow/releases/download/v0.3.1/StudyFlow.apk',
            },
            {
                name: 'StudyFlow.apk.sha256',
                browser_download_url:
                    'https://github.com/Tsuki587/StudyFlow/releases/download/v0.3.1/StudyFlow.apk.sha256',
            },
        ],
    },
    '0.3.0',
)
assert.equal(gh.hasUpdate, true)
assert.equal(gh.version, '0.3.1')
assert.equal(gh.sha256, sha)
assert.equal(gh.size, 9123456)
assert.equal(gh.sha256Url.endsWith('StudyFlow.apk.sha256'), true)

const draft = parseRelease({ tag_name: 'v9.9.9', draft: true, assets: [] }, '0.3.0')
assert.equal(draft.hasUpdate, false)

const custom = parseRelease(
    {
        version: '0.4.0',
        notes: '自定义镜像',
        url: 'https://cdn.example.org/StudyFlow.apk',
        sha256: sha,
        size: 1024000,
    },
    '0.3.0',
)
assert.equal(custom.hasUpdate, true)
assert.equal(custom.version, '0.4.0')
assert.equal(custom.url, 'https://cdn.example.org/StudyFlow.apk')

assert.throws(() => parseRelease({ version: '0.5.0', url: 'http://insecure.example/StudyFlow.apk' }, '0.3.0'))

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, offline: true })
page.setDefaultTimeout(6500)
page.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
})
await mkdir('preview', { recursive: true })
try {
    await page.addInitScript((hash) => {
        window.__calls = []
        window.StudyDevice = {
            immersive() {},
            appVersion() {
                return JSON.stringify({ versionName: '0.3.2', versionCode: 5 })
            },
            request(id, url) {
                if (url === 'https://api.github.com/repos/Tsuki587/StudyFlow/releases/latest') {
                    const body = JSON.stringify({
                        tag_name: 'v0.3.3',
                        body: '1. 优化离线更新体验\n2. 修复侧栏显示问题',
                        html_url: 'https://github.com/Tsuki587/StudyFlow/releases/tag/v0.3.3',
                        assets: [
                            {
                                name: 'StudyFlow.apk',
                                size: 9000000,
                                digest: 'sha256:' + hash,
                                browser_download_url:
                                    'https://github.com/Tsuki587/StudyFlow/releases/download/v0.3.3/StudyFlow.apk',
                            },
                        ],
                    })
                    setTimeout(() => window.studyReply(id, { status: 200, text: body }), 20)
                    return
                }
                if (url === 'https://empty.invalid/latest') {
                    setTimeout(() => window.studyReply(id, { status: 404, text: '' }), 20)
                    return
                }
                setTimeout(() => window.studyReply(id, { status: 0, text: '' }), 20)
            },
            downloadUpdate(url, expectedSha, shaUrl) {
                window.__calls.push(['download', url, expectedSha, shaUrl])
                setTimeout(
                    () =>
                        window.studyUpdateProgress({
                            phase: 'downloading',
                            received: 4500000,
                            total: 9000000,
                            message: '正在下载安装包…',
                        }),
                    20,
                )
            },
            installCachedUpdate() {
                window.__calls.push(['install'])
            },
        }
    }, sha)

    await page.goto(pathToFileURL(resolve('dist/StudyFlow.html')).href)
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByText('应用更新', { exact: true }).waitFor()
    await page.getByText('v0.3.2 (5)', { exact: true }).waitFor()
    await page.getByRole('button', { name: '检查更新', exact: true }).click()
    await page.getByRole('dialog').waitFor()
    await page.getByText('v0.3.2 → v0.3.3', { exact: true }).waitFor()
    await page.getByRole('button', { name: '下载并安装', exact: true }).click()
    await page.getByText(/50%/).waitFor()
    await page.screenshot({ path: 'preview/update.png' })
    await page.evaluate(() =>
        window.studyUpdateProgress({
            phase: 'permission',
            received: 0,
            total: 0,
            message: '请先允许 StudyFlow「安装未知应用」，返回后再点「安装更新」。',
        }),
    )
    await page.getByRole('button', { name: '安装更新', exact: true }).click()
    const calls = await page.evaluate(() => window.__calls)
    assert.equal(calls.length, 2)
    assert.equal(calls[0][0], 'download')
    assert.equal(calls[0][2], sha)
    assert.equal(calls[1][0], 'install')
    await page.getByTitle('关闭', { exact: true }).click()
    await page.getByRole('button', { name: '新版本 v0.3.3', exact: true }).waitFor()
    await page.getByText('高级：自定义更新源').click()
    await page.getByLabel('更新地址').fill('https://empty.invalid/latest')
    await page.getByRole('button', { name: '检查更新', exact: true }).click()
    await page.getByText('暂未发布任何正式版本。', { exact: true }).waitFor()
    console.log('版本比较、Release 解析、SHA-256 校验参数、下载进度、授权安装与空版本提示通过')
} finally {
    await browser.close()
}
