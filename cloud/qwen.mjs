import { setTimeout as sleep } from 'node:timers/promises'
import { tasks } from './plans.mjs'
import { check } from './db.mjs'

const main = 'qwen3.7-flash'
const backup = 'qwen3.5-flash'
const ocr = 'qwen-vl-ocr'

// 北京地域业务空间专属地址。与旧 AI_KEY 分离，切预设时不用覆盖其他供应商密钥。
// https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope
export function qwenModels(env) {
    const id = env.QWEN_WORKSPACE?.trim()
    if (!id || !env.QWEN_KEY) return []
    check(/^[a-z0-9-]+$/i.test(id), 503)
    const url = 'https://' + id + '.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions'
    return [
        { name: main, input: 0.2, output: 0.8, tasks: Object.keys(tasks) },
        { name: backup, input: 0.2, output: 2, tasks: Object.keys(tasks) },
        { name: ocr, input: 0.3, output: 0.5, tasks: ['formula'] },
    ].map((model) => ({ ...model, url, key: env.QWEN_KEY }))
}

// 题图按单题上传。跨页题交给能联合理解多张图的 Flash，避免逐页 OCR 拆断题干。
export function preferred(task) {
    return task === 'formula' ? ocr : main
}

// 北京地域实时调用的阶梯价按整次输入长度选档，单位元/百万 Token。
// https://help.aliyun.com/zh/model-studio/qwen3-7-flash
// https://help.aliyun.com/zh/model-studio/qwen3-5-flash
// https://help.aliyun.com/zh/model-studio/qwenvl-ocr
export function rates(model, input) {
    if (model.name === main && input > 32768) {
        return input > 262144 ? { input: 1.2, output: 4.8 } : { input: 0.6, output: 2.4 }
    }
    if (model.name === backup && input > 131072) {
        return input > 262144 ? { input: 1.2, output: 12 } : { input: 0.8, output: 8 }
    }
    return model
}

// OCR 使用单条 user 消息，图像在前、提取指令与 JSON 字段约定在后。
// https://help.aliyun.com/zh/model-studio/qwen-vl-ocr
export function configure(body, task) {
    if (body.model !== ocr) {
        body.enable_thinking = task === 'grade' || task === 'handwriting'
        return
    }
    const [system, user] = body.messages
    const [instruction, image] = user.content
    body.messages = [
        {
            role: 'user',
            content: [
                image,
                {
                    type: 'text',
                    text: system.content + instruction.text,
                },
            ],
        },
    ]
}

// 一个 FC 实例共享四个执行槽。排队、重试和切换模型共用原请求的 75 秒时限。
const waiting = []
let active = 0
function acquire(signal) {
    if (active < 4) {
        active++
        return
    }
    return new Promise((resolve, reject) => {
        function cancel() {
            waiting.splice(waiting.indexOf(start), 1)
            reject(signal.reason)
        }
        function start() {
            signal.removeEventListener('abort', cancel)
            resolve()
        }
        waiting.push(start)
        signal.addEventListener('abort', cancel, { once: true })
    })
}

// 仅对明确的拒绝响应重试，不对已生成但格式不合格的结果重复发起付费调用。
export async function requestQwen(env, selected, data, send) {
    const list = qwenModels(env)
    const find = (name) => list.find((model) => model.name === name)
    const model = selected.name === ocr && data.images.length > 1 ? find(main) : selected
    const signal = AbortSignal.timeout(75000)
    await acquire(signal)
    try {
        let reply = await send(model, signal)
        if (reply.status === 429) {
            await reply.body?.cancel()
            await sleep(1000)
            signal.throwIfAborted()
            reply = await send(model, signal)
        }
        if (reply.status !== 429 && reply.status < 500) return reply
        await reply.body?.cancel()
        return await send(find(model.name === main ? backup : main), signal)
    } finally {
        if (waiting.length) waiting.shift()()
        else active--
    }
}
