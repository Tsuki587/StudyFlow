import { tutorPrompt, tutorResult } from './tutor.mjs'
import { check, owner, limit } from './db.mjs'
import { tasks } from './plans.mjs'

// 只允许部署者在 FC 环境变量中指定上游。后台只能选择已配置的模型。
function models(env) {
    if (!env.AI_URL || !env.AI_MODEL || !env.AI_KEY) return []
    const list = [
        {
            url: env.AI_URL,
            name: env.AI_MODEL,
            key: env.AI_KEY,
            input: env.INPUT_PRICE,
            output: env.OUTPUT_PRICE,
        },
        ...JSON.parse(env.AI_EXTRA || '[]'),
    ]
    check(new Set(list.map((p) => p.name)).size === list.length, 503)
    for (const p of list) {
        const url = new URL(p.url)
        check(
            url.protocol === 'https:' && !url.username && !url.password && !url.search && p.name && p.key,
            503,
        )
    }
    return list
}

export async function routing(q, env, data) {
    const list = models(env)
    if (data) {
        check(Object.hasOwn(tasks, data.task) && list.some((p) => p.name === data.model), 400)
        await q(
            `INSERT INTO routes VALUES ($1,$2) ON CONFLICT(task) DO UPDATE SET model=$2`,
            data.task,
            data.model,
        )
    }
    const routes = await q('SELECT * FROM routes')
    return {
        models: list.map((p) => ({
            name: p.name,
            host: new URL(p.url).host,
            input: p.input,
            output: p.output,
        })),
        routes: Object.fromEntries(routes.map((row) => [row.task, row.model])),
    }
}

// 持用户行锁完成预扣和去重，调用外部模型时释放连接。中断的预扣由下一次请求回收。
export async function recover(db, uid) {
    await db.tx(async (q) => {
        await q('SELECT id FROM users WHERE id=$1 FOR UPDATE', uid)
        const lost = await q(
            `UPDATE calls SET state='failed' WHERE uid=$1 AND state='pending'
            AND created<$2 RETURNING credit`,
            uid,
            Date.now() - 120000,
        )
        for (const row of lost) await q('UPDATE credits SET used=used-1 WHERE id=$1', row.credit)
    })
}

async function reserve(db, uid, data, model) {
    await limit(db.q, 'ai:' + uid, 20)
    await recover(db, uid)
    await db.tx(async (q) => {
        await q('SELECT id FROM users WHERE id=$1 FOR UPDATE', uid)
        const seen = await q('SELECT 1 FROM calls WHERE uid=$1 AND request=$2', uid, data.request)
        check(!seen.length, 409)
        const busy = await q("SELECT 1 FROM calls WHERE uid=$1 AND state='pending'", uid)
        check(!busy.length, 429)
        const now = Date.now()
        if (uid !== owner && isTutor(data.task)) {
            const grants = await q(
                'SELECT 1 FROM grants WHERE uid=$1 AND member=1 AND begins<=$2 AND ends>$2 AND cancelled IS NULL LIMIT 1',
                uid,
                now,
            )
            check(grants.length, 403)
        }
        let credit = null
        if (uid !== owner) {
            const [bucket] = await q(
                `SELECT c.id FROM credits c JOIN grants g ON g.id=c.grant_id
                WHERE uid=$1 AND cancelled IS NULL AND c.begins<=$2 AND c.ends>$2 AND used<total
                ORDER BY c.ends,c.id LIMIT 1 FOR UPDATE OF c`,
                uid,
                now,
            )
            check(bucket, 402)
            credit = bucket.id
            await q('UPDATE credits SET used=used+1 WHERE id=$1', credit)
        }
        await q(
            `INSERT INTO calls(uid,request,credit,task,model,created,state)
            VALUES($1,$2,$3,$4,$5,$6,'pending')`,
            uid,
            data.request,
            credit,
            data.task,
            model,
            now,
        )
    })
}

