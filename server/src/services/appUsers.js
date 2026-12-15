import { randomUUID } from 'node:crypto'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
export const PLANS = ['free', 'premium']

const TOUCH_EVERY_MS = 10 * MINUTE
const lastTouch = new Map()

/** Records that a signed-in user was just active. Throttled so it is not a write per request. */
export async function touchUser(pool, userId, { platform = '', appVersion = '', force = false } = {}) {
  const now = Date.now()
  if (!force && now - (lastTouch.get(userId) || 0) < TOUCH_EVERY_MS) return
  lastTouch.set(userId, now)
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    await client.query(
      `UPDATE users SET last_seen_at = NOW(),
         platform = CASE WHEN $2 <> '' THEN $2 ELSE platform END,
         app_version = CASE WHEN $3 <> '' THEN $3 ELSE app_version END
       WHERE id = $1`,
      [userId, String(platform).slice(0, 32), String(appVersion).slice(0, 32)],
    )
  } finally {
    client.release()
  }
}

export async function recordLogin(client, userId) {
  await client.query(
    `UPDATE users SET last_login_at = NOW(), last_seen_at = NOW(), login_count = login_count + 1 WHERE id = $1`,
    [userId],
  )
}

export async function recordDeletion(client, userId) {
  const { rows } = await client.query(
    `SELECT role, plan, created_at, last_seen_at FROM users WHERE id = $1`,
    [userId],
  )
  const u = rows[0]
  if (!u) return
  await client.query(
    `INSERT INTO user_deletions (id, role, plan, signed_up_at, last_seen_at) VALUES ($1,$2,$3,$4,$5)`,
    [randomUUID(), String(u.role), u.plan || 'free', u.created_at, u.last_seen_at],
  )
}

const iso = (d) => (d ? new Date(d).toISOString() : null)
const ago = (ms) => new Date(Date.now() - ms)

/** Headline numbers for the owner's Users dashboard. */
export async function userSummary(client) {
  const online = ago(5 * MINUTE)
  const d1 = ago(DAY)
  const d7 = ago(7 * DAY)
  const d30 = ago(30 * DAY)
  const { rows } = await client.query(
    `SELECT
       COUNT(*)::int AS total,
       SUM(CASE WHEN is_active THEN 1 ELSE 0 END)::int AS active_accounts,
       SUM(CASE WHEN is_active THEN 0 ELSE 1 END)::int AS deactivated,
       SUM(CASE WHEN role = 'app_user' THEN 1 ELSE 0 END)::int AS app_users,
       SUM(CASE WHEN role = 'mosque_manager' THEN 1 ELSE 0 END)::int AS managers,
       SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END)::int AS admins,
       SUM(CASE WHEN last_seen_at >= $1 THEN 1 ELSE 0 END)::int AS online_now,
       SUM(CASE WHEN last_seen_at >= $2 THEN 1 ELSE 0 END)::int AS dau,
       SUM(CASE WHEN last_seen_at >= $3 THEN 1 ELSE 0 END)::int AS wau,
       SUM(CASE WHEN last_seen_at >= $4 THEN 1 ELSE 0 END)::int AS mau,
       SUM(CASE WHEN last_seen_at IS NULL THEN 1 ELSE 0 END)::int AS never_seen,
       SUM(CASE WHEN created_at >= $2 THEN 1 ELSE 0 END)::int AS new_24h,
       SUM(CASE WHEN created_at >= $3 THEN 1 ELSE 0 END)::int AS new_7d,
       SUM(CASE WHEN created_at >= $4 THEN 1 ELSE 0 END)::int AS new_30d,
       SUM(CASE WHEN plan = 'premium' THEN 1 ELSE 0 END)::int AS premium
     FROM users`,
    [online, d1, d7, d30],
  )
  const r = rows[0] || {}
  const n = (k) => Number(r[k] || 0)
  const { rows: del } = await client.query(`SELECT COUNT(*)::int AS n FROM user_deletions`)
  const { rows: del30 } = await client.query(`SELECT COUNT(*)::int AS n FROM user_deletions WHERE deleted_at >= $1`, [d30])
  const { rows: subs } = await client.query(`SELECT COUNT(DISTINCT user_id)::int AS n FROM mosque_subscriptions`)
  const { rows: push } = await client.query(`SELECT COUNT(DISTINCT user_id)::int AS n FROM user_push_tokens`)
  const { rows: plats } = await client.query(
    `SELECT platform, COUNT(DISTINCT user_id)::int AS n FROM user_push_tokens GROUP BY platform`,
  )
  const { rows: recent } = await client.query(`SELECT created_at FROM users WHERE created_at >= $1`, [ago(14 * DAY)])

  const days = []
  for (let i = 13; i >= 0; i -= 1) {
    const day = new Date(Date.now() - i * DAY)
    days.push({ date: day.toISOString().slice(0, 10), signups: 0 })
  }
  for (const row of recent) {
    const key = new Date(row.created_at).toISOString().slice(0, 10)
    const hit = days.find((d) => d.date === key)
    if (hit) hit.signups += 1
  }
  const total = n('total')
  return {
    total,
    accounts: { active: n('active_accounts'), deactivated: n('deactivated'), deleted: del[0]?.n || 0, deleted30d: del30[0]?.n || 0 },
    roles: { appUsers: n('app_users'), managers: n('managers'), admins: n('admins') },
    activity: {
      onlineNow: n('online_now'),
      today: n('dau'),
      week: n('wau'),
      month: n('mau'),
      inactive: Math.max(0, total - n('mau')),
      neverOpened: n('never_seen'),
    },
    signups: { today: n('new_24h'), week: n('new_7d'), month: n('new_30d'), perDay: days },
    engagement: { followingMosques: subs[0]?.n || 0, pushEnabled: push[0]?.n || 0 },
    platforms: plats.map((p) => ({ platform: p.platform || 'unknown', users: p.n })),
    plans: { free: total - n('premium'), premium: n('premium') },
  }
}

