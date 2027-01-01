import { shape, lasso, shift } from './Drawing'
import { useRef, useLayoutEffect, useState } from 'react'
import { Undo2, Redo2, Trash2, Eraser, PenTool, Highlighter, Hand } from 'lucide-react'

// 归一化的坐标与屏幕像素无关，分屏调整和历史预览可共用笔迹。
function paint(canvas, lines, w = canvas.clientWidth, h = canvas.clientHeight, scale = devicePixelRatio) {
    canvas.width = w * scale
    canvas.height = h * scale
    const ctx = canvas.getContext('2d')
    ctx.scale(scale, scale)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const line of lines) {
        ctx.globalCompositeOperation = line.tool === 2 ? 'destination-out' : 'source-over'
        ctx.strokeStyle = line.color
        ctx.lineWidth = line.tool === 1 ? 15 : line.tool === 2 ? 24 : line.size
        const style = line.tool === 0 ? line.style : 0
        ctx.shadowBlur = style === 2 ? 7 * scale : 0
        ctx.shadowColor = line.color
        ctx.setLineDash(line.tool === 6 || style === 1 ? [5, 4] : [])
        ctx.globalAlpha = line.tool === 1 ? 0.32 : line.tool === 7 ? 0.56 : 1
        ctx.beginPath()
        line.points.forEach(([x, y]) => ctx.lineTo(x * w, y * h))
        ctx.stroke()
    }
}

// 只渲染用户选中的一页手写作答。先擦除笔迹，再给 JPEG 补白底。
export function answerImage(lines) {
    const canvas = document.createElement('canvas')
    paint(canvas, lines, 1280, 960, 1)
    const ctx = canvas.getContext('2d')
    ctx.globalCompositeOperation = 'destination-over'
    ctx.globalAlpha = 1
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.9)
}

export function Sheet({ lines, change, pen, readonly = false }) {
    const ref = useRef()
    const active = useRef()
    const selected = useRef([])
    useLayoutEffect(() => {
        selected.current = []
    }, [pen?.tool, lines])
    useLayoutEffect(() => {
        const canvas = ref.current
        const observer = new ResizeObserver(() => paint(canvas, lines))
        observer.observe(canvas)
        paint(canvas, lines)
        return () => observer.disconnect()
    }, [lines])
    function draw(e) {
        const canvas = ref.current
        const box = canvas.getBoundingClientRect()
        const line = active.current
        line.points.push([(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height])
        const points = shape(line.tool, line.points, box.width, box.height)
        const next =
            line.tool === 6 && selected.current.length
                ? shift(lines, selected.current, points)
                : [...lines, { ...line, points }]
        paint(canvas, next)
        return next
    }
    function down(e) {
        if (active.current?.pointer === 'pen' && e.pointerType === 'touch') {
            return
        }
        if (!e.isPrimary) {
            active.current = null
            paint(ref.current, lines)
            return
        }
        if (pen.only && e.pointerType === 'touch') {
            return
        }
        ref.current.setPointerCapture(e.pointerId)
        active.current = { ...pen, points: [], pointer: e.pointerType, id: e.pointerId }
        draw(e)
    }
    function end(e) {
        if (active.current?.id !== e.pointerId || !ref.current.hasPointerCapture(e.pointerId)) {
            return
        }
        const next = draw(e)
        if (pen.tool === 6 && !selected.current.length) {
            selected.current = lasso(lines, active.current.points)
            paint(
                ref.current,
                lines.map((l) =>
                    selected.current.includes(l) ? { ...l, color: '#41ad9e', size: l.size + 2 } : l,
                ),
            )
        } else {
            change(next)
        }
        active.current = null
    }
    const events = readonly
        ? {}
        : {
              onPointerDown: down,
              onPointerMove: (e) => {
                  if (active.current?.id === e.pointerId && ref.current.hasPointerCapture(e.pointerId)) {
                      draw(e)
                  }
              },
              onPointerUp: end,
              onPointerCancel: () => {
                  active.current = null
                  paint(ref.current, lines)
              },
          }
    return <canvas ref={ref} className={readonly ? 'past' : ''} {...events} />
}

// 工具切换只更新画笔属性。撤销栈属于当前题，换题时由 React key 重建。
export function Tools({ lines, change, pen, setPen, paper, setPaper }) {
    const [redo, setRedo] = useState([])
    const names = ['钢笔', '荧光笔', '橡皮擦']
    return (
        <div className="tools line">
            {[PenTool, Highlighter, Eraser].map((Icon, i) => (
                <button
                    key={i}
                    title={names[i]}
                    className={pen.tool === i ? 'soft' : ''}
                    onClick={() => setPen({ ...pen, tool: i })}
                >
                    <Icon />
                </button>
            ))}
            <select
                aria-label="绘图工具"
                value={pen.tool}
                onChange={(e) => setPen({ ...pen, tool: +e.target.value })}
            >
                {[...names, '直线', '矩形', '圆形', '套索', '铅笔'].map((v, i) => (
                    <option value={i} key={v}>
                        {v}
                    </option>
                ))}
            </select>
            <input
                aria-label="笔迹颜色"
                type="color"
                value={pen.color}
                onChange={(e) => setPen({ ...pen, color: e.target.value })}
            />
            <select
                value={pen.size}
                aria-label="笔宽"
                onChange={(e) => setPen({ ...pen, size: +e.target.value })}
            >
                {[1, 2, 4, 6].map((n) => (
                    <option key={n} value={n}>
                        {n} px
                    </option>
                ))}
            </select>
            <button
                title="仅手写笔书写"
                className={pen.only ? 'soft' : ''}
                onClick={() => setPen({ ...pen, only: !pen.only })}
            >
                <Hand />
            </button>
            <button
                title="撤销"
                disabled={!lines.length}
                onClick={() => {
                    setRedo([...redo, lines])
                    change(lines.slice(0, -1))
                }}
            >
                <Undo2 />
            </button>
            <button
                title="重做"
                disabled={!redo.length}
                onClick={() => {
                    change(redo.at(-1))
                    setRedo(redo.slice(0, -1))
                }}
            >
                <Redo2 />
            </button>
            <button
                disabled={!lines.length}
                title="清空"
                onClick={() => {
                    setRedo([...redo, lines])
                    change([])
                }}
            >
                <Trash2 />
            </button>
            <select value={paper} aria-label="草稿纸" onChange={(e) => setPaper(+e.target.value)}>
                {['点阵', '方格', '横线', '白纸', '米黄'].map((n, i) => (
                    <option key={i} value={i}>
                        {n}
                    </option>
                ))}
            </select>
        </div>
    )
}
