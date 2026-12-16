import { createHash, randomUUID } from 'node:crypto'

/** A listener who never sent "leave" (app killed) is counted for at most this long. */
const MAX_LISTEN_MS = 30 * 60 * 1000
/** Agora's audio price per 1,000 minutes and the monthly free allowance (approximate, check your plan). */
export const AGORA_FREE_MINUTES = 10000
export const AGORA_USD_PER_1000 = 0.99

function visitorKey(userId, ip, agent) {
  if (userId) return `u:${userId}`
  return `a:${createHash('sha256').update(`${ip || ''}|${agent || ''}`).digest('hex').slice(0, 24)}`
}

/** A person started listening. Returns the id the app sends back when they stop. */
export async function openListen(client, { mosqueDbId, userId, ip, agent }) {
  const { rows } = await client.query(
    `SELECT id FROM mosque_live_azan_sessions WHERE mosque_id = $1 AND status = 'live' ORDER BY started_at DESC LIMIT 1`,
    [mosqueDbId],
  )
  if (!rows[0]) return null
  const id = randomUUID()
  await client.query(
    `INSERT INTO azan_listens (id, session_id, mosque_id, user_id, visitor) VALUES ($1,$2,$3,$4,$5)`,
    [id, rows[0].id, mosqueDbId, userId || null, visitorKey(userId, ip, agent)],
  )
  return id
}

/** A person stopped listening. Without an id, closes the newest open one for this visitor. */
export async function closeListen(client, { mosqueDbId, listenId, userId, ip, agent }) {
  if (listenId) {
    await client.query(
      `UPDATE azan_listens SET left_at = NOW() WHERE id = $1 AND mosque_id = $2 AND left_at IS NULL`,
      [listenId, mosqueDbId],
    )
    return
  }
  const { rows } = await client.query(
    `SELECT id FROM azan_listens WHERE mosque_id = $1 AND visitor = $2 AND left_at IS NULL ORDER BY joined_at DESC LIMIT 1`,
    [mosqueDbId, visitorKey(userId, ip, agent)],
  )
  if (rows[0]) await client.query(`UPDATE azan_listens SET left_at = NOW() WHERE id = $1`, [rows[0].id])
}

/** The broadcast ended: everybody still listening is done too. */
export async function closeAllListens(client, mosqueDbId) {
  await client.query(`UPDATE azan_listens SET left_at = NOW() WHERE mosque_id = $1 AND left_at IS NULL`, [mosqueDbId])
}

const minutesBetween = (from, to) => Math.max(0, (to - from) / 60000)
const round1 = (n) => Math.round(n * 10) / 10

/**
 * Minutes used in the last `days` days: broadcast (the mosque's sender) and listening (everyone else),
 * grouped by mosque, by person and by day.
 */
