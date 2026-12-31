import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {permissions,features} from './membership.js'

const owner={id:'github-238653660',provider:'github',githubId:238653660}
const guest={id:'local-1',provider:'local',login:'Tsuki587'}
assert.equal(permissions({...guest,githubId:owner.githubId},null,false).owner,false)
assert.equal(permissions({...owner,githubId:123,login:'Tsuki587'}).owner,false)
assert.equal(permissions({...guest,github:{githubId:owner.githubId,login:'Tsuki587'}},null,false).owner,true)
assert.equal(permissions({...guest,github:{githubId:123,login:'Tsuki587'}},null,false).owner,false)
const grant={account:guest.id,features:['themes'],expires:Date.now()+100000}
for(const key of Object.keys(features)){
    assert.equal(permissions(owner,null,false).can(key),true)
    assert.equal(permissions(null).can(key),true)
    assert.equal(permissions(guest,grant,false).can(key),key==='themes')
    assert.equal(permissions(guest,{...grant,expires:0},false).can(key),false)
    assert.equal(permissions({...guest,id:'local-2'},grant,false).can(key),false)
}

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
const page=await browser.newPage({viewport:{width:1280,height:800},offline:true})
page.setDefaultTimeout(6500)
page.on('pageerror',e=>{console.error(e);process.exitCode=1})
const btn=name=>page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click()
const label=name=>page.getByLabel(name,{exact:true}).first()
const shows=text=>page.getByText(text,{exact:true}).first().waitFor()
const shot=async name=>{await page.waitForTimeout(540);await page.screenshot({path:'preview/'+name+'.png'})}
const nav=async(name,check)=>{
    const before=await page.locator('h1').first().textContent().catch(()=>'')
    await click(name)
    await page.waitForFunction(prev=>{
        const h1=document.querySelector('h1')
        return !document.querySelector('dialog[open]') && h1 && h1.textContent!==prev
    },before)
    if(check)await check()
    await btn('个人中心').waitFor()
}
const local=async(password,register=false)=>{
    await click('个人中心')
    await click('登录 / 注册')
    if(register)await click('邮箱注册')
    await label('邮箱').fill('Tsuki587@example.org')
    await label('密码').fill(password)
}
await mkdir('preview',{recursive:true})
try{
    // 用独立测试构建模拟邮件服务，不覆盖交付包，不发送真实邮件。
    const file = resolve('preview/mail-test.html')
    execFileSync(process.execPath,['build.mjs'],{env:{
        ...process.env, STUDYFLOW_OUTPUT:file, STUDYFLOW_MAIL_URL:'https://mail.invalid'
    }})
    let issued = false
    await page.route('https://mail.invalid/**',route=>{
        const req=route.request()
        const data=req.postDataJSON()
        assert.equal('password' in data,false)
        if(req.url().endsWith('/feedback')){
            assert.equal(data.type,'使用建议')
            assert.equal(data.body,'横屏调整建议')
            return route.fulfill({json:{ok:true}})
        }
        assert.equal(data.email,'tsuki587@example.org')
        if(req.url().endsWith('/code')){
            issued=true
            return route.fulfill({json:{ok:true}})
        }
        const ok=issued && data.code==='067890'
        if(ok)issued=false
        return route.fulfill({status:ok?200:400,json:{ok}})
    })
    await page.goto(pathToFileURL(file).href)
    await click('设置')
    await click('问题反馈')
    await click('使用建议')
    await page.locator('.feedbackBody').fill('横屏调整建议')
    await click('赞赏作者')
    await page.locator('.supportCard').waitFor()
    await click('问题反馈')
    await click('发送反馈')
    await page.getByText(/邮件服务已接受反馈/).waitFor()
    await click('个人中心')
    await shot('profile')
    await click('个性化与高级主题')
    await click('樱花粉')
    await shot('gallery')
    for(const name of ['森林绿','液态玻璃','深海蓝','极光紫']){
        await click(name)
        await click('学习首页')
        await shot('scene-'+name)
        await page.getByTitle('切换主题',{exact:true}).click()
        await click('个性化与高级主题')
    }
    await click('落樱')
    await click('虚线')
    await click('方格')
    await label('考试倒计时').uncheck()
    await label('上传壁纸').setInputFiles('preview/profile.png')
    await btn('移除壁纸').waitFor()
    await page.reload()
    await page.locator('.app.t9 .wallpaper').waitFor()
    assert.equal(await page.locator('.exams').count(),0)
    await click('继续刷题')
    await label('草稿纸').waitFor()
    assert.equal(await label('草稿纸').inputValue(),'1')
    await page.reload()
    await local('test-pass-1',true)
    await click('获取验证码')
    await page.getByText(/验证码已发往/).waitFor()
    await label('邮箱验证码').fill('111111')
    await click('注册邮箱账号')
    await page.getByText(/验证码错误或已过期/).waitFor()
    await label('邮箱验证码').fill('067890')
    await shot('login')
    await nav('注册邮箱账号')
    await page.locator('.app.t0').waitFor()
    await click('个人中心')
    await shows('免费体验')
    await click('编辑资料')
    await label('昵称').fill('本机用户')
    await label('上传头像').setInputFiles('preview/profile.png')
    await page.locator('.portrait img').waitFor()
    await click('保存资料')
    await page.locator('.identity img').waitFor()
    await click('更改本机密码')
    await label('密码').fill('test-pass-1')
    await label('新密码').fill('test-pass-2')
    await click('保存新密码')
    await page.locator('dialog').waitFor({state:'detached'})
    await nav('退出登录')
    await page.locator('.app.t9 .wallpaper').waitFor()
    await page.reload()
    await page.locator('.app.t9 .wallpaper').waitFor()
    await click('个人中心')
    await btn('登录 / 注册').waitFor()
    await click('学习首页')
    await local('test-pass-1')
    await click('登录邮箱账号')
    await shows('本机密码错误，请重新输入。')
    await label('密码').fill('test-pass-2')
    await nav('登录邮箱账号')
    await shows('本机用户')
    await click('个人中心')
    await nav('退出登录')
    await local('test-pass-1',true)
    await click('获取验证码')
    await shows('此邮箱在本机已有账号，请直接登录。')
    await page.getByTitle('关闭',{exact:true}).click()
    // 模拟 Android 原生桥，只在测试页面内返回虚构的登录响应。
    await page.addInitScript(()=>{
        window.StudyDevice={immersive(){},github(){},request(id,url,method,auth,body){
            let reply
            if(url==='https://github.com/login/device/code'&&new URLSearchParams(body).get('client_id')&&method==='POST'&&!auth){
                reply={device_code:'mock',user_code:'TEST-ONLY',expires_in:600,interval:.1}
            }else if(url==='https://github.com/login/oauth/access_token'&&new URLSearchParams(body).get('device_code')==='mock'&&!auth){
                reply=window.mockAuthorized?{access_token:'mock-test'}:{error:'authorization_pending'}
            }else if(url==='https://api.github.com/user'&&auth==='Bearer mock-test'&&method==='GET'){
                reply={id:238653660,login:'Tsuki587'}
            }else{throw Error('Unexpected request')}
            window.studyReply(id,{status:200,text:JSON.stringify(reply)})
        }}
    })
    await page.reload()
    await local('test-pass-2')
    await nav('登录邮箱账号')
    await click('个人中心')
    await click('绑定 GitHub')
    await click('前往授权并绑定 GitHub')
    await shows('TEST-ONLY')
    await page.waitForTimeout(260)
    await page.evaluate(() => { window.mockAuthorized = true })
    await click('已授权，检查结果')
    await page.locator('dialog').waitFor({state:'detached'})
    await click('个人中心')
    await shows('本机用户')
    await shows('@Tsuki587')
    await shows('永久会员')
    await shot('bound')
    await nav('退出登录')
    await page.reload()
    await local('test-pass-2')
    await nav('登录邮箱账号')
    await click('个人中心')
    await shows('@Tsuki587')
    await shows('永久会员')
    page.once('dialog',d=>d.accept())
    await nav('解除绑定 GitHub')
    await click('个人中心')
    await shows('免费体验')
    await btn('绑定 GitHub').waitFor()
    await nav('退出登录')
    await click('个人中心')
    await click('登录 / 注册')
    await click('使用 GitHub 登录')
    await shows('TEST-ONLY')
    await page.evaluate(() => {
        window.mockAuthorized = true
        window.dispatchEvent(new Event('studyflow:github-check'))
    })
    await page.locator('dialog').waitFor({state:'detached'})
    await click('个人中心')
    await shows('永久会员')
    await shot('owner-test')
    await page.setViewportSize({width:1024,height:640})
    await shot('owner-compact')
    await click('个性化与高级主题')
    await shot('gallery-compact')
    await page.evaluate(async()=>{
        const req=indexedDB.open('keyval-store')
        const database=await new Promise(resolve=>req.onsuccess=()=>resolve(req.result))
        const tx=database.transaction('keyval','readwrite')
        const store=tx.objectStore('keyval')
        const session=store.get('identity.session')
        session.onsuccess=()=>store.put({...session.result,expires:0},'identity.session')
        await new Promise(resolve=>tx.oncomplete=resolve)
    })
    await page.reload()
    await click('个人中心')
    await btn('登录 / 注册').waitFor()
    console.log('本机账号、改密、头像、登录隔离、会员授权、模拟 GitHub 登录、会话过期与外观通过')
}finally{await browser.close()}
