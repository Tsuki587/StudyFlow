import { useEffect, useRef } from 'react'

// 路径栏可接收退回上级的项目。文件夹中间一半用于收纳，两侧与卡片间隙用于排序。
function locate(root, drag) {
    const { x, y, source } = drag
    const hit = document.elementFromPoint(x, y)
    const parent = hit?.closest('[data-parent]')
    if (parent && root.contains(parent)) return { node: parent, side: 'inside', path: parent.dataset.parent }
    if (!hit?.closest('.shelfGrid')) return null
    let nearest = null
    let gap = Infinity
    for (const node of root.querySelectorAll('.shelfGrid .shelfTile')) {
        const rect = node.getBoundingClientRect()
        if (y < rect.top || y > rect.bottom) continue
        const d = Math.max(rect.left - x, x - rect.right, 0)
        if (d >= gap) continue
        gap = d
        const fraction = (x - rect.left) / rect.width
        const folder = node.dataset.folder
        const inside = folder && fraction > 0.25 && fraction < 0.75
        const side = inside ? 'inside' : fraction < 0.5 ? 'before' : 'after'
        nearest = { node, side, path: folder }
    }
    return nearest?.node === source ? null : nearest
}

// 浮签跟随手指，插入线或高亮表示松手后的效果。拖动时不重新渲染题库。
function preview(root, drag) {
    const rect = root.getBoundingClientRect()
    const hint = root.querySelector('.dragLabel')
    const target = locate(root, drag)
    drag.target?.node.removeAttribute('data-drop')
    drag.target = target
    if (target) target.node.dataset.drop = target.side
    const action =
        target?.side === 'inside'
            ? '移入 ' + (target.path || '所有题库')
            : target
              ? '调整顺序'
              : '拖动到目标位置'
    hint.textContent = drag.name + ' · ' + action
    hint.style.left =
        Math.max(8, Math.min(rect.width - hint.offsetWidth - 8, drag.x - rect.left - hint.offsetWidth / 2)) +
        'px'
    hint.style.top = Math.max(0, drag.y - rect.top - 66) + 'px'
}

// 页面边缘自动滚动，让长题库也能拖到当前屏幕以外的位置。
function pan(root, drag) {
    const main = root.closest('main')
    const rect = main.getBoundingClientRect()
    const speed = drag.y < rect.top + 90 ? -10 : drag.y > rect.bottom - 56 ? 10 : 0
    if (speed) {
        const before = main.scrollTop
        main.scrollTop += speed
        if (before !== main.scrollTop) preview(root, drag)
    }
    drag.frame = requestAnimationFrame(() => pan(root, drag))
}

// 触屏长按 360 毫秒后才接管滚动；鼠标移动超过 8 像素即可开始拖动。
export function useShelfDrag(drop) {
    const ref = useRef()
    const active = useRef(null)
    const suppress = useRef(false)

    function begin(drag) {
        drag.started = true
        suppress.current = true
        drag.source.classList.add('lifting')
        ref.current.classList.add('sorting')
        preview(ref.current, drag)
        pan(ref.current, drag)
    }

    function stop() {
        const drag = active.current
        if (!drag) return
        clearTimeout(drag.timer)
        cancelAnimationFrame(drag.frame)
        drag.target?.node.removeAttribute('data-drop')
        drag.source.classList.remove('lifting')
        ref.current?.classList.remove('sorting')
        active.current = null
    }

    useEffect(() => {
        const root = ref.current
        const block = (e) => {
            if (active.current?.started && e.cancelable) e.preventDefault()
        }
        // React 的触摸监听默认是被动的，只有长按生效后才阻止原生纵向滚动。
        root.addEventListener('touchmove', block, { passive: false })
        window.addEventListener('blur', stop)
        return () => {
            root.removeEventListener('touchmove', block)
            window.removeEventListener('blur', stop)
            stop()
        }
    }, [])

    function down(e) {
        stop()
        suppress.current = false
        const button = e.target.closest('.shelfGrid .tileOpen')
        if (!button || e.button !== 0 || !e.isPrimary) return
        const drag = {
            source: button.closest('.shelfTile'),
            name: button.title,
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
        }
        active.current = drag
        button.setPointerCapture(e.pointerId)
        if (e.pointerType !== 'mouse') drag.timer = setTimeout(() => begin(drag), 360)
    }
    function move(e) {
        const drag = active.current
        if (drag?.id !== e.pointerId) return
        if (!drag.started) {
            if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return
            if (e.pointerType !== 'mouse') return stop()
            begin(drag)
        }
        drag.x = e.clientX
        drag.y = e.clientY
        preview(ref.current, drag)
    }
    function up(e) {
        const drag = active.current
        if (drag?.id !== e.pointerId) return
        stop()
        if (drag.target) drop(drag.source.dataset.item, drag.target)
    }
    return {
        ref,
        onPointerDown: down,
        onPointerMove: move,
        onPointerUp: up,
        onPointerCancel: stop,
        onContextMenu: (e) => {
            if (e.target.closest('.shelfGrid .tileOpen')) e.preventDefault()
        },
        onClickCapture: (e) => {
            if (suppress.current && e.detail) {
                e.preventDefault()
                e.stopPropagation()
            }
        },
    }
}
