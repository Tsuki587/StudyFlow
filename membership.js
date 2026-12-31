// 身份来自登录流程，绝不从昵称、邮箱、题库备份或外观偏好判断会员。
// 正式商业化时在服务端验证权益后传入 grant，受限云服务也必须自行鉴权。
const ownerId = 238653660
const freePreview = true
export const features = {
    themes: '高级主题',
    wallpaper: '自定义壁纸',
    scenes: '动态背景',
    typography: '个性字体',
    layout: '首页布局',
    pens: '手写样式',
    badges: '个性徽章',
}

export function permissions(identity, grant, preview = freePreview) {
    const githubId =
        identity?.provider === 'github'
            ? identity.githubId
            : identity?.provider === 'local'
              ? identity.github?.githubId
              : null
    const owner = githubId === ownerId
    const subscribed = identity && grant?.account === identity.id && grant?.expires > Date.now()
    const plan = owner ? 'owner' : subscribed ? 'pro' : preview ? 'preview' : 'free'
    const enabled = new Set(owner || preview ? Object.keys(features) : subscribed ? grant.features : [])
    return {
        plan,
        owner,
        can: (feature) => enabled.has(feature),
        label: { owner: '永久会员', pro: 'Pro 会员', preview: '免费体验', free: '基础版' }[plan],
    }
}
