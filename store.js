import { toast } from './feedback.js'
import { get, getMany, set, setMany } from 'idb-keyval'
import { day, newData, demoData } from './model'

// 每个空间独立存放。首次启动读取旧版 localStorage，原副本不动。
const prefix = 'studyflow.'
const today = {}
export async function loadSpace(space) {
    const key = prefix + space
    const [db, last] = await getMany([key, key + '.last'])
    today[space] = last
    if (db) {
        return db
    }
    const old = localStorage.getItem(key)
    const initial = old
        ? JSON.parse(old)
        : space === 'demo' || space.endsWith('.demo')
          ? demoData()
          : newData()
    await store(space, initial)
    return initial
}

export async function loadBin(space) {
    return (await get(prefix + space + '.bin')) || []
}

export async function store(space, db, bin) {
    const key = prefix + space
    const date = day()
    const entries = [[key, db]]
    if (bin) entries.push([key + ".bin", bin])
    if (today[space] !== date) {
        // 日期跨越时轮换三个本地快照，不把每次书写都复制进历史。
        const slot = Math.floor(Date.parse(date) / 86400000) % 3
        entries.push([key + '.last', date], [key + '.' + slot, { date, db }])
        today[space] = date
    }
    try {
        await setMany(entries)
    } catch (e) {
        toast('本地保存失败，请先导出备份。' + e.message)
        throw e
    }
}

export async function snapshots(space) {
    const list = await getMany(['before', 'remote', 0, 1, 2].map((slot) => prefix + space + '.' + slot))
    return list.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date))
}
export function preserve(space, db, reason) {
    return set(prefix + space + '.before', { date: day(), db, reason })
}
export function exportFile(name, value) {
    const json = JSON.stringify(value)
    if (window.StudyDevice) {
        window.StudyDevice.save(name, json)
        return
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    link.download = name
    link.click()
    URL.revokeObjectURL(link.href)
}

// 同步、恢复和单独导入题库都只接受自包含图片，防止题目触发网络请求。
export function valid(db) {
    if (
        !db ||
        !Object.keys(newData())
            .filter((k) => k !== 'goal')
            .every((k) => Array.isArray(db[k]))
    ) {
        return false
    }
    const subjects = new Set(db.subjects.map((s) => s.id))
    const ids = new Set(db.questions.map((q) => q.id))
    const ink = (lines) =>
        Array.isArray(lines) && lines.every((l) => Array.isArray(l.points) && l.points.every(Array.isArray))
    const item = (x) => ids.has(x.id) && typeof x.value === 'string' && ink(x.ink) && ink(x.note)
    const str = (x) => typeof x === 'string'
    const image = (s) => str(s) && /^data:image\/(png|jpeg|webp);base64,/.test(s)
    const pictures = (a) => a === undefined || (Array.isArray(a) && a.every(image))
    return (
        (db.notebooks === undefined ||
            (Array.isArray(db.notebooks) &&
                db.notebooks.every(
                    (n) =>
                        str(n.id) &&
                        str(n.title) &&
                        str(n.tags) &&
                        str(n.text) &&
                        ink(n.base) &&
                        ink(n.overlay) &&
                        Number.isFinite(n.updated) &&
                        Number.isInteger(n.paper),
                ))) &&
        (db.folders === undefined || (Array.isArray(db.folders) && db.folders.every(str))) &&
        (db.shelfOrder === undefined ||
            (Array.isArray(db.shelfOrder) &&
                db.shelfOrder.every((v) => str(v?.id) && Array.isArray(v.keys) && v.keys.every(str)))) &&
        (db.folderInfo === undefined ||
            (Array.isArray(db.folderInfo) &&
                db.folderInfo.every((v) => str(v?.id) && Number.isInteger(v.color)))) &&
        db.subjects.every((s) => str(s.name) && str(s.date)) &&
        db.questions.every(
            (q) =>
                subjects.has(q.subject) &&
                Array.isArray(q.opts) &&
                q.opts.every(str) &&
                str(q.text) &&
                str(q.answer) &&
                str(q.chapter) &&
                (q.folder === undefined || str(q.folder)) &&
                str(q.why) &&
                pictures(q.images) &&
                pictures(q.answerImages) &&
                (q.solutionImage === undefined || image(q.solutionImage)),
        ) &&
        db.logs.every((x) => item(x) && Number.isFinite(x.time)) &&
        db.runs.every((r) => r.items[r.at] && r.items.every((x) => item(x) && Array.isArray(x.order)))
    )
}
