import { useEffect, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { Popover } from './Feedback'

// 按窗口宽度切换，平板小窗和旋转也能即时调整。
export function usePhone() {
    const [media] = useState(() => matchMedia('(max-width: 700px)'))
    const [phone, setPhone] = useState(media.matches)
    useEffect(() => {
        const sync = () => setPhone(media.matches)
        media.addEventListener('change', sync)
        return () => media.removeEventListener('change', sync)
    }, [media])
    return phone
}

export function PhoneMenu({ title, active, children }) {
    const [anchor, show] = useState(null)
    return (
        <>
            <button aria-label={title} aria-expanded={!!anchor} aria-haspopup="dialog"
                aria-current={active ? 'page' : undefined} onClick={e => show(e.currentTarget)}>
                <Ellipsis />{title}
            </button>
            {anchor && <Popover anchor={anchor} close={() => show(null)}>{children}</Popover>}
        </>
    )
}
