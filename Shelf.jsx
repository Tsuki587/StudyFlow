import { toast, modal } from './feedback.js'
import { Popover } from './Feedback.jsx'
import { useState } from 'react'
import {
    Check,
    ChevronRight,
    FolderPlus,
    LayoutGrid,
    List,
    PenLine,
    Play,
    Trash2,
    BookOpen,
    FolderInput,
} from 'lucide-react'
import { day } from './model'
import { preserve } from './store'
import {
    colors,
    createFolder,
    bookKey,
    dirKey,
    moveBook,
    reorder,
    join,
    leaf,
    moveFolder,
    paint,
    parentOf,
    paths,
    removeFolder,
    within,
} from './folders'
import { useShelfDrag } from './shelfDrag'
import './shelf.css'

// 两层文件夹对齐同一条底边。题数包含所有子目录，与顶部「新建练习」的范围一致。
function FolderCover({ color, count }) {
    return (
        <span className={'folderArt tone' + color}>
            <svg viewBox="0 0 256 206" aria-hidden="true">
                <path
                    d="M1 177V29Q1 2 29 2H114L140 27H227Q255 27 255 55V177Q255 205 227 205H29Q1 205 1 177Z"
                    fill="var(--tab)"
                    stroke="var(--edge)"
                    strokeWidth="2"
                />
                <rect x="1" y="35" width="254" height="169" rx="27" fill="var(--face)" />
            </svg>
            <span title={count + ' 道题'}>{count}</span>
        </span>
    )
}

// 每个科目下的章节是一本题册，封面只展示科目和题数，长章节名放在下方。
function BookCover({ subject, list }) {
    return (
        <span className="bookArt">
            <strong>{subject.name}</strong>
            <span>{list.length} 道题</span>
            <svg
                viewBox="0 0 150 94"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M1 80H149M33 67Q25 74 33 80H117V67ZM43 54H110Q117 61 110 67H43ZM37 54L33 43L101 26L104 37Z" />
                <circle cx="63" cy="23" r="14" />
                <path d="M61 29L66 23L71 29M114 13Q114 21 121 21Q114 21 114 29Q114 21 107 21Q114 21 114 13ZM29 18V26M25 22H33" />
            </svg>
        </span>
    )
}

// 图标、名称可直接打开；右侧三角拥有独立的触控区域。
function Tile({ item, folder, title, date, art, open, actions }) {
    const [anchor, show] = useState(null)
    return (
        <div className="shelfTile" data-item={item} data-folder={folder}>
            <button className="tileOpen" aria-label={title} title={title} onClick={open}>
                <span className="coverSlot">{art}</span>
                <strong>{title}</strong>
            </button>
            <button
                aria-label={title + '的操作'}
                className="tileMore" aria-haspopup="dialog" aria-expanded={!!anchor}
                onClick={(e) => show(e.currentTarget)}
            >
                <span />
            </button>
            <p>{date}</p>
            {anchor && (
                <Popover anchor={anchor} close={() => show(null)}>
                    {actions}
                </Popover>
            )}
        </div>
    )
}

function stamp(time) {
    return day(0, time) + ' ' + new Date(time).toTimeString().slice(0, 8)
}

// 文件夹操作基于卡片的路径，编辑子目录不改变当前浏览位置。
function FolderTile({ db, dir, color, count, created, enter, save, scope }) {
    const title = leaf(dir)
    async function change(place) {
        const target = (await modal(
            place ? '移动文件夹' : '重命名文件夹',
            place ? '目标文件夹路径，层级用 / 分隔，留空移到根目录' : '输入新的文件夹名称',
            place ? '移动' : '保存', 'input',
            place ? parentOf(dir) : title,
        ))?.trim()
        if (target === undefined || (!place && (!target || target.includes('/')))) return
        const parent = place
            ? target
                  .split('/')
                  .map((part) => part.trim())
                  .filter(Boolean)
                  .join('/')
            : parentOf(dir)
        const dest = join(parent, place ? title : target)
        if (dest === dir) return
        if (within(dest, dir)) return toast('不能移到自身或子文件夹中。')
        if (paths(db).includes(dest)) return toast('此位置已有同名文件夹。')
        moveFolder(db, dir, dest)
        save()
        toast(place ? '已移动文件夹' : '已重命名文件夹', 'success')
    }
    async function remove() {
        if (
            !await modal('删除文件夹', '删除文件夹「' +
                    title +
                    '」？其中的题目和子文件夹将移到上一级，同名子文件夹会加序号。保留全部作答记录。', '删除', 'danger')
        )
            return
        await preserve(scope, db, '删除文件夹前')
        const done = rememberShelf(db, save)
        removeFolder(db, dir)
        done('文件夹已删除，题目已保留')
    }
    return (
        <Tile
            item={dirKey(dir)}
            folder={dir}
            title={title}
            date={created ? stamp(created) : count + ' 道题'}
            open={() => enter(dir)}
            art={<FolderCover color={color} count={count} />}
            actions={
                <>
                    <div className="swatches">
                        {colors.map((name, i) => (
                            <button
                                key={name}
                                className={'tone' + i}
                                aria-pressed={i === color}
                                aria-label={name}
                                onClick={() => {
                                    paint(db, dir, i)
                                    save()
                                }}
                            >
                                <span>{i === color && <Check size={14} />}</span>
                            </button>
                        ))}
                    </div>
                    <button onClick={() => change(false)}>
                        <PenLine />
                        重命名
                    </button>
                    <button onClick={() => change(true)}>
                        <FolderInput />
                        移动文件夹
                    </button>
                    <button className="no" onClick={remove}>
                        <Trash2 />
                        删除文件夹
                    </button>
                </>
            }
        />
    )
}

