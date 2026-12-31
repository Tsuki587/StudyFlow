export const DEFAULT_FEED = 'https://gitee.com/api/v5/repos/uscguobin/study-flow/releases/latest'
export const FALLBACK_FEED = 'https://api.github.com/repos/Tsuki587/StudyFlow/releases/latest'
export const CURRENT_VERSION = typeof APP_VERSION === 'string' ? APP_VERSION : '0.3.0'
const PREF_KEY = 'studyflow.update'
const CHECK_INTERVAL = 6 * 60 * 60 * 1000

export function loadUpdatePrefs() {
    try {
        return {
            auto: true,
            feed: '',
            lastCheck: 0,
            dismissed: '',
            ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}'),
        }
    } catch {
        return { auto: true, feed: '', lastCheck: 0, dismissed: '' }
    }
}

export function saveUpdatePrefs(patch) {
    const next = { ...loadUpdatePrefs(), ...patch }
    try {
        localStorage.setItem(PREF_KEY, JSON.stringify(next))
    } catch {
        // 忽略存储配额错误，不阻断正常使用。
    }
    return next
}

export function shouldAutoCheck(now = Date.now()) {
    const prefs = loadUpdatePrefs()
    return Boolean(globalThis.StudyDevice?.downloadUpdate && prefs.auto && now - prefs.lastCheck >= CHECK_INTERVAL)
}

function parseVersion(value) {
    const raw = String(value || '')
        .trim()
        .replace(/^v/i, '')
    const match = raw.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/)
    if (!match) return null
    return {
        parts: [Number(match[1]), Number(match[2]), Number(match[3])],
        pre: match[4] || '',
    }
}

export function compareVersions(a, b) {
    const left = parseVersion(a)
    const right = parseVersion(b)
    if (!left || !right) return 0
    for (let i = 0; i < 3; i++) {
        if (left.parts[i] !== right.parts[i]) {
            return left.parts[i] < right.parts[i] ? -1 : 1
        }
    }
    if (left.pre === right.pre) return 0
    if (!left.pre) return 1
    if (!right.pre) return -1
    return left.pre < right.pre ? -1 : 1
}

export function safeHttps(value) {
    if (!value) return ''
    try {
        const parsed = new URL(value)
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return ''
        return parsed.href
    } catch {
        return ''
    }
}

function cleanHash(value) {
    const raw = String(value || '')
        .trim()
        .replace(/^sha256:/i, '')
        .toLowerCase()
    return /^[0-9a-f]{64}$/.test(raw) ? raw : ''
}

export function parseRelease(data, currentVersion = CURRENT_VERSION) {
    if (!data || typeof data !== 'object') {
        throw Error('更新信息格式无法识别。')
    }
    // 支持 GitHub Releases API 与自定义 update.json 两种格式。
    const isGithub = Array.isArray(data.assets)
    if (isGithub && (data.draft || data.prerelease)) {
        return { hasUpdate: false, currentVersion, version: currentVersion, notes: '', url: '', pageUrl: '', size: 0, sha256: '', sha256Url: '' }
    }
    const version = String((isGithub ? data.tag_name : data.version) || '')
        .trim()
        .replace(/^v/i, '')
    if (!parseVersion(version)) {
        throw Error('远端版本号无效。')
    }
    let url = ''
    let size = 0
    let sha256 = ''
    let sha256Url = ''
    let pageUrl = safeHttps(isGithub ? data.html_url : data.pageUrl)
    if (isGithub) {
        const apks = data.assets.filter((a) => typeof a?.name === 'string' && /\.apk$/i.test(a.name))
        const asset = apks.find((a) => a.name.toLowerCase() === 'studyflow.apk') || apks[0]
        if (asset) {
            url = safeHttps(asset.browser_download_url)
            size = Number(asset.size) || 0
            sha256 = cleanHash(asset.digest)
            const sidecar = data.assets.find(
                (a) => typeof a?.name === 'string' && a.name.toLowerCase() === asset.name.toLowerCase() + '.sha256',
            )
            if (sidecar) sha256Url = safeHttps(sidecar.browser_download_url)
        }
    } else {
        url = safeHttps(data.url)
        size = Number(data.size) || 0
        sha256 = cleanHash(data.sha256)
        sha256Url = safeHttps(data.sha256Url)
    }
    const hasUpdate = compareVersions(version, currentVersion) > 0
    if (hasUpdate && !url && !pageUrl) {
        throw Error('检测到新版本，但未找到有效的 HTTPS 安装包地址。')
    }
    return {
        hasUpdate,
        currentVersion,
        version,
        notes: String((isGithub ? data.body : data.notes) || '').trim(),
        url,
        pageUrl,
        size,
        sha256,
        sha256Url,
    }
}

export function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return ''
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

export function openExternal(url) {
    const valid = safeHttps(url)
    if (!valid) return
    if (globalThis.StudyDevice?.openUrl) {
        globalThis.StudyDevice.openUrl(valid)
    } else {
        window.open(valid, '_blank', 'noopener,noreferrer')
    }
}
