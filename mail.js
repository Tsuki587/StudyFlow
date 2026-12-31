import { request } from './network'

// 只有公开的服务地址进入安装包，邮件供应商的凭据只在服务器上使用。
export async function mail(action, data) {
    if (!MAIL_SERVICE) throw Error('邮箱验证服务尚未开通。可先使用 GitHub 登录，或继续在游客空间学习。')
    const response = await request(MAIL_SERVICE + '/' + action, 'POST', '', JSON.stringify(data), '')
    if (response.status === 429) throw Error('请求过于频繁，请稍后再试。')
    if (response.status === 400 && action === 'verify') throw Error('验证码错误或已过期，请检查邮箱后重试。')
    if (response.status === 400 && action === 'feedback') throw Error('请检查反馈内容和回复邮箱。')
    if (response.status !== 200 || JSON.parse(response.text).ok !== true) {
        throw Error('邮件服务暂时不可用，请检查网络后再试。')
    }
}