function filterSql(q, params) {
  const where = []
  const add = (v) => {
    params.push(v)
    return `$${params.length}`
  }
  if (q.search) {
    const like = `%${String(q.search).toLowerCase().trim()}%`
    const p = add(like)
    where.push(`(LOWER(full_name) LIKE ${p} OR LOWER(email) LIKE ${p} OR COALESCE(mobile,'') LIKE ${p})`)
  }
  if (q.role && ['admin', 'mosque_manager', 'app_user'].includes(q.role)) where.push(`role = ${add(q.role)}`)
  if (q.status === 'active') where.push('is_active = TRUE')
  if (q.status === 'deactivated') where.push('is_active = FALSE')
  if (q.plan && PLANS.includes(q.plan)) where.push(`plan = ${add(q.plan)}`)
  if (q.activity === 'online') where.push(`last_seen_at >= ${add(ago(5 * MINUTE))}`)
  if (q.activity === 'today') where.push(`last_seen_at >= ${add(ago(DAY))}`)
  if (q.activity === 'week') where.push(`last_seen_at >= ${add(ago(7 * DAY))}`)
  if (q.activity === 'inactive') where.push(`(last_seen_at IS NULL OR last_seen_at < ${add(ago(30 * DAY))})`)
  if (q.activity === 'never') where.push('last_seen_at IS NULL')
  return where.length ? `WHERE ${where.join(' AND ')}` : ''
}

function mapUser(row) {
  const seen = row.last_seen_at ? new Date(row.last_seen_at).getTime() : null
  const status = row.is_active === false ? 'deactivated' : 'active'
  const activity = seen === null ? 'never' : Date.now() - seen <= 5 * MINUTE ? 'online' : Date.now() - seen <= 30 * DAY ? 'recent' : 'inactive'
  return {
    id: row.id,
    name: row.full_name,
    mobile: row.mobile || '',
    email: row.email,
    role: row.role,
    status,
    activity,
    plan: row.plan || 'free',
    planExpiresAt: iso(row.plan_expires_at),
    platform: row.platform || '',
    appVersion: row.app_version || '',
    loginCount: Number(row.login_count || 0),
    lastSeenAt: iso(row.last_seen_at),
    lastLoginAt: iso(row.last_login_at),
    createdAt: iso(row.created_at),
  }
}

const COLUMNS = `id, email, full_name, mobile, role, is_active, created_at, last_seen_at, last_login_at,
  login_count, platform, app_version, plan, plan_expires_at`

export async function listUsers(client, q) {
  const params = []
  const where = filterSql(q, params)
  const limit = Math.min(100, Math.max(1, Number(q.limit) || 30))
  const offset = Math.max(0, Number(q.offset) || 0)
  const order =
    q.sort === 'seen'
      ? 'ORDER BY last_seen_at DESC NULLS LAST, created_at DESC'
      : q.sort === 'name'
        ? 'ORDER BY LOWER(full_name) ASC'
        : 'ORDER BY created_at DESC'
  const { rows: count } = await client.query(`SELECT COUNT(*)::int AS n FROM users ${where}`, params)
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM users ${where} ${order} LIMIT ${limit} OFFSET ${offset}`,
    params,
  )
  return { total: count[0]?.n || 0, users: rows.map(mapUser) }
}

export async function userDetail(client, id) {
  const { rows } = await client.query(`SELECT ${COLUMNS}, admin_note FROM users WHERE id = $1`, [id])
  if (!rows[0]) return null
  const base = mapUser(rows[0])
  const { rows: managed } = await client.query(
    `SELECT m.id, m.name, m.city FROM mosque_assignments a INNER JOIN mosques m ON m.id = a.mosque_id WHERE a.user_id = $1`,
    [id],
  )
  const { rows: following } = await client.query(
    `SELECT m.id, m.name, m.city, s.created_at FROM mosque_subscriptions s INNER JOIN mosques m ON m.id = s.mosque_id
     WHERE s.user_id = $1 ORDER BY s.created_at DESC LIMIT 50`,
    [id],
  )
  const { rows: tokens } = await client.query(
    `SELECT platform, updated_at FROM user_push_tokens WHERE user_id = $1 ORDER BY updated_at DESC`,
    [id],
  )
  const { rows: reqs } = await client.query(`SELECT COUNT(*)::int AS n FROM mosque_requests WHERE submitted_by = $1`, [id])
  return {
    ...base,
    adminNote: rows[0].admin_note || '',
    managedMosques: managed.map((m) => ({ id: m.id, name: m.name, city: m.city })),
    followedMosques: following.map((m) => ({ id: m.id, name: m.name, city: m.city, since: iso(m.created_at) })),
    devices: tokens.map((t) => ({ platform: t.platform, lastSeenAt: iso(t.updated_at) })),
    mosqueRequests: reqs[0]?.n || 0,
  }
}