function ChapterTile({ group, open }) {
    const { subject, chapter, list } = group
    const read = () => open('chapter', group)
    const time = list.reduce((last, q) => Math.max(last, q.imported || 0), 0)
    return (
        <Tile
            item={bookKey(group)}
            title={chapter || subject.name}
            date={time ? stamp(time) : subject.name + ' · ' + list.length + ' 题'}
            art={<BookCover {...group} />}
            open={read}
            actions={
                <>
                    <button onClick={read}>
                        <BookOpen />
                        题目列表
                    </button>
                    <button onClick={() => open('setup', { list })}>
                        <Play />
                        练习
                    </button>
                    <button onClick={() => open('manage', list)}>
                        <PenLine />
                        管理
                    </button>
                </>
            }
        />
    )
}

// 路径数组仍然是权威目录。网格只列本级，列表模式保留原有的跨章节管理方式。
function rememberShelf(db, save) {
    const previous = { ...db, questions: db.questions.map(q => ({ ...q })),
        shelfOrder: db.shelfOrder?.map(row => ({ ...row, keys: [...row.keys] })) }
    return message => toast(message, 'success', { db: save(), run: () => { Object.assign(db, previous); save() } })
}

export function Shelf({ db, scope, path, enter, groups, save, open, grid, switchView }) {
    const dirs = paths(db)
    const children = dirs.filter((dir) => parentOf(dir) === path)
    const books = groups.filter((g) => (g.list[0].folder || '') === path)
    const order = db.shelfOrder?.find((row) => row.id === path)?.keys || []
    const ranks = new Map(order.map((id, i) => [id, i]))
    const cards = [
        ...children.map((dir, i) => ({ key: dirKey(dir), dir, i })),
        ...(grid ? books.map((group) => ({ key: bookKey(group), group })) : []),
    ]
    cards.sort((a, b) => (ranks.get(a.key) ?? order.length) - (ranks.get(b.key) ?? order.length))
    const drag = useShelfDrag((source, target) => {
        const item = cards.find((card) => card.key === source)
        if (!item) return
        const done = rememberShelf(db, save)
        if (target.side !== 'inside') {
            reorder(
                db,
                path,
                cards.map((card) => card.key),
                source,
                target.node.dataset.item,
                target.side,
            )
        } else if (target.path === path) {
            return
        } else if (item.dir) {
            const dest = join(target.path, leaf(item.dir))
            if (dirs.includes(dest)) return toast('目标位置已有同名文件夹，请先重命名。')
            moveFolder(db, item.dir, dest)
        } else if (!moveBook(db, item.group, target.path)) {
            return toast('目标位置已有同科目的同名章节，请先在「管理」中修改章节名。')
        }
        done('位置已更新')
    })
    const counts = new Map()
    const info = new Map(db.folderInfo?.map((v) => [v.id, v]))
    for (const group of groups) {
        const folder = group.list[0].folder || ''
        if (folder === path) continue
        const name = folder.slice(path ? path.length + 1 : 0).split('/')[0]
        counts.set(name, (counts.get(name) || 0) + group.list.length)
    }
    async function add() {
        const name = (await modal('新建文件夹', '输入文件夹名称，方便按科目整理题库。', '创建', 'input', ''))?.trim()
        if (!name || name.includes('/')) return
        const dir = join(path, name)
        if (dirs.includes(dir)) return toast('此位置已有同名文件夹。')
        createFolder(db, dir)
        save()
        toast('已创建「' + name + '」', 'success')
    }
    return (
        <section className="panel shelf" {...drag}>
            <div className="line wrap shelfBar">
                <nav aria-label="题库路径">
                    <button data-parent="" onClick={() => enter('')}>
                        所有题库
                    </button>
                    {path &&
                        path.split('/').map((name, i, a) => (
                            <button
                                key={i}
                                data-parent={a.slice(0, i + 1).join('/')}
                                onClick={() => enter(a.slice(0, i + 1).join('/'))}
                            >
                                <ChevronRight />
                                <span>{name}</span>
                            </button>
                        ))}
                </nav>
                {grid && cards.length > 0 && <small className="dragTip">长按拖动 · 调序或移入文件夹</small>}
                <button className="soft" title="回收站" onClick={() => open('trash')}><Trash2 />回收站</button>
                <button className="soft" title="新建文件夹" onClick={add}>
                    <FolderPlus />
                    新建文件夹
                </button>
                <button className="round" title={grid ? '列表视图' : '网格视图'} onClick={switchView}>
                    {grid ? <List /> : <LayoutGrid />}
                </button>
            </div>
            <div className={grid ? 'shelfGrid' : 'shelfRows'}>
                {cards.map(({ key, dir, i, group }) =>
                    group ? (
                        <ChapterTile key={key} group={group} open={open} />
                    ) : (
                        <FolderTile
                            key={key}
                            {...{ db, scope, dir, enter, save }}
                            count={counts.get(leaf(dir)) || 0}
                            color={info.get(dir)?.color ?? i % colors.length}
                            created={info.get(dir)?.created}
                        />
                    ),
                )}
            </div>
            <div className="dragLabel" aria-live="polite" />
            {!children.length && !books.length && (
                <p className="shelfEmpty">这里还是空的，可以新建文件夹或导入题库。</p>
            )}
        </section>
    )
}