// 上游按百万 token 人民币报价估算。缺少价格或用量时保留 NULL，避免误报零成本。
async function settle(db, uid, request, model, ok, usage) {
    const input = usage?.prompt_tokens
    const output = usage?.completion_tokens
    const price = (input * Number(model.input) + output * Number(model.output)) / 1e6
    await db.tx(async (q) => {
        const [row] = await q(
            `UPDATE calls SET state=$1,input=$2,output=$3,cost=$4
            WHERE uid=$5 AND request=$6 AND state='pending' RETURNING credit`,
            ok ? 'success' : 'failed',
            input ?? null,
            output ?? null,
            Number.isFinite(price) ? price : null,
            uid,
            request,
        )
        check(row, 409)
        if (!ok && row.credit) await q('UPDATE credits SET used=used-1 WHERE id=$1', row.credit)
    })
}

// 和 recognition.js、Services.jsx 一致，识别/补全必须能按原始题号逐个对齐。
function valid(text, data) {
    if (typeof text !== 'string' || !text.trim()) return false
    if (data.task === 'chat') return true
    const rows = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1))
    if (!Array.isArray(rows) || !rows.length || rows.length > 10) return false
    if (data.count && (rows.length !== data.count || !rows.every((_, i) => rows.some((r) => r.id === i + 1))))
        return false
    return rows.every((r) => {
        if (typeof r.answer !== 'string' || typeof r.why !== 'string') return false
        if (data.task === 'generate' && data.count) return true
        if (!r.text?.trim() || !Array.isArray(r.opts) || r.opts.some((v) => typeof v !== 'string'))
            return false
        return (
            data.task === 'generate' ||
            ((data.count || r.id === 1) && Number.isInteger(r.type) && r.type >= 0 && r.type <= 8)
        )
    })
}

const isTutor = (task) => task === 'bank' || task === 'grade'
function prepare({ task, messages, count }) {
    check(task === 'chat' || (Number.isInteger(count) && count >= 0 && count <= 10), 400)
    check(
        Array.isArray(messages) &&
            messages.length &&
            messages.every(
                (m) => ['system', 'user', 'assistant'].includes(m?.role) && typeof m.content === 'string',
            ),
        400,
    )
    const prompt = messages.map(({ role, content }) => ({ role, content }))
    check(JSON.stringify(prompt).length <= 32000, 413)
    return prompt
}

export async function complete(db, uid, data, env, send) {
    const { task, request } = data
    check(Object.hasOwn(tasks, task) && typeof request === 'string' && /^[\w-]{12,80}$/.test(request), 400)
    const prompt = isTutor(task) ? tutorPrompt(data) : prepare(data)
    const [route] = await db.q('SELECT model FROM routes WHERE task=$1', task)
    const list = models(env)
    const model = route ? list.find((p) => p.name === route.model) : list[0]
    check(model, 503)
    await reserve(db, uid, data, model.name)
    let result, content
    try {
        const body = { model: model.name, messages: prompt, max_tokens: 4096 }
        // GLM-4.6V 系列默认开启思考模式；识图批改不需要深度思考。
        // 按智谱官方文档在含图片的请求中关闭，避免长推理拖慢批改。
        const image = prompt.some(
            (message) =>
                Array.isArray(message.content) &&
                message.content.some((part) => part.type === 'image_url'),
        )
        if (image && /^glm-4\.6v/i.test(model.name)) body.thinking = { type: 'disabled' }
        const reply = await send(model.url, {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(75000),
            headers: { Authorization: 'Bearer ' + model.key, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        })
        check(reply.ok, 502)
        result = await reply.json()
        const choice = result.choices[0]
        check(choice.finish_reason !== 'length', 502)
        content = choice.message.content
        if (isTutor(task)) content = tutorResult(content, data)
        else check(valid(content, data), 502)
    } catch {
        await settle(db, uid, request, model, false, result?.usage)
        check(false, 502)
    }
    await settle(db, uid, request, model, true, result.usage)
    return { content }
}
