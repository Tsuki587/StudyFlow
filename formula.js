import { ask } from './ai'
import { cloudTask, hosted } from './cloud-client'
import { formulaPrompt, formulaResult } from './cloud/formula.mjs'

// 题图按页发送，返回的公式和选项仍由导入预览确认。保留题库原有的答案和解析。
export async function recognizeFormula(model, images, q) {
    const hint = q.source.hint != null
    const data = {
        images,
        type: q.type,
        hint,
        locked: Boolean(hint || q.answer || q.opts.length >= 2),
        options: q.opts.every(Boolean) ? q.opts.length : 0,
    }
    if (model === hosted) return cloudTask({ task: 'formula', ...data })
    const output = await ask(model, formulaPrompt(data), 'recognize', 1)
    return formulaResult(output, data)
}
