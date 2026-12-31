import { memo, useEffect, useState } from 'react'
import { ImagePlus, Check, Palette, ChevronLeft, PenLine, LayoutGrid, Type } from 'lucide-react'
import { Glass } from './Glass'
import { picture } from './Profile'
import { Landscape } from './Landscape'

const themes = [
    '极简白',
    '纸上时光',
    '墨白',
    '灵动',
    '青柠',
    '液态玻璃',
    '樱花粉',
    '深海蓝',
    '森林绿',
    '极光紫',
]
const families = [
    '',
    '"Noto Serif CJK SC",SimSun,serif',
    '"Kaiti SC",KaiTi,cursive',
    'monospace',
    'StudyCustom',
]
const widgets = ['学习概览', '继续学习', '今日复习', '考试倒计时', '专注计时']

export function useAppearance(saved, profile, rights, now) {
    const [system, setSystem] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
    useEffect(() => {
        const media = matchMedia('(prefers-color-scheme: dark)')
        const change = () => setSystem(media.matches)
        media.addEventListener('change', change)
        return () => media.removeEventListener('change', change)
    }, [])
    const pref = { ...saved }
    const hour = new Date(now).getHours()
    if (pref.night === 1) pref.dark = system
    if (pref.night === 2) pref.dark = hour >= 19 || hour < 7
    if (!rights.can('themes') && pref.theme >= 5) pref.theme = 0
    if (!rights.can('scenes')) pref.weather = 0
    if (!rights.can('layout')) Object.assign(pref, { hidden: [], reverse: false })
    if (!rights.can('pens'))
        Object.assign(pref, { penColor: '', penSize: 2, penStyle: 0, penOnly: false, paper: 0 })
    const wallpaper = rights.can('wallpaper') && profile.wallpaper
    const font = rights.can('typography') && pref.family
    useEffect(() => {
        if (font !== 4 || !profile.fontData) return
        let active = true
        const face = new FontFace('StudyCustom', profile.fontData)
        face.load()
            .then(() => {
                if (active) document.fonts.add(face)
            })
            .catch(() => alert('自定义字体载入失败。'))
        return () => {
            active = false
            document.fonts.delete(face)
        }
    }, [font, profile.fontData])
    const style = { '--opacity': (pref.opacity ?? 84) + '%', fontFamily: families[font] || undefined }
    if (pref.accent) style['--blue'] = pref.accent
    return { pref, style, wallpaper }
}

const Weather = memo(function Weather({ mode }) {
    if (!mode) return null
    return (
        <div aria-hidden="true" className={'weather weather' + mode}>
            {Array.from({ length: 36 }, (_, i) => (
                <i
                    key={i}
                    style={{
                        left: ((i * 31) % 110) + '%',
                        top: mode === 4 ? ((i * i * 17) % 100) + '%' : undefined,
                        animationDelay: -((i * 2.71) % 12) + 's',
                        animationDuration:
                            (mode === 1 ? 1 + (i % 5) / 6 : mode === 4 ? 2 + (i % 4) : 7 + (i % 7)) + 's',
                    }}
                />
            ))}
        </div>
    )
})
export function Backdrop({ pref, wallpaper }) {
    return (
        <>
            {wallpaper && (
                <div
                    className="wallpaper"
                    aria-hidden="true"
                    style={{ backgroundImage: 'url(' + wallpaper + ')' }}
                />
            )}
            <Weather mode={pref.weather} />
        </>
    )
}
export function ThemePicker({ pref, setPref, go, open, rights }) {
    return (
        <>
            <Glass
                label="界面主题"
                items={themes.slice(0, 5)}
                index={pref.theme < 5 ? pref.theme : -1}
                onPick={(theme) => setPref({ ...pref, theme })}
            />
            {rights.can('themes') && (
                <Glass
                    label="高级主题"
                    items={themes.slice(5)}
                    index={pref.theme >= 5 ? pref.theme - 5 : -1}
                    onPick={(i) => setPref({ ...pref, theme: i + 5 })}
                />
            )}
            <button
                className="soft"
                onClick={() => {
                    open('')
                    go(8)
                }}
            >
                <Palette />
                个性化与高级主题
            </button>
        </>
    )
}

