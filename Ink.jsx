import { useRef, useLayoutEffect, useState } from 'react'
import { Undo2, Redo2, Trash2, Eraser, PenTool, Highlighter, Hand } from 'lucide-react'

// 归一化的坐标与屏幕像素无关，分屏调整和历史预览可共用笔迹。
function paint(canvas, lines) {
    const scale = devicePixelRatio
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    canvas.width = w * scale
    canvas.height = h * scale
    const ctx = canvas.getContext('2d')
    ctx.scale(scale, scale)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const line of lines) {
        ctx.globalCompositeOperation = line.tool === 2 ? 'destination-out' : 'source-over'
        ctx.strokeStyle = line.color
        ctx.lineWidth = [line.size, 15, 24][line.tool]
        ctx.globalAlpha = line.tool === 1 ? 0.32 : 1
        ctx.beginPath()
        line.points.forEach(([x, y]) => ctx.lineTo(x * w, y * h))
        ctx.stroke()
    }
}

export function Sheet({ lines, change, pen, readonly = false }) {
    const ref = useRef()
    const active = useRef()
    useLayoutEffect(() => {
        const canvas = ref.current
        const observer = new ResizeObserver(() => paint(canvas, lines))
        observer.observe(canvas)
        paint(canvas, lines)
        return () => observer.disconnect()
    }, [lines])
    function draw(e) {
        const box = ref.current.getBoundingClientRect()
        const line = active.current
        line.points.push([(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height])
        paint(ref.current, [...lines, line])
    }
    function down(e) {
        if (!e.isPrimary || (pen.only && e.pointerType === 'touch')) {
            return
        }
        ref.current.setPointerCapture(e.pointerId)
        active.current = { ...pen, points: [] }
        draw(e)
    }
    function end(e) {
        if (!ref.current.hasPointerCapture(e.pointerId)) {
            return
        }
        draw(e)
        change([...lines, active.current])
        active.current = null
    }
    const events = readonly
        ? {}
        : {
              onPointerDown: down,
              onPointerMove: (e) => {
                  if (ref.current.hasPointerCapture(e.pointerId)) {
                      draw(e)
                  }
              },
              onPointerUp: end,
              onPointerCancel: () => paint(ref.current, lines),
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
