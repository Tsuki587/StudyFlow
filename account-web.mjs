import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'

// 浏览器独立文件无法跨域调用 GitHub 登录接口。仅为本机页面中转这两个固定请求。
const address = '127.0.0.1:4173'
const origin = 'http://' + address
const paths = ['/login/device/code', '/login/oauth/access_token']
createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.host !== address) {
        return res.writeHead(403).end()
    }
    if (req.method === 'GET' && req.url === '/') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        createReadStream('dist/StudyFlow.html')
            .on('error', () => res.writeHead(404).end('Run npm run build first'))
            .pipe(res)
        return
    }
    if (req.method !== 'POST' || req.headers.origin !== origin || !paths.includes(req.url)) {
        return res.writeHead(404).end()
    }
    try {
        let body = ''
        for await (const chunk of req) {
            body += chunk
            if (body.length > 2048) {
                return res.writeHead(413).end()
            }
        }
        const params = new URLSearchParams(body)
        const form = new URLSearchParams({ client_id: params.get('client_id') })
        if (req.url === paths[1]) {
            form.set('device_code', params.get('device_code'))
            form.set('grant_type', 'urn:ietf:params:oauth:grant-type:device_code')
        }
        const response = await fetch('https://github.com' + req.url, {
            method: 'POST',
            headers: { Accept: 'application/json' },
            body: form,
            redirect: 'error',
        })
        res.writeHead(response.status, { 'Content-Type': 'application/json' }).end(await response.text())
    } catch {
        res.writeHead(502).end()
    }
}).listen(4173, '127.0.0.1', () => console.log('StudyFlow · ' + origin))
