import { build } from 'esbuild'
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
await mkdir('../dist', { recursive: true })
const js = await build({
    absWorkingDir: process.cwd(),
    entryPoints: ['admin.js'],
    bundle: true,
    write: false,
    minify: true,
})
const html = (await readFile('admin.html', 'utf8'))
    .replace('/* STYLE */', await readFile('admin.css', 'utf8'))
    .replace('/* SCRIPT */', () => js.outputFiles[0].text.replaceAll('</script', '<\\/script'))
await writeFile('../dist/StudyFlow-Admin.html', html)

// 白名单组装上传包，不打包开发依赖、测试文件、管理页面和本机环境变量。
const files = { 'admin.html': new TextEncoder().encode(html) }
async function add(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = dir + '/' + entry.name
        if (entry.isDirectory()) await add(path)
        else if (entry.isFile() && !entry.name.startsWith('.env'))
            files[path] = new Uint8Array(await readFile(path))
    }
}
for (const name of [
    'server.mjs',
    'db.mjs',
    'schema.sql',
    'plans.mjs',
    'quotes.mjs',
    'members.mjs',
    'auth.mjs',
    'api.mjs',
    'ai.mjs',
    'models.mjs',
    'qwen.mjs',
    'qwen-body.mjs',
    'formula.mjs',
    'tutor.mjs',
    'package.json',
    'package-lock.json',
])
    files[name] = new Uint8Array(await readFile(name))
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'))
for (const [path, dep] of Object.entries(lock.packages)) {
    if (path && !dep.dev && !dep.optional) await add(path)
}
await writeFile('../dist/StudyFlow-FC.zip', zipSync(files))