export function Appearance({ pref, setPref, profile, edit, rights, go }) {
    const [busy, wait] = useState(false)
    const hidden = pref.hidden || []
    const update = (changes) => setPref({ ...pref, ...changes })
    async function upload(e, font) {
        const file = e.target.files[0]
        e.target.value = ''
        if (!file) return
        wait(true)
        try {
            if (font) {
                const fontData = await file.arrayBuffer()
                await new FontFace('StudyCustom', fontData).load()
                await edit({ fontData, fontName: file.name })
                update({ family: 4 })
            } else await edit({ wallpaper: await picture(file, 2400) })
        } catch (e) {
            alert('未能使用该文件。' + e.message)
        } finally {
            wait(false)
        }
    }
    function choose(key, label, items) {
        return (
            <Glass label={label} items={items} index={pref[key] || 0} onPick={(i) => update({ [key]: i })} />
        )
    }
    return (
        <div className="stack appearance">
            <section className="panel stack">
                <div className="line">
                    <h2>主题画廊</h2>
                    <span className="tag">{rights.label}</span>
                    <div className="grow" />
                    <button className="accent" onClick={() => go(7)}>
                        <ChevronLeft />
                        个人中心
                    </button>
                </div>
                <div className="gallery">
                    {themes.slice(0, rights.can('themes') ? 10 : 5).map((name, i) => (
                        <button
                            key={name}
                            aria-pressed={pref.theme === i}
                            onClick={() => update({ theme: i })}
                        >
                            <span className={'thumb t' + i}>
                                {i >= 5 ? (
                                    <Landscape theme={i} />
                                ) : (
                                    <span className="miniWindow">
                                        <i />
                                        <i />
                                        <i />
                                    </span>
                                )}
                            </span>
                            <span>{name}</span>
                            {pref.theme === i && <Check />}
                        </button>
                    ))}
                </div>
            </section>
            <div className="options">
                <section className="panel stack">
                    <h2 className="line">
                        <Palette />
                        背景与外观
                    </h2>
                    {choose('night', '明暗切换', ['手动切换', '跟随系统', '定时夜间'])}
                    {pref.night === 2 && <small>每天 19:00 至次日 7:00 使用深色模式。</small>}
                    <div className="line wrap">
                        强调色
                        <input
                            type="color"
                            aria-label="强调色"
                            value={pref.accent || '#326df4'}
                            onChange={(e) => update({ accent: e.target.value })}
                        />
                        <button className="soft" onClick={() => update({ accent: '' })}>
                            跟随主题
                        </button>
                    </div>
                    {rights.can('wallpaper') && (
                        <>
                            <div className="line wrap">
                                <label className="file soft">
                                    <ImagePlus />
                                    {profile.wallpaper ? '更换壁纸' : '上传壁纸'}
                                    <input
                                        hidden
                                        disabled={busy}
                                        type="file"
                                        aria-label="上传壁纸"
                                        accept="image/png,image/jpeg,image/webp"
                                        onChange={(e) => upload(e, false)}
                                    />
                                </label>
                                {profile.wallpaper ? (
                                    <button
                                        onClick={() => edit({ wallpaper: '' }).catch((e) => alert(e.message))}
                                    >
                                        移除壁纸
                                    </button>
                                ) : (
                                    <small>仅保存在本机 · 最大 10 MB</small>
                                )}
                            </div>
                            <label className="line">
                                卡片不透明度
                                <input
                                    className="grow"
                                    type="range"
                                    min="50"
                                    max="100"
                                    value={pref.opacity ?? 84}
                                    onChange={(e) => update({ opacity: +e.target.value })}
                                />
                                {pref.opacity ?? 84}%
                            </label>
                        </>
                    )}
                    {rights.can('scenes') && (
                        <>
                            <b>动态背景</b>
                            {choose('weather', '动态背景', ['静止', '细雨', '飘雪', '落樱', '星光'])}
                        </>
                    )}
                </section>
                <section className="panel stack">
                    {rights.can('typography') && (
                        <>
                            <h2 className="line">
                                <Type />
                                阅读字体
                            </h2>
                            {choose('family', '阅读字体', [
                                '默认',
                                '宋体',
                                '楷体',
                                '等宽',
                                ...(profile.fontData ? ['自定义'] : []),
                            ])}
                            <div className="line wrap">
                                <label className="file soft">
                                    导入字体
                                    <input
                                        hidden
                                        disabled={busy}
                                        type="file"
                                        aria-label="导入字体"
                                        accept=".otf,.ttf,.woff,.woff2"
                                        onChange={(e) => upload(e, true)}
                                    />
                                </label>
                                <small className="grow">
                                    {profile.fontName || '预设字体依设备而定，可导入 TTF / OTF / WOFF'}
                                </small>
                                {profile.fontData && (
                                    <button
                                        onClick={async () => {
                                            try {
                                                await edit({ fontData: null, fontName: '' })
                                                update({ family: 0 })
                                            } catch (e) {
                                                alert(e.message)
                                            }
                                        }}
                                    >
                                        移除字体
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                    {rights.can('pens') && (
                        <>
                            <h2 className="line">
                                <PenLine />
                                默认手写笔
                            </h2>
                            {choose('penStyle', '笔迹样式', ['实线', '虚线', '荧光'])}
                            <div className="line wrap">
                                <input
                                    aria-label="默认笔色"
                                    type="color"
                                    value={pref.penColor || (pref.dark ? '#78baff' : '#285fe8')}
                                    onChange={(e) => update({ penColor: e.target.value })}
                                />
                                <select
                                    aria-label="默认笔宽"
                                    value={pref.penSize || 2}
                                    onChange={(e) => update({ penSize: +e.target.value })}
                                >
                                    {[1, 2, 4, 6].map((n) => (
                                        <option key={n} value={n}>
                                            {n} px
                                        </option>
                                    ))}
                                </select>
                                <label className="line">
                                    <input
                                        type="checkbox"
                                        checked={!!pref.penOnly}
                                        onChange={(e) => update({ penOnly: e.target.checked })}
                                    />
                                    仅手写笔
                                </label>
                                <button onClick={() => update({ penColor: '' })}>自动笔色</button>
                            </div>
                            {choose('paper', '默认草稿纸', ['点阵', '方格', '横线', '白纸', '米黄'])}
                        </>
                    )}
                </section>
            </div>
            {rights.can('layout') && (
                <section className="panel stack">
                    <h2 className="line">
                        <LayoutGrid />
                        首页布局
                    </h2>
                    <div className="line wrap">
                        {widgets.map((name, i) => (
                            <label className="line" key={name}>
                                <input
                                    type="checkbox"
                                    checked={!hidden.includes(i)}
                                    onChange={(e) =>
                                        update({
                                            hidden: e.target.checked
                                                ? hidden.filter((x) => x !== i)
                                                : [...hidden, i],
                                        })
                                    }
                                />
                                {name}
                            </label>
                        ))}
                        <label className="line">
                            <input
                                type="checkbox"
                                checked={!!pref.reverse}
                                onChange={(e) => update({ reverse: e.target.checked })}
                            />
                            交换左右栏
                        </label>
                    </div>
                </section>
            )}
        </div>
    )
}
