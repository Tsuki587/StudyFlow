import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { unzipSync } from 'fflate'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir, readFile, writeFile, mkdtempDisposable } from 'node:fs/promises'
import assert from 'node:assert/strict'

// 在项目外解压部署包，通过 PostgreSQL 网络协议验证生产驱动、连接池、首次建表和事务。
const work = await mkdtempDisposable(join(tmpdir(), 'studyflow-'))
const engine = await PGlite.create()
const socket = new PGLiteSocketServer({ db: engine, port: 0, host: '127.0.0.1' })
await socket.start()
let db
try {
    const files = unzipSync(await readFile(new URL('../dist/StudyFlow-FC.zip', import.meta.url)))
    assert(files['server.mjs'] && files['admin.html'])
    for (const [name, data] of Object.entries(files)) {
        assert(!/\.env|pglite|test\.mjs/.test(name))
        const file = join(work.path, name)
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, data)
    }
    const moduleFile = (name) => import(pathToFileURL(join(work.path, name + '.mjs')).href)
    const { service } = await moduleFile('api')
    const checkServer = service({}, {}, fetch).listen(0, '127.0.0.1')
    await new Promise((resolve) => checkServer.once('listening', resolve))
    try {
        const base = 'http://127.0.0.1:' + checkServer.address().port
        const html = await (await fetch(base + '/admin')).text()
        assert(html.includes('手机') || html.includes('检查部署'))
        assert(!html.includes('/* SCRIPT */'))
        assert.equal((await (await fetch(base + '/health')).json()).database, 'missing')
    } finally {
        checkServer.close()
    }
    const { database } = await moduleFile('db')
    const { issue, redeem } = await moduleFile('members')
    const [host, port] = socket.getServerConn().split(':')
    Object.assign(process.env, {
        PGHOST: host,
        PGPORT: port,
        PGUSER: 'postgres',
        PGDATABASE: 'postgres',
        PGPASSWORD: 'local-test',
        PGSSLMODE: 'disable',
    })
    db = database()
    await db.init()
    await db.q("INSERT INTO users VALUES (7,'reader',1)")
    const batch = await issue(db, { plan: 'month', valid: 30, count: 1 })
    const me = await redeem(db, 7, { code: batch.codes[0] })
    assert.equal(me.balance, 500)
    console.log('PASS 独立 ZIP · pg 网络连接、冷启动建表、发卡与兑换')
} finally {
    await db?.close()
    await socket.stop()
    await engine.close()
    await work.remove()
}
