import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CircleAlert, CircleCheck, FolderPen, Info, TriangleAlert, X } from 'lucide-react'
import './feedback.css'

// 多次提示共用一个位置。切换消息时重新计时，错误留出更长阅读时间。
function Toast({ notice, enabled, close }) {
    const error = notice.tone === 'error'
    const Icon = error ? CircleAlert : CircleCheck
    useEffect(() => {
        const timer = setTimeout(close, notice.action ? 7000 : error ? 5500 : 2600)
        return () => clearTimeout(timer)
    }, [notice])
    return (
        <div className={'sfToast ' + notice.tone} role={error ? 'alert' : 'status'}>
            <Icon size={21} />
            <span>{notice.message}</span>
            {enabled && <button className="soft undoChange" onClick={() => { close(); notice.action.run() }}>撤销</button>}
            <button aria-label="收起提示" onClick={close}>
                <X size={17} />
            </button>
        </div>
    )
}

// 原生顶层对话框处理焦点循环。取消返回 null，输入框提交空串仍表示移到根目录。
function Modal({ request, finish }) {
    const ref = useRef()
    const input = useRef()
    const { title, message, action, kind, initial, cancel } = request
    const Icon = kind === 'danger' ? TriangleAlert : kind === 'input' ? FolderPen : Info
    useLayoutEffect(() => {
        const dialog = ref.current
        dialog.showModal()
        if (kind === 'input') {
            input.current.focus()
            input.current.select()
        }
        return () => dialog.close()
    }, [])
    return (
        <dialog
            ref={ref}
            className={'sfModal ' + kind}
            aria-labelledby="sfTitle"
            aria-describedby="sfBody"
            onCancel={(e) => {
                e.preventDefault()
                finish(null)
            }}
        >
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    finish(kind === 'input' ? input.current.value : true)
                }}
            >
                <div className="sfHeading">
                    <span>
                        <Icon size={23} />
                    </span>
                    <h2 id="sfTitle">{title}</h2>
                </div>
                <p id="sfBody">{message}</p>
                {kind === 'input' && <input ref={input} defaultValue={initial} aria-label={title} />}
                <div className="sfActions">
                    <button type="button" onClick={() => finish(null)}>
                        {cancel || '取消'}
                    </button>
                    {kind === 'choice' ? (
                        ['本地', '云端'].map((label) => (
                            <button type="button" key={label} className="soft" onClick={() => finish(label)}>
                                {label}
                            </button>
                        ))
                    ) : (
                        <button type="submit" className="primary">
                            {action}
                        </button>
                    )}
                </div>
            </form>
        </dialog>
    )
}

// 顶层 dialog 会遮挡普通浮层。提示跟随当前打开的窗口，确认请求按到达顺序展示。
export function Feedback({ popup, db }) {
    const [notice, notify] = useState(null)
    const [queue, update] = useState([])
    const request = queue[0]
    useLayoutEffect(() => {
        const show = (e) => notify(e.detail)
        let serial = 0
        const ask = (e) => {
            const item = { ...e.detail, id: ++serial }
            update((items) => [...items, item])
        }
        window.addEventListener('study-toast', show)
        window.addEventListener('study-modal', ask)
        return () => {
            window.removeEventListener('study-toast', show)
            window.removeEventListener('study-modal', ask)
        }
    }, [])
    function finish(value) {
        update((items) => items.slice(1))
        request.resolve(value)
    }
    const toast = notice && <Toast enabled={!!db && !popup && notice.action?.db === db} notice={notice} close={() => notify(null)} />
    const host = notice && popup && document.querySelector('.app > dialog[open]:not(.sfModal)')
    return (
        <>
            {request && <Modal key={request.id} request={request} finish={finish} />}
            {host ? createPortal(toast, host) : toast}
        </>
    )
}

// 骨架只在任务进行中渲染，读屏由实际的进度文字提示。
export function Skeleton({ label }) {
    return (
        <div className="sfSkeleton" role="status" aria-busy="true">
            <strong>{label}</strong>
            <div aria-hidden="true">
                <i />
                <i />
                <i />
            </div>
        </div>
    )
}

// 以触发按钮定位，窗口变化时重新量取边界，底部空间不足时向上展开。
export function Popover({ anchor, close, children }) {
    const ref = useRef()
    useLayoutEffect(() => {
        const el = ref.current
        function place() {
            const rect = anchor.getBoundingClientRect()
            const gap = 8
            const above =
                rect.bottom + el.offsetHeight + gap > innerHeight && rect.top > innerHeight - rect.bottom
            const top = above ? rect.top - el.offsetHeight - gap : rect.bottom + gap
            const left = rect.right - el.offsetWidth
            el.style.top = Math.max(gap, Math.min(innerHeight - el.offsetHeight - gap, top)) + 'px'
            el.style.left = Math.max(gap, Math.min(innerWidth - el.offsetWidth - gap, left)) + 'px'
            el.style.transformOrigin = above ? 'bottom right' : 'top right'
        }
        el.showModal()
        place()
        window.addEventListener('resize', place)
        return () => {
            window.removeEventListener('resize', place)
            el.close()
        }
    }, [anchor])
    return (
        <dialog
            ref={ref}
            className="shelfMenu sfPopover"
            aria-label="更多操作"
            onCancel={close}
            onClick={(e) => {
                if (e.target === ref.current || e.target.closest('button')) close()
            }}
        >
            <div>{children}</div>
        </dialog>
    )
}
