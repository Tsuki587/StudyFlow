import { useEffect, useRef, useId } from 'react'

// 以圆角矩形到边缘的距离生成法线。R/G 分别存水平和垂直采样偏移，
// 中心为中性灰，边缘往内采样。镜片滑动过程中始终复用这一张位移图。
function lensMap(w, h, r) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    const data = ctx.createImageData(w, h)
    for (let p = 0; p < w * h; p++) {
        const x = (p % w) + 0.5 - w / 2
        const y = Math.floor(p / w) + 0.5 - h / 2
        const dx = Math.max(0, Math.abs(x) - w / 2 + r) * Math.sign(x)
        const dy = Math.max(0, Math.abs(y) - h / 2 + r) * Math.sign(y)
        const d = Math.hypot(dx, dy)
        const bend = (Math.sin(Math.min(1, d / r) ** 2.8 * 1.55) * 109) / (d || 1)
        data.data.set([128 - dx * bend, 128 - dy * bend, 0, 255], p * 4)
    }
    ctx.putImageData(data, 0, 0)
    return canvas.toDataURL()
}

// 标签轨道有两层，镜片下方的副本随镜片反向平移，坐标始终与原轨道一致。
// 只在容器变宽或标签数量变化时更新镜片大小，逐帧移动无需重建滤镜。
export function Glass({ labels, items, index, onPick, vertical = false, label }) {
    const rail = useRef()
    const pos = useRef(null)
    const id = 'lens' + useId().replace(/\W/g, '')
    useEffect(() => {
        const el = rail.current
        const glass = el.querySelector('.lens')
        const face = el.querySelector('.under')
        const buttons = el.firstElementChild.children
        let raf
        function move(animate) {
            const target = buttons[index < 0 ? 0 : index]
            const { offsetWidth: w, offsetHeight: h } = target
            const end = vertical ? target.offsetTop : target.offsetLeft
            const start = animate ? pos.current : end
            const t0 = performance.now()
            const lens = el.querySelector('feDisplacementMap')
            const img = el.querySelector('feImage')
            const radius = Math.min(h / 2, vertical ? 15 : 24)
            if (img.getAttribute('width') != w || img.getAttribute('height') != h) {
                img.setAttribute('width', w)
                img.setAttribute('height', h)
                img.setAttribute('href', lensMap(w, h, radius))
            }
            Object.assign(glass.style, { width: w + 'px', height: h + 'px', borderRadius: radius + 'px' })
            Object.assign(face.style, { width: el.clientWidth + 'px', height: el.clientHeight + 'px' })
            cancelAnimationFrame(raf)
            function tick(now) {
                // rAF 时间戳取帧开始时间，可能早于同一帧中记录的 t0。
                const t = Math.min(1, Math.max(0, now - t0) / 520)
                const u = 1 - (1 - t) ** 2 * (1 + 2 * t) * Math.cos(2.12 * t)
                const v = start + (end - start) * u
                const speed = start === end ? 0 : Math.sin(Math.PI * t)
                lens.setAttribute('scale', 4 + 14 * speed)
                const axis = vertical ? 'Y' : 'X'
                pos.current = v
                // 表面跟随速度轻微拉长，同时把折射图层缩回原坐标系。
                const stretch = 1 + 0.115 * speed
                glass.style.transform = `translate${axis}(${v}px) scale${axis}(${stretch})`
                face.parentElement.style.transform = `scale${axis}(${(1 + 0.05 * speed) / stretch})`
                face.style.transform = `translate${axis}(${-v}px)`
                if (t < 1 && start !== end) {
                    raf = requestAnimationFrame(tick)
                }
            }
            tick(t0)
        }
        move(pos.current !== null && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        let width = el.clientWidth
        const observer = new ResizeObserver(() => {
            // 打印布局会隐藏整个侧栏，屏幕恢复显示时再计算玻璃。
            if (el.getClientRects().length && width !== el.clientWidth) {
                width = el.clientWidth
                move(false)
            }
        })
        observer.observe(el)
        return () => {
            observer.disconnect()
            cancelAnimationFrame(raf)
        }
    }, [index, items.length, vertical])
    return (
        <div ref={rail} className={'rail ' + (vertical ? 'vertical' : '')} role="group" aria-label={label}>
            <div className="track">
                {items.map((item, i) => (
                    <button key={i} aria-label={labels?.[i]} aria-pressed={index === i} onClick={() => onPick(i)}>
                        {item}
                    </button>
                ))}
            </div>
            <div className="lens" style={{ visibility: index < 0 ? 'hidden' : 'visible' }} aria-hidden="true">
                <div className="refract" style={{ filter: `url(#${id})` }}>
                    <div className="track under">
                        {items.map((item, i) => (
                            <span key={i}>{item}</span>
                        ))}
                    </div>
                </div>
            </div>
            <svg className="defs" aria-hidden="true">
                <defs>
                    <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
                        <feImage result="map" preserveAspectRatio="none" />
                        <feDisplacementMap
                            in="SourceGraphic"
                            in2="map"
                            scale="19"
                            xChannelSelector="R"
                            yChannelSelector="G"
                        />
                    </filter>
                </defs>
            </svg>
        </div>
    )
}
