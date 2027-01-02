// 业务模块只提交消息，确认操作等待用户选择后才继续。
export function toast(message, tone = 'error', action) {
    window.dispatchEvent(new CustomEvent('study-toast', { detail: { message, tone, action } }))
}

export function modal(title, message, action, kind, initial, cancel) {
    return new Promise((resolve) => {
        const detail = { title, message, action, kind, initial, cancel, resolve }
        window.dispatchEvent(new CustomEvent('study-modal', { detail }))
    })
}
