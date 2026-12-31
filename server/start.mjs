import { mailServer } from './mail-server.mjs'

const { RESEND_API_KEY, STUDYFLOW_FROM, PORT, STUDYFLOW_PROXY } = process.env
if (!RESEND_API_KEY || !STUDYFLOW_FROM) throw Error('请配置 RESEND_API_KEY 和 STUDYFLOW_FROM。')

// https://resend.com/docs/api-reference/emails/send-email
async function send(message) {
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: STUDYFLOW_FROM, ...message }),
        signal: AbortSignal.timeout(15000),
    })
    if (!response.ok || !(await response.json()).id) throw Error('邮件服务未接受请求。')
}
const port = Number(PORT || 8787)
mailServer({ send, now: Date.now, proxy: STUDYFLOW_PROXY === '1' }).listen(port, '127.0.0.1', () => {
    console.log('StudyFlow 邮件服务已启动，监听 127.0.0.1 端口 ' + port)
})
