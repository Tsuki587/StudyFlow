import { build } from 'esbuild'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'

// 内嵌中文 PDF 字符映射，离线打开单文件时也能读到非嵌入编码。
const maps = {}
const base = 'node_modules/pdfjs-dist/cmaps/'
for (const file of await readdir(base)) {
    if (file.endsWith('.bcmap')) {
        maps[file.slice(0, -6)] = (await readFile(base + file)).toString('base64')
    }
}
// 在独立 worker 内直接读取打包的语言模型。Worker 不依赖网络和浏览器缓存。
const langs = {}
for (const lang of ['chi_sim', 'eng']) {
    const dir = 'node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/'
    langs[lang] = (await readFile(dir + lang + '.traineddata.gz')).toString('base64')
}
const worker = [
    await readFile('node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'utf8'),
    'const trained=' + JSON.stringify(langs) + ';',
    'self.fetch=async url=>new Response(Uint8Array.from(atob(trained[url.split("/").pop().split(".")[0]]),c=>c.charCodeAt(0)));',
    await readFile('node_modules/tesseract.js/dist/worker.min.js', 'utf8'),
].join('\n')
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const result = await build({
    entryPoints: ['app.jsx'],
    bundle: true,
    write: false,
    minify: true,
    jsx: 'automatic',
    outfile: 'study.js',
    define: {
        APP_VERSION: JSON.stringify(pkg.version),
        STUDYFLOW_CLOUD_URL: JSON.stringify(process.env.STUDYFLOW_CLOUD_URL || ''),
        GITHUB_CLIENT_ID: JSON.stringify(process.env.STUDYFLOW_GITHUB_CLIENT_ID || 'Ov23liOIqqco0Wcrrpqe'),
        CMAPS: JSON.stringify(maps),
        OCR_SOURCE: JSON.stringify(worker),
    },
    loader: { '.jpg': 'dataurl', '.svg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' },
    legalComments: 'inline',
})
const [js, css] = result.outputFiles
const packages = [
    'fflate',
    'pdfjs-dist',
    'pdfjs-dist/cmaps',
    'react',
    'react-dom',
    'lucide-react',
    'scheduler',
    'cfb',
    'katex',
    'markdown-it',
    'markdown-it-cjk-friendly',
    'entities',
    'linkify-it',
    'mdurl',
    'tesseract.js-core',
    'wmf-emf-renderer',
]
const notices = await Promise.all(
    packages.map(async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8'))),
)
notices.push(await readFile('node_modules/tesseract.js/LICENSE.md', 'utf8'))
notices.push(await readFile('node_modules/punycode.js/LICENSE-MIT.txt', 'utf8'))
notices.push(await readFile('node_modules/uc.micro/LICENSE.txt', 'utf8'))
notices.push(await readFile('node_modules/get-east-asian-width/license', 'utf8'))
notices.push(await readFile('third-party/OpenMAIC-LICENSE.txt', 'utf8'))
notices.push(await readFile('third-party/GenOffice-LICENSE.txt', 'utf8'))
notices.push(await readFile('third-party/GenOffice-NOTICE.txt', 'utf8'))
notices.push(
    'mtef-v3.ts: THU-MAIC/OpenMAIC PR #1411 (MIT)\nmtef-v5.ts: genspark-ai/genoffice PR #2916 (Apache-2.0)',
)
notices.push('idb-keyval and Tesseract traineddata (chi_sim, eng) — Apache-2.0')
await mkdir('dist', { recursive: true })
await writeFile(
    'dist/StudyFlow.html',
    `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>StudyFlow · 学习空间</title></head>
<body>${await readFile('launch.html', 'utf8')}
<style>${css.text}</style><div id="root"></div><script>${js.text.replaceAll(/<\/script/gi, '<\\/script')}</script>
<template id="licenses">${notices.join('\n').replaceAll('<', '&lt;')}</template></body></html>`,
)
