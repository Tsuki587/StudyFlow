import { modal, toast } from './feedback.js'
import { cloudPost, connected, hosted } from './cloud-client'
import { labelOf, loadAI } from './ai'

// 返回本次实际使用的服务名称。云端会话只存在于内存，密钥不会进入提示。
export function aiName(id) {
    if (id === hosted) return 'StudyFlow 云端 AI'
    const profile = loadAI().profiles.find((p) => p.id === id)
    return profile ? labelOf(profile) : ''
}

export function previewText(text, limit = 360) {
    const value = String(text || '').trim()
    return value.length > limit ? value.slice(0, limit) + '\n…' : value
}

// AI 请求统一先展示发送范围、实际模型、请求次数和云端实时余额。
// 自配接口由服务商按 token 计费，客户端不编造金额；云端按每次成功请求扣一次。
export async function confirmAI({
    title = 'AI 辅助',
    action = '确认继续',
    quantity,
    work,
    scope,
    content,
    model,
    requests = 1,
    note,
}) {
    const name = aiName(model)
    if (!name) {
        toast('请先连接云端会员，或在高级设置中配置 AI 模型。')
        return false
    }
    const session = model === hosted ? connected() : null
    if (model === hosted && !session) {
        toast('云端授权已失效，请到个人中心重新连接会员。')
        return false
    }
    let member = null
    let failure = ''
    if (session) {
        try {
            member = await cloudPost(session, 'me')
        } catch (e) {
            failure = e.message
        }
    }
    const remaining = session
        ? failure
            ? '暂时未能读取（' + failure + '）'
            : member.unlimited
              ? '会员期内不限次数'
              : member.balance + ' 次'
        : '不适用（使用自配接口，不扣 StudyFlow 云端次数）'
    const estimate = session
        ? requests +
          ' 次云端请求；' +
          (member
              ? member.unlimited
                  ? '当前会员不限次数，不扣可用次数'
                  : '按服务端规则每次成功请求扣 1 次'
              : '额度规则以服务端实时校验为准')
        : '不扣 StudyFlow 云端次数；' + name + '可能按实际用量收费，客户端无法准确预估'
    const lines = [
        '处理数量：' + quantity,
        '处理内容：' + work,
        '发送范围：' + scope,
        '模型/服务：' + name + (session ? '（' + session.host + '）' : ''),
        '预计额度：' + estimate,
        '当前剩余额度：' + remaining,
        content ? '\n本次处理内容：\n' + previewText(content) : '',
        note ? '\n' + note : '',
    ].filter(Boolean)
    return modal(title, lines.join('\n'), action, 'info', undefined, '暂不使用')
}
