import { useRef, useState } from 'react'
import { Sheet } from './Ink'

// 直线和矩形保留端点。圆形以实际像素计算半径，避免把横屏圆形画成椭圆。
export function shape(tool, points, w, h) {
    if (![3, 4, 5].includes(tool)) {
        return points
    }
    const [a, b] = points[0]
    const [x, y] = points.at(-1)
    if (tool === 3) {
        return [
            [a, b],
            [x, y],
        ]
    }
    if (tool === 4) {
        return [
            [a, b],
            [x, b],
            [x, y],
            [a, y],
            [a, b],
        ]
    }
    const r = Math.hypot((x - a) * w, (y - b) * h)
    return Array.from({ length: 97 }, (_, i) => [
        a + (Math.cos((i * Math.PI) / 48) * r) / w,
        b + (Math.sin((i * Math.PI) / 48) * r) / h,
    ])
}

// 沿水平射线数套索边界交点，奇数表示点在圈内。
function contains([x, y], path) {
    let inside = false
    let [a, b] = path.at(-1)
    for (const [c, d] of path) {
        if (b > y !== d > y && x < ((a - c) * (y - d)) / (b - d) + c) {
            inside = !inside
        }
        a = c
        b = d
    }
    return inside
}
export function lasso(lines, points) {
    return lines.filter((line) => line.points.some((p) => contains(p, points)))
}
export function shift(lines, selected, points) {
    const [a, b] = points[0]
    const [x, y] = points.at(-1)
    return lines.map((line) =>
        !selected.includes(line)
            ? line
            : { ...line, points: line.points.map(([u, v]) => [u + x - a, v + y - b]) },
    )
}

// 草稿区以视口中心为缩放原点，双指中心的位移同步平移。增加页数不会重采样旧笔迹。
export function Pad({ item, log, save, pen, change, paper, page, setPage }) {
    const [view, setView] = useState({ x: 0, y: 0, z: 1 })
    const touch = useRef(new Map())
    const anchor = useRef()
    function pair() {
        const [[x, y], [u, v]] = touch.current.values()
        return { x: (x + u) / 2, y: (y + v) / 2, d: Math.hypot(x - u, y - v) }
    }
    function update(e) {
        if (e.pointerType !== 'touch') {
            return
        }
        touch.current.set(e.pointerId, [e.clientX, e.clientY])
        if (touch.current.size !== 2) {
            return
        }
        if (e.type === 'pointerdown') {
            anchor.current = { ...pair(), view }
            return
        }
        const a = anchor.current
        const b = pair()
        const z = Math.min(4, Math.max(1, (a.view.z * b.d) / a.d))
        setView({ x: a.view.x + b.x - a.x, y: a.view.y + b.y - a.y, z })
    }
    function end(e) {
        touch.current.delete(e.pointerId)
    }
    function more() {
        item.sheets = [...(item.sheets || []), []]
        if (log) {
            log.sheets = item.sheets
        }
        setPage(item.sheets.length)
        save()
    }
    const total = (item.sheets?.length || 0) + 1
    return (
        <>
            <div
                className="grow pad"
                onPointerDownCapture={update}
                onPointerMoveCapture={update}
                onPointerUpCapture={end}
                onPointerCancelCapture={end}
            >
                <div
                    style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.z})` }}
                    className={'sheet paper' + paper}
                >
                    <Sheet key={page} lines={page ? item.sheets[page - 1] : item.ink} {...{ pen, change }} />
                </div>
            </div>
            <div className="line pager">
                <button onClick={() => setView({ x: 0, y: 0, z: 1 })}>
                    {Math.round(view.z * 100)}% · 复位
                </button>
                <div className="grow" />
                <button disabled={!page} onClick={() => setPage(page - 1)}>
                    上一页
                </button>
                {page + 1}/{total}
                <button onClick={() => (page + 1 === total ? more() : setPage(page + 1))}>
                    {page + 1 === total ? '加页' : '下一页'}
                </button>
            </div>
        </>
    )
}
