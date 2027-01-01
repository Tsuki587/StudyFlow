import pg from 'pg'
import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'

export const day = 86400000
export const owner = 238653660 // 沿用 StudyFlow 历史版本的 GitHub 数字 ID
export const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')
export const digest = (value) => createHash('sha256').update(value).digest('hex')
export const secret = () => randomBytes(32).toString('hex')

// 只把明确给用户的错误映射到 HTTP，数据库与上游异常不会回显。
export function check(ok, status) {
    if (!ok) throw Object.assign(Error('StudyFlow'), { status })
}

// SQL 全部使用位置参数。PG 与本地测试库共享同一份业务查询。
export function queries(client) {
    return async (sql, ...args) => (await client.query(sql, args)).rows
}

// 生产库由 PGHOST / PGDATABASE / PGUSER / PGPASSWORD 指定，FC 多实例共用。
// node-postgres.com/features/transactions 要求事务内只使用同一个连接。
export function database() {
    pg.types.setTypeParser(20, Number) // int8，存储毫秒时间和 GitHub ID
    const pool = new pg.Pool({ max: 4, connectionTimeoutMillis: 5000, statement_timeout: 10000 })
    pool.on('error', () => console.error('数据库空闲连接中断'))
    async function tx(work) {
        const client = await pool.connect()
        try {
            await client.query('BEGIN')
            const result = await work(queries(client))
            await client.query('COMMIT')
            return result
        } catch (error) {
            await client.query('ROLLBACK')
            throw error
        } finally {
            client.release()
        }
    }
    // 首次冷启动串行建表，防止多个实例同时创建同名索引。
    let ready
    function init() {
        ready ??= tx(async (q) => {
            await q('SELECT pg_advisory_xact_lock(238653660)')
            await q(schema)
        }).catch((error) => {
            ready = undefined
            throw error
        })
        return ready
    }
    return { q: queries(pool), tx, init, close: () => pool.end() }
}

// 固定时间窗计数由数据库原子更新，跨 FC 实例生效。
export async function limit(q, key, max) {
    const now = Date.now()
    const [row] = await q(
        `INSERT INTO limits VALUES ($1,$2,1)
        ON CONFLICT (key) DO UPDATE SET hits=limits.hits+1 RETURNING hits`,
        key + ':' + Math.floor(now / 60000),
        now + 60000,
    )
    check(row.hits <= max, 429)
}
