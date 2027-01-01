import { MathText } from './Documents'
import { useState } from 'react'
import { Download, RefreshCw, ExternalLink, ShieldCheck } from 'lucide-react'
import { request } from './network'
import {
    CURRENT_VERSION,
    DEFAULT_FEED,
    FALLBACK_FEED,
    formatBytes,
    loadUpdatePrefs,
    openExternal,
    parseRelease,
    safeHttps,
    saveUpdatePrefs,
} from './updater'

export async function checkUpdate(currentVersion = CURRENT_VERSION, customFeed = '') {
    const custom = (customFeed || loadUpdatePrefs().feed || '').trim()
    // 国内优先走 Gitee 发布源，访问失败再用 GitHub 兜底；手填更新源只使用自己填的地址。
    const feeds = custom ? [custom] : [DEFAULT_FEED, FALLBACK_FEED]
    let failure
    for (const feed of feeds) {
        const valid = safeHttps(feed)
        if (!valid) {
            throw Error('请填写有效的 HTTPS 更新地址。')
        }
        try {
            const response = await request(valid, 'GET', '', '', '')
            if (response.status === 404) {
                throw Error('暂未发布任何正式版本。')
            }
            if (response.status !== 200) {
                throw Error('检查更新失败，状态码 ' + response.status)
            }
            let data
            try {
                data = JSON.parse(response.text)
            } catch {
                throw Error('更新接口返回的数据无法解析。')
            }
            const info = parseRelease(data, currentVersion)
            saveUpdatePrefs({ lastCheck: Date.now() })
            return info
        } catch (e) {
            failure = e
        }
    }
    throw failure
}

export function UpdateSection({ updateInfo, setUpdateInfo, open }) {
    const [prefs, setPrefs] = useState(() => loadUpdatePrefs())
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')
    function patch(changes) {
        setPrefs(saveUpdatePrefs(changes))
    }
    async function check() {
        setBusy(true)
        setMessage('')
        try {
            const info = await checkUpdate(CURRENT_VERSION, prefs.feed)
            setUpdateInfo(info.hasUpdate ? info : null)
            if (info.hasUpdate) {
                open('update', info)
                setMessage('发现新版本 v' + info.version)
            } else {
                setMessage('当前已是最新版本（v' + CURRENT_VERSION + '）。')
            }
        } catch (e) {
            setMessage(e.message || '检查更新失败，请稍后重试。')
        } finally {
            setBusy(false)
        }
    }
    const native = (() => {
        try {
            return JSON.parse(globalThis.StudyDevice?.appVersion?.() || '{}')
        } catch {
            return {}
        }
    })()
    return (
        <section className="panel stack">
            <div className="line wrap">
                <h2 className="grow">应用更新</h2>
                <span className="tag">
                    v{CURRENT_VERSION}
                    {native.versionCode ? ' (' + native.versionCode + ')' : ''}
                </span>
            </div>
            <p>维护后从发布源拉取已签名的最新安装包，升级时保留本地题库、笔迹与账号数据。</p>
            <div className="line wrap">
                <button className="primary" disabled={busy} onClick={check}>
                    <RefreshCw size={17} />
                    {busy ? '正在检查…' : '检查更新'}
                </button>
                {updateInfo?.hasUpdate && (
                    <button className="soft" onClick={() => open('update', updateInfo)}>
                        <Download size={17} />
                        查看 v{updateInfo.version}
                    </button>
                )}
                <label className="line">
                    <input
                        type="checkbox"
                        checked={prefs.auto}
                        onChange={(e) => patch({ auto: e.target.checked })}
                    />
                    启动时自动检查（仅客户端）
                </label>
            </div>
            {message && <p role="status">{message}</p>}
            <details>
                <summary>高级：自定义更新源</summary>
                <div className="stack" style={{ marginTop: 12 }}>
                    <label className="line wrap">
                        更新地址
                        <input
                            className="grow"
                            type="url"
                            placeholder={DEFAULT_FEED}
                            value={prefs.feed}
                            onChange={(e) => patch({ feed: e.target.value })}
                        />
                    </label>
                    <small>留空优先使用 Gitee Releases，访问失败时回退 GitHub Releases；也可填自定义 HTTPS update.json 镜像地址。</small>
                </div>
            </details>
        </section>
    )
}

export function UpdateDialog({ data, updateState, setUpdateState, open }) {
    const info = data
    const native = Boolean(globalThis.StudyDevice?.downloadUpdate)
    const phase = updateState?.phase || ''
    const busy = phase === 'checking' || phase === 'downloading' || phase === 'verifying'
    const ratio =
        updateState?.total > 0 ? Math.min(100, Math.round((updateState.received / updateState.total) * 100)) : 0
    function startDownload() {
        setUpdateState({ phase: 'downloading', received: 0, total: info.size || 0, message: '正在启动下载…' })
        globalThis.StudyDevice.downloadUpdate(info.url || '', info.sha256 || '', info.sha256Url || '')
    }
    function installCached() {
        globalThis.StudyDevice.installCachedUpdate()
    }
    function dismiss() {
        saveUpdatePrefs({ dismissed: info.version })
        open('')
    }
    return (
        <div className="stack updateDialog">
            <div className="line wrap">
                <strong>
                    v{info.currentVersion} → v{info.version}
                </strong>
                {info.size > 0 && <span className="tag">{formatBytes(info.size)}</span>}
                <span className="tag line">
                    <ShieldCheck size={14} />
                    {info.sha256 || info.sha256Url ? 'SHA-256 与签名校验' : '签名校验'}
                </span>
            </div>
            {info.notes ? (
                <div className="releaseNotes"><MathText text={info.notes} full /></div>
            ) : (
                <p>包含稳定性改进与功能更新，升级后本地学习数据不受影响。</p>
            )}
            {busy && (
                <div className="stack" style={{ gap: 6 }}>
                    <progress className="updateBar" value={ratio} max={100} />
                    <small>
                        {updateState.message}
                        {updateState.total > 0
                            ? ` · ${formatBytes(updateState.received)} / ${formatBytes(updateState.total)} (${ratio}%)`
                            : updateState.received > 0
                              ? ' · ' + formatBytes(updateState.received)
                              : ''}
                    </small>
                </div>
            )}
            {!busy && updateState?.message && (
                <p role={phase === 'error' ? 'alert' : 'status'}>{updateState.message}</p>
            )}
            <div className="line wrap">
                {native && info.url ? (
                    phase === 'permission' || phase === 'ready' ? (
                        <button className="primary" onClick={installCached}>
                            <Download size={17} />
                            安装更新
                        </button>
                    ) : (
                        <button className="primary" disabled={busy} onClick={startDownload}>
                            <Download size={17} />
                            {busy ? (phase === 'verifying' ? '正在校验…' : '正在下载…') : '下载并安装'}
                        </button>
                    )
                ) : (
                    (info.url || info.pageUrl) && (
                        <button className="primary" onClick={() => openExternal(info.url || info.pageUrl)}>
                            <ExternalLink size={17} />
                            {info.url ? '下载安装包' : '打开发布页'}
                        </button>
                    )
                )}
                {info.pageUrl && native && info.url && (
                    <button className="soft" onClick={() => openExternal(info.pageUrl)}>
                        <ExternalLink size={17} />
                        发布页
                    </button>
                )}
                <div className="grow" />
                <button onClick={dismiss}>暂不提醒</button>
            </div>
        </div>
    )
}
