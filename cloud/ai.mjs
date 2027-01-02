import { tutorPrompt, tutorResult } from './tutor.mjs'
import { check, owner, limit } from './db.mjs'
import { tasks } from './plans.mjs'
import { configure } from './qwen-body.mjs'
import { requestQwen, rates } from './qwen.mjs'
import { selectModel } from './models.mjs'
import { formulaPrompt, formulaResult, kinds } from './formula.mjs'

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
    const tariff = model.tasks && model.name.startsWith('qwen') ? rates(model, input) : model
    const price = (input * Number(tariff.input) + output * Number(tariff.output)) / 1e6
    await db.tx(async (q) => {
        const [row] = await q(
            `UPDATE calls SET state=$1,input=$2,output=$3,cost=$4,model=$7
            WHERE uid=$5 AND request=$6 AND state='pending' RETURNING credit`,
            ok ? 'success' : 'failed',
            input ?? null,
            output ?? null,
            Number.isFinite(price) ? price : null,
            uid,
            request,
            model.name,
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

const isTutor = (task) => task === 'bank' || task === 'grade' || task === 'handwriting'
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

// 根据实际图片内容区分手写与文字批改。老版本 App 提交的两类请求都叫 grade。
function promptFor(data) {
    if (isTutor(data.task)) return tutorPrompt(data)
    if (data.task !== 'formula') return prepare(data)
    const { images, type } = data
    check(Number.isInteger(type) && kinds[type], 400)
    check(Array.isArray(images) && images.length, 400)
    for (const image of images) {
        check(typeof image === 'string' && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(image), 400)
    }
    return formulaPrompt(data)
}

// 仅将固定分类传回客户端。供应商原文可能带密钥、题目或账号信息。
function failure(error, status) {
    if (error.name === 'TimeoutError' || status === 504) return 'timeout'
    if (!status) return 'network'
    if (status === 401 || status === 403) return 'auth'
    if (status === 429) return 'limit'
    if (status === 400 || status === 404) return 'model'
    if (status === 200) return 'format'
    return 'upstream'
}

// 使用标准 Chat Completions。智谱 Flash 关闭长思考，给 FC 和 Android 留出回传时间。
// https://docs.bigmodel.cn/cn/guide/models/free/glm-4.7-flash
function options(model, prompt, preset, task, signal) {
    const body = { model: model.name, messages: prompt, max_tokens: 4096 }
    if (preset === 'qwen') configure(body, task)
    const flash = /^glm-4\.(5|7|6v)-flash$/i.test(model.name)
    const image = prompt.some((m) => Array.isArray(m.content))
    if (flash || (image && /^glm-4\.6v/i.test(model.name))) body.thinking = { type: 'disabled' }
    // 智谱 Base64 示例把原始编码置于 image_url.url。保留跨页顺序，最后附文字说明。
    // 自配兼容服务继续使用带 MIME 类型的 data URL。
    if (image && preset === 'glm-free') {
        const user = prompt.at(-1)
        const text = user.content.filter((part) => part.type === 'text')
        const parts = user.content.filter((part) => part.type === 'image_url')
        user.content = parts.map((part) => ({
            type: 'image_url',
            image_url: { url: part.image_url.url.slice('data:image/jpeg;base64,'.length) },
        }))
        user.content.push(...text)
    }
    return {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { Authorization: 'Bearer ' + model.key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    }
}

// 按原任务核对结果，题图和会员任务返回结构化字段。格式不合格走同一笔退款。
function parse(choice, data) {
    check(choice.finish_reason !== 'length', 502)
    const text = choice.message.content
    if (data.task === 'formula') return formulaResult(text, data)
    if (isTutor(data.task)) return tutorResult(text, data)
    check(valid(text, data), 502)
    return text
}

export async function complete(db, uid, data, env, send) {
    const { task, request } = data
    check(Object.hasOwn(tasks, task) && typeof request === 'string' && /^[\w-]{12,80}$/.test(request), 400)
    if (task === 'grade' || task === 'handwriting') {
        data = { ...data, task: data.picture ? 'handwriting' : 'grade' }
    }
    const prompt = promptFor(data)
    let model = await selectModel(db.q, env, data.task)
    await reserve(db, uid, data, model.name)
    let reply, result, content
    // 预扣一次，每次实际请求更新记账模型。读取完整响应后再归还排队槽。
    async function invoke(target, signal) {
        model = target
        reply = undefined
        reply = await send(model.url, options(model, prompt, env.AI_PRESET, data.task, signal))
        if (reply.ok) result = await reply.json()
        return reply
    }
    try {
        if (env.AI_PRESET === 'qwen') await requestQwen(env, model, data, invoke)
        else await invoke(model, AbortSignal.timeout(75000))
        check(reply.ok, 502)
        content = parse(result.choices[0], data)
    } catch (error) {
        await settle(db, uid, request, model, false, result?.usage)
        const reason = failure(error, reply?.status)
        console.error('AI 请求失败', data.task, reason, reply?.status)
        throw Object.assign(Error('StudyFlow'), { status: 502, reason })
    }
    await settle(db, uid, request, model, true, result.usage)
    return { content }
}
