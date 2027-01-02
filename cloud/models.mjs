import { check } from './db.mjs'
import { qwenModels, preferred } from './qwen.mjs'
import { tasks } from './plans.mjs'

// 智谱标准 API 文档 https://docs.bigmodel.cn/cn/guide/models/free/glm-4.6v-flash
// 手写与题图携带图片。纯文字批改和题库识别只在两款文字模型间选择。
const images = new Set(['handwriting', 'formula'])

// 只允许部署者在 FC 环境变量中指定上游。后台只能选择已配置的模型。
export function models(env) {
    if (env.AI_PRESET === 'qwen') return qwenModels(env)
    if (env.AI_PRESET === 'glm-free') {
        if (!env.AI_KEY) return []
        return ['glm-4.7-flash', 'glm-4.5-flash', 'glm-4.6v-flash'].map((name) => ({
            name,
            url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
            key: env.AI_KEY,
            input: 0,
            output: 0,
            tasks: Object.keys(tasks).filter((task) => images.has(task) === (name === 'glm-4.6v-flash')),
        }))
    }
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

// 从数据库分配和部署预设算出实际使用的模型，后台预览和扣次账单共用同一规则。
function assigned(list, routes, task, preset) {
    const name = routes[task]
    if (preset === 'qwen') {
        const saved = list.find(p => p.name === name && p.tasks.includes(task))
        return saved || list.find(p => p.name === preferred(task))
    }
    if (preset === 'glm-free') {
        const allowed = list.filter((p) => p.tasks.includes(task))
        const initial = task === 'recognize' ? 'glm-4.5-flash' : allowed[0]?.name
        return allowed.find((p) => p.name === name) || allowed.find((p) => p.name === initial)
    }
    // 旧部署只有 grade 分配，首次升级时手写沿用原批改服务。
    const saved = name || (task === 'handwriting' && routes.grade)
    return saved ? list.find((p) => p.name === saved) : list[0]
}

// 只对服务端返回带凭证的完整模型对象。前端拿到的是下方白名单中的公开字段。
export async function selectModel(q, env, task) {
    const rows = await q('SELECT * FROM routes')
    const routes = Object.fromEntries(rows.map((r) => [r.task, r.model]))
    const model = assigned(models(env), routes, task, env.AI_PRESET)
    check(model, 503)
    return model
}

// 保存后台分配，返回各用途的有效模型。切换预设后，旧的视觉模型分配不能接收文字任务。
export async function routing(q, env, data) {
    const list = models(env)
    if (data) {
        const selected = list.find((p) => p.name === data.model)
        check(Object.hasOwn(tasks, data.task) && selected, 400)
        check(!selected.tasks || selected.tasks.includes(data.task), 400)
        await q(
            `INSERT INTO routes VALUES ($1,$2) ON CONFLICT(task) DO UPDATE SET model=$2`,
            data.task,
            data.model,
        )
    }
    const rows = await q('SELECT * FROM routes')
    const saved = Object.fromEntries(rows.map((r) => [r.task, r.model]))
    const routes = {}
    for (const task of Object.keys(tasks)) {
        routes[task] = assigned(list, saved, task, env.AI_PRESET)?.name
    }
    return {
        preset: env.AI_PRESET,
        models: list.map((p) => ({
            name: p.name,
            host: new URL(p.url).host,
            input: p.input,
            output: p.output,
            tasks: p.tasks,
        })),
        routes,
    }
}
