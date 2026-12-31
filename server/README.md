# StudyFlow 邮件服务

服务为新邮箱账号验证邮箱所有权，并把应用内反馈投递至 guo.bin.ee@outlook.com。已有账号仍在各设备本地登录。服务端只接收注册邮箱和验证码，或者反馈类型、正文、版本和用户自填的回复邮箱。

## 部署

1. 在 Resend 中验证发信域名，创建发信密钥。将 `RESEND_API_KEY` 和 `STUDYFLOW_FROM` 作为服务器进程的环境变量，后者填写已验证域名下的发件地址。密钥仅在服务端使用。[Resend 发信接口](https://resend.com/docs/api-reference/emails/send-email)
2. 使用 Node.js 24，在此目录运行 `node mail-test.mjs` 做离线自测，再用 `node start.mjs` 启动单个进程。无需额外依赖。默认监听 `127.0.0.1:8787`，可用 `PORT` 修改。
3. 在同机 HTTPS 反向代理中将 `/code`、`/verify` 和 `/feedback` 转发至此进程。下面的 Nginx 示例适用于直接对外的独立域名，放入已启用 HTTPS 的 server 块内。将服务进程变量 `STUDYFLOW_PROXY` 设为 `1`，让应用按代理写入的客户端 IP 限频。

```nginx
location / {
    proxy_set_header X-Real-IP $remote_addr;
    proxy_pass http://127.0.0.1:8787;
}
```

验证码 6 位，10 分钟有效，成功或累计输错 5 次后失效。每个邮箱每分钟可发一封，每 24 小时最多 12 封。每个 IP 每 10 分钟可申请 10 次并提交 3 条反馈。反馈限 2000 字符。内存中的验证码和计数会在服务进程重启时清空。服务端成功表示邮件服务商接受了投递请求，最终送达状态可在服务商后台查看。

## 接入客户端

在 StudyFlow 项目根目录用 PowerShell 设置公开地址并重建安装包。将示例地址换成实际 HTTPS 地址。赞赏图片支持 PNG 或 JPEG，也可以只设置 `STUDYFLOW_SPONSOR_URL` 作为公开 HTTPS 赞赏链接。

```powershell
$env:STUDYFLOW_MAIL_URL = 'https://mail.example.org'
$env:STUDYFLOW_SPONSOR_IMAGE = 'D:\StudyFlowAssets\sponsor.png'
npm.cmd run build
& ./android/build.ps1
```

未配置邮件服务的安装包会在注册页说明服务状态，反馈页使用系统邮件应用。未配置赞赏码和链接时，可通过邮件向作者索取赞赏码。发布替换已安装的客户端时，需要沿用原签名并递增版本号。