export async function usageReport(client, days) {
  const now = new Date()
  const since = new Date(now.getTime() - days * 86400000)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const from = since < monthStart ? since : monthStart

  const { rows: sessions } = await client.query(
    `SELECT s.id, s.mosque_id, s.started_by, s.prayer_name, s.status, s.started_at, s.ended_at,
            m.name AS mosque_name, m.city, m.area
     FROM mosque_live_azan_sessions s INNER JOIN mosques m ON m.id = s.mosque_id
     WHERE s.started_at >= $1`,
    [from],
  )
  const { rows: listens } = await client.query(
    `SELECT l.id, l.session_id, l.mosque_id, l.user_id, l.visitor, l.joined_at, l.left_at,
            m.name AS mosque_name, m.city, m.area
     FROM azan_listens l INNER JOIN mosques m ON m.id = l.mosque_id
     WHERE l.joined_at >= $1`,
    [from],
  )
  const { rows: users } = await client.query(`SELECT id, full_name, mobile, role FROM users`)
  const userById = new Map(users.map((u) => [u.id, u]))
  const sessionById = new Map(sessions.map((s) => [s.id, s]))

  const mosques = new Map()
  const people = new Map()
  const daily = new Map()
  let monthMinutes = 0
  const totals = { broadcast: 0, listen: 0, sessions: 0, listens: 0 }
  const listenerSet = new Set()

  const mosqueRow = (id, row) => {
    if (!mosques.has(id)) {
      mosques.set(id, {
        mosqueId: id, name: row.mosque_name, city: row.city, area: row.area,
        sessions: 0, broadcastMinutes: 0, listenMinutes: 0, listeners: new Set(), lastAt: null,
      })
    }
    return mosques.get(id)
  }
  const personRow = (key, userId) => {
    if (!people.has(key)) {
      const u = userId ? userById.get(userId) : null
      people.set(key, {
        userId: userId || null,
        name: u ? u.full_name : 'Not signed in',
        mobile: u?.mobile || '',
        role: u ? u.role : 'guest',
        broadcastMinutes: 0, listenMinutes: 0, sessions: 0, listens: 0, mosques: new Set(), lastAt: null,
      })
    }
    return people.get(key)
  }
  const dayKey = (d) => d.toISOString().slice(0, 10)
  const bumpDaily = (d, kind, mins) => {
    const k = dayKey(d)
    const cur = daily.get(k) || { day: k, broadcast: 0, listen: 0 }
    cur[kind] += mins
    daily.set(k, cur)
  }
  const later = (a, b) => (!a || b > a ? b : a)

  for (const s of sessions) {
    const started = new Date(s.started_at)
    const ended = s.ended_at ? new Date(s.ended_at) : now
    const mins = minutesBetween(started, ended)
    if (started >= monthStart) monthMinutes += mins
    if (started < since) continue
    const m = mosqueRow(s.mosque_id, s)
    m.sessions += 1
    m.broadcastMinutes += mins
    m.lastAt = later(m.lastAt, started)
    totals.broadcast += mins
    totals.sessions += 1
    bumpDaily(started, 'broadcast', mins)
    if (s.started_by) {
      const p = personRow(`u:${s.started_by}`, s.started_by)
      p.broadcastMinutes += mins
      p.sessions += 1
      p.mosques.add(s.mosque_name)
      p.lastAt = later(p.lastAt, started)
    }
  }

  for (const l of listens) {
    const joined = new Date(l.joined_at)
    const session = l.session_id ? sessionById.get(l.session_id) : null
    const sessionEnd = session ? (session.ended_at ? new Date(session.ended_at) : now) : now
    const capped = new Date(Math.min(joined.getTime() + MAX_LISTEN_MS, sessionEnd.getTime(), now.getTime()))
    const left = l.left_at ? new Date(Math.min(new Date(l.left_at).getTime(), joined.getTime() + MAX_LISTEN_MS)) : capped
    const mins = minutesBetween(joined, left)
    if (joined >= monthStart) monthMinutes += mins
    if (joined < since) continue
    const m = mosqueRow(l.mosque_id, l)
    m.listenMinutes += mins
    m.listeners.add(l.visitor)
    m.lastAt = later(m.lastAt, joined)
    totals.listen += mins
    totals.listens += 1
    listenerSet.add(l.visitor)
    bumpDaily(joined, 'listen', mins)
    const p = personRow(l.user_id ? `u:${l.user_id}` : 'guest', l.user_id)
    p.listenMinutes += mins
    p.listens += 1
    p.mosques.add(l.mosque_name)
    p.lastAt = later(p.lastAt, joined)
  }

  const total = totals.broadcast + totals.listen
  const billable = Math.max(0, monthMinutes - AGORA_FREE_MINUTES)
  return {
    days,
    since: since.toISOString(),
    totals: {
      broadcastMinutes: round1(totals.broadcast),
      listenMinutes: round1(totals.listen),
      totalMinutes: round1(total),
      sessions: totals.sessions,
      listens: totals.listens,
      uniqueListeners: listenerSet.size,
    },
    agora: {
      monthMinutes: round1(monthMinutes),
      freeMinutes: AGORA_FREE_MINUTES,
      estimatedMonthCostUsd: Math.round((billable / 1000) * AGORA_USD_PER_1000 * 100) / 100,
      usdPer1000: AGORA_USD_PER_1000,
    },
    daily: [...daily.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((d) => ({ day: d.day, broadcast: round1(d.broadcast), listen: round1(d.listen) })),
    mosques: [...mosques.values()]
      .map((m) => ({
        mosqueId: m.mosqueId, name: m.name, city: m.city, area: m.area, sessions: m.sessions,
        broadcastMinutes: round1(m.broadcastMinutes), listenMinutes: round1(m.listenMinutes),
        totalMinutes: round1(m.broadcastMinutes + m.listenMinutes),
        uniqueListeners: m.listeners.size, lastAt: m.lastAt ? m.lastAt.toISOString() : null,
      }))
      .sort((a, b) => b.totalMinutes - a.totalMinutes),
    people: [...people.values()]
      .map((p) => ({
        userId: p.userId, name: p.name, mobile: p.mobile, role: p.role, sessions: p.sessions, listens: p.listens,
        broadcastMinutes: round1(p.broadcastMinutes), listenMinutes: round1(p.listenMinutes),
        totalMinutes: round1(p.broadcastMinutes + p.listenMinutes),
        mosques: [...p.mosques].slice(0, 5), lastAt: p.lastAt ? p.lastAt.toISOString() : null,
      }))
      .sort((a, b) => b.totalMinutes - a.totalMinutes),
  }
}
