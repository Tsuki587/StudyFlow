import { randomBytes } from 'node:crypto'
import { day, digest, owner, check, limit } from './db.mjs'
import { plans } from './plans.mjs'

const forever = 253402300799999 // 9999-12-31 UTC，响应中用 permanent 标记展示
const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max

// 自定义卡按天发放一次额度。0 天代表独立加量，无到期日。
function selectPlan(data) {
    if (data.plan === 'custom') {
        const { days, quota } = data
        check(integer(days, 0, 3650) && integer(quota, 0, 100000) && days + quota > 0, 400)
        return { days, quota, label: (days ? days + ' 天会员' : '加量包') + ' · ' + quota + ' 次' }
    }
    check(Object.hasOwn(plans, data.plan), 400)
    return plans[data.plan]
}

// 明码仅在签发响应中出现一次。数据库保存随机批号、尾号和摘要。
export async function issue(db, data) {
    const plan = selectPlan(data)
    check(integer(data.count, 1, 200) && integer(data.valid, 1, 3650), 400)
    const deadline = Date.now() + data.valid * day
    const batch = randomBytes(6).toString('hex')
    const codes = Array.from({ length: data.count }, () => {
        const value = randomBytes(16).toString('hex').toUpperCase()
        return 'SF-' + value.match(/.{8}/g).join('-')
    })
    await db.q(
        `INSERT INTO codes(digest,hint,batch,plan,deadline)
        SELECT hash,hint,$3,$4,$5 FROM unnest($1::text[],$2::text[]) AS c(hash,hint)`,
        codes.map(digest),
        codes.map((c) => c.slice(-8)),
        batch,
        JSON.stringify(plan),
        deadline,
    )
    return { codes, batch, deadline, plan }
}

