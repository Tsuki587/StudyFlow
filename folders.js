// 文件夹沿用旧版路径数组。颜色与创建时间单独按路径同步，不重写旧题或作答记录。
export const colors = ['薄荷绿', '杏橙', '晴空蓝', '樱花粉', '奶油黄', '丁香紫']
export const parentOf = (path) => path.split('/').slice(0, -1).join('/')
export const leaf = (path) => path.split('/').at(-1)
export const join = (parent, name) => (parent ? parent + '/' + name : name)
export const within = (value, dir) => value === dir || value?.startsWith(dir + '/')

// 补出旧题库里缺失的父级目录，保证每道题都能从网格逐级进入。
export function paths(db) {
    const found = new Set(db.folders)
    for (const q of db.questions) if (q.folder) found.add(q.folder)
    for (const path of found) {
        const parent = parentOf(path)
        if (parent) found.add(parent)
    }
    return [...found]
}

// 新文件夹轮换颜色，旧文件夹只在选色时补充元数据，不虚构创建日期。
export function createFolder(db, path) {
    db.folders = [...(db.folders || []), path]
    db.folderInfo = [
        ...(db.folderInfo || []),
        {
            id: path,
            color: (db.folders.length - 1) % colors.length,
            created: Date.now(),
        },
    ]
}

export function paint(db, id, color) {
    const info = db.folderInfo || []
    const old = info.find((v) => v.id === id)
    db.folderInfo = [...info.filter((v) => v !== old), { ...old, id, color }]
}

// 统一改写目录、颜色记录和题目路径。只触碰路径字段，保留题目 ID 和笔迹引用。
function relocate(db, dirs, move) {
    db.folders = dirs.map(move)
    db.folderInfo = (db.folderInfo || []).map((v) => ({ ...v, id: move(v.id) }))
    for (const q of db.questions) if (q.folder) q.folder = move(q.folder)
}

export function moveFolder(db, src, dest) {
    relocate(db, paths(db), (path) => (within(path, src) ? dest + path.slice(src.length) : path))
    // 输入完整路径时允许顺带创建缺失的中间目录。
    const parents = dest.split('/').slice(0, -1)
    let parent = ''
    for (const name of parents) {
        parent = join(parent, name)
        if (!db.folders.includes(parent)) createFolder(db, parent)
    }
}

// 删除的是容器。子目录上移时遇到同名项就加序号，整棵子树使用相同的新前缀。
export function removeFolder(db, src) {
    const parent = parentOf(src)
    const dirs = paths(db).filter((path) => path !== src)
    const taken = new Set(dirs.filter((path) => parentOf(path) === parent))
    const target = new Map()
    for (const path of dirs.filter((d) => parentOf(d) === src)) {
        const base = join(parent, leaf(path))
        let dest = base
        let n = 2
        while (taken.has(dest)) {
            dest = base + ' (' + n + ')'
            n++
        }
        taken.add(dest)
        target.set(leaf(path), dest)
    }
    function promote(path) {
        if (path === src) return parent
        if (!within(path, src)) return path
        const [first, ...rest] = path.slice(src.length + 1).split('/')
        return [target.get(first), ...rest].join('/')
    }
    db.folderInfo = (db.folderInfo || []).filter((v) => v.id !== src)
    relocate(db, dirs, promote)
}
