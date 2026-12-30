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
const result = await build({
    entryPoints: ['app.jsx'],
    bundle: true,
    write: false,
    minify: true,
    jsx: 'automatic',
    outfile: 'study.js',
    define: { CMAPS: JSON.stringify(maps) },
    loader: { '.svg': 'dataurl' },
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
]
const notices = await Promise.all(
    packages.map(async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8'))),
)
await mkdir('dist', { recursive: true })
await writeFile(
    'dist/StudyFlow.html',
    `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>StudyFlow · 学习空间</title><style>${css.text}</style></head>
<body><div id="root"></div><script>${js.text.replaceAll(/<\/script/gi, '<\\/script')}</script>
<template id="licenses">${notices.join('\n').replaceAll('<', '&lt;')}</template></body></html>`,
)