// 延期从原到期时间起算。永久卡只改变会员状态，不会吞掉后续购买的限期 AI 配额。
export async function grant(q, uid, plan, source) {
    const now = Date.now()
    const [user] = await q('SELECT id FROM users WHERE id=$1 FOR UPDATE', uid)
    check(user, 404)
    const [last] = await q(
        `SELECT max(ends) AS expiry FROM grants
        WHERE uid=$1 AND member=1 AND ends<$2 AND cancelled IS NULL`,
        uid,
        forever,
    )
    const begins = plan.days ? Math.max(now, last.expiry) : now
    const ends = plan.days ? begins + plan.days * day : forever
    const member = Number(Boolean(plan.days || plan.permanent))
    const [row] = await q(
        `INSERT INTO grants(uid,label,source,created,begins,ends,member)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        uid,
        plan.label,
        source,
        now,
        begins,
        ends,
        member,
    )
    if (!plan.quota) return
    // 年卡将 365 天均分为 12 期，每期独立使用，避免按自然月切换少发或多发。
    const periods = plan.periods || 1
    const at = (i) => begins + Math.floor(((ends - begins) * i) / periods)
    for (let i = 0; i < periods; i++) {
        await q(
            'INSERT INTO credits(grant_id,begins,ends,total) VALUES($1,$2,$3,$4)',
            row.id,
            at(i),
            at(i + 1),
            plan.quota,
        )
    }
}

// 原子认领兑换码。若写入权益失败，事务回滚后原码仍可使用。
export async function redeem(db, uid, data) {
    await limit(db.q, 'redeem:' + uid, 10)
    check(typeof data.code === 'string', 400)
    await db.tx(async (q) => {
        const [card] = await q(
            `UPDATE codes SET uid=$1,redeemed=$2 WHERE digest=$3
            AND uid IS NULL AND voided IS NULL AND deadline>$2 RETURNING id,plan`,
            uid,
            Date.now(),
            digest(data.code.trim().toUpperCase()),
        )
        check(card, 409)
        await grant(q, uid, JSON.parse(card.plan), '兑换 #' + card.id)
    })
    return profile(db.q, uid)
}

// 只展示当期可用额度和下一期起点。未来续费、历史兑换均可核对。
export async function profile(q, uid) {
    const now = Date.now()
    const [user] = await q('SELECT id,login FROM users WHERE id=$1', uid)
    const [member] = await q(
        `SELECT max(ends) expiry FROM grants WHERE uid=$1
        AND member=1 AND cancelled IS NULL AND ends>$2`,
        uid,
        now,
    )
    const credits = await q(
        `SELECT g.label,c.total,c.used,c.begins,c.ends FROM credits c
        JOIN grants g ON g.id=c.grant_id WHERE g.uid=$1 AND g.cancelled IS NULL
        AND c.ends>$2 ORDER BY c.begins`,
        uid,
        now,
    )
    const active = credits.filter((c) => c.begins <= now)
    const history = await q(
        `SELECT label,source,begins,ends,cancelled FROM grants
        WHERE uid=$1 ORDER BY id DESC LIMIT 20`,
        uid,
    )
    return {
        ...user,
        permanent: uid === owner || member.expiry === forever,
        expiry: member.expiry,
        unlimited: uid === owner,
        active,
        history,
        next: credits[active.length],
        balance: active.reduce((sum, c) => sum + c.total - c.used, 0),
    }
}

export async function manage(db, action, data) {
    if (action === 'issue') return issue(db, data)
    const { id } = data
    check(integer(id, 1, Number.MAX_SAFE_INTEGER), 400)
    if (action === 'void') {
        const rows = await db.q(
            `UPDATE codes SET voided=$1 WHERE id=$2 AND uid IS NULL
            AND voided IS NULL RETURNING id`,
            Date.now(),
            id,
        )
        check(rows.length, 409)
    } else if (action === 'grant') {
        await db.tx((q) => grant(q, id, selectPlan(data), '后台开通'))
    } else {
        check(action === 'cancel' && id !== owner, 400)
        await db.tx(async (q) => {
            await q('SELECT id FROM users WHERE id=$1 FOR UPDATE', id)
            await q(
                `UPDATE grants SET cancelled=$1 WHERE uid=$2 AND member=1
                AND cancelled IS NULL AND ends>$1`,
                Date.now(),
                id,
            )
        })
    }
    return {}
}

// 可按用户名、数字 ID、批号和尾号检索；不给后台返回任何凭证摘要。
export async function dashboard(q, data) {
    const filter = '%' + String(data.search || '').slice(0, 60) + '%'
    const now = Date.now()
    const users = await q(
        `SELECT id,login,joined,
        (SELECT max(ends) FROM grants WHERE uid=u.id AND member=1 AND cancelled IS NULL) expiry,
        (SELECT sum(c.total-c.used)::bigint FROM credits c JOIN grants g ON g.id=c.grant_id
        WHERE uid=u.id AND cancelled IS NULL AND c.begins<=$2 AND c.ends>$2) balance,
        (SELECT count(*) FROM calls WHERE uid=u.id AND state='success') calls
        FROM users u WHERE login ILIKE $1 OR id::text ILIKE $1 ORDER BY joined DESC LIMIT 100`,
        filter,
        now,
    )
    const codes = await q(
        `SELECT c.id,hint,batch,plan,deadline,redeemed,uid,voided,login
        FROM codes c LEFT JOIN users u ON uid=u.id WHERE hint ILIKE $1 OR batch ILIKE $1
        OR login ILIKE $1 OR uid::text ILIKE $1 ORDER BY c.id DESC LIMIT 200`,
        filter,
    )
    const stats = await q(`SELECT task,model,state,count(*) calls,sum(input)::bigint AS input,
        sum(output)::bigint AS output,sum(cost) cost,count(cost) priced
        FROM calls GROUP BY task,model,state ORDER BY calls DESC`)
    const [totals] = await q(`SELECT (SELECT count(*) FROM users) users,
        count(*) cards,count(uid) redeemed FROM codes`)
    // 按发起时间归入北京时间自然日，失败但有用量的请求也计入成本。
    const daily = await q(`SELECT to_char(to_timestamp(created / 1000.0) AT TIME ZONE 'Asia/Shanghai',
        'YYYY-MM-DD') AS date, count(*) AS calls, count(cost) AS priced, sum(cost) AS cost
        FROM calls WHERE state <> 'pending' GROUP BY 1 ORDER BY 1 DESC LIMIT 30`)
    return { users, codes, stats, totals, owner, daily }
}
