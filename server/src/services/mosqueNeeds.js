import { upiInText } from './bankAccount.js'
import { notifyMosqueSubscribers } from './notifications.js'

const MAX_TARGET = 1_000_000_000
const MAX_AHEAD_MS = 367 * 24 * 60 * 60 * 1000
export const NEED_KINDS = ['volunteers', 'fundraising', 'items', 'other']

const SELECT_NEEDS = `
  SELECT n.id, n.kind, n.title, n.details, n.link, n.status, n.created_at, n.updated_at,
         n.target_amount, n.starts_at, n.ends_at, n.mosque_id AS mosque_db_id,
         COALESCE(m.legacy_id::text, m.id::text) AS public_id
  FROM mosque_needs n
  INNER JOIN mosques m ON m.id = n.mosque_id`

export function needFromRow(row) {
  return {
    id: String(row.id),
    mosqueId: String(row.public_id),
    kind: row.kind,
    title: row.title,
    details: row.details || '',
    link: row.link || '',
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    /** When people start seeing it, or null when they did at once. */
    startsAt: row.starts_at ? new Date(row.starts_at).toISOString() : null,
    /** When people stop seeing it, or null when the mosque closes it by hand. */
    endsAt: row.ends_at ? new Date(row.ends_at).toISOString() : null,
    /** Whole rupees the mosque hopes to collect, or null. */
    targetAmount: row.target_amount ? Number(row.target_amount) : null,
    /** Whole rupees the mosque has confirmed for this need. */
    receivedAmount: 0,
    /** True when the mosque has approved donation details, so donors can pay. */
    canDonate: false,
  }
}

/** Adds the confirmed total and whether donors can pay to fundraising needs. One mosque, or all when null. */
async function withMoney(client, rows, mosqueDbId = null) {
  const needs = rows.map(needFromRow)
  if (!rows.some((row) => row.kind === 'fundraising')) return needs
  const only = mosqueDbId ? ' AND mosque_id = $1' : ''
  const params = mosqueDbId ? [mosqueDbId] : []
  const { rows: sums } = await client.query(
    `SELECT need_id, SUM(amount) AS total FROM mosque_donations
     WHERE status = 'received' AND need_id IS NOT NULL${only} GROUP BY need_id`,
    params,
  )
  const { rows: payable } = await client.query(
    `SELECT mosque_id FROM mosque_donation_details WHERE status = 'approved' AND paused_at IS NULL${only}`,
    params,
  )
  const totals = new Map(sums.map((r) => [String(r.need_id), Number(r.total) || 0]))
  const open = new Set(payable.map((r) => String(r.mosque_id)))
  return needs.map((need, i) =>
    need.kind === 'fundraising'
      ? { ...need, receivedAmount: totals.get(need.id) ?? 0, canDonate: open.has(String(rows[i].mosque_db_id)) }
      : need,
  )
}

const SHOWING = (now) => `n.status = 'open' AND (n.starts_at IS NULL OR n.starts_at <= ${now}) AND (n.ends_at IS NULL OR n.ends_at > ${now})`

/** Newest first; one that started later than it was written counts from its start. */
const shownSince = (need) => Math.max(new Date(need.updatedAt).getTime(), need.startsAt ? new Date(need.startsAt).getTime() : 0)
const newestFirst = (needs) => needs.sort((a, b) => shownSince(b) - shownSince(a))

export async function listNeeds(client, mosqueDbId, { includeClosed = false } = {}) {
  const where = includeClosed
    ? 'WHERE n.mosque_id = $1'
    : `WHERE n.mosque_id = $1 AND ${SHOWING('$2')}`
  const params = includeClosed ? [mosqueDbId] : [mosqueDbId, new Date()]
  const { rows } = await client.query(`${SELECT_NEEDS} ${where} ORDER BY n.updated_at DESC LIMIT 50`, params)
  const needs = newestFirst(await withMoney(client, rows, mosqueDbId))
  return [...needs.filter((n) => n.status === 'open'), ...needs.filter((n) => n.status !== 'open')]
}

/** Open needs of every mosque, newest first, for the cards on Home. */
export async function listOpenNeeds(client) {
  const { rows } = await client.query(
    `${SELECT_NEEDS} WHERE ${SHOWING('$1')} ORDER BY n.updated_at DESC LIMIT 500`,
    [new Date()],
  )
  return newestFirst(await withMoney(client, rows))
}

/** When the next waiting need starts, so open apps know when to load the list again. Null when none waits. */
export async function nextNeedStart(client) {
  const { rows } = await client.query(
    `SELECT starts_at FROM mosque_needs WHERE status = 'open' AND starts_at > $1 ORDER BY starts_at LIMIT 1`,
    [new Date()],
  )
  return rows[0] ? new Date(rows[0].starts_at).toISOString() : null
}

export async function fetchNeedById(client, id) {
  const { rows } = await client.query(`${SELECT_NEEDS} WHERE n.id = $1`, [id])
  return rows[0] ? (await withMoney(client, rows, rows[0].mosque_db_id))[0] : null
}

const KIND_LABEL = { volunteers: 'Volunteers', fundraising: 'Fundraising', items: 'Items' }

/** What followers read when a mosque adds a need. */
export function needNotice(need, mosqueName) {
  const label = KIND_LABEL[need.kind]
  const target = need.targetAmount ? ` (target ₹${need.targetAmount.toLocaleString('en-IN')})` : ''
  const details = need.details.length > 140 ? `${need.details.slice(0, 139).trimEnd()}…` : need.details
  return {
    type: 'need',
    title: `${mosqueName} needs your help`,
    body: [`${label ? `${label}: ` : ''}${need.title}${target}`, details].filter(Boolean).join('\n'),
  }
}

/**
 * Tells followers about a need they can now see, once. Does nothing while it waits, when it is closed or
 * over, or when they were told already. Returns how many were told.
 */
export async function announceNeed(client, id) {
  const now = new Date()
  // Turning the flag off first means that two servers or two taps can never both send it.
  const { rows } = await client.query(
    `UPDATE mosque_needs SET notify_pending = FALSE
     WHERE id = $1 AND notify_pending = TRUE AND status = 'open'
       AND (starts_at IS NULL OR starts_at <= $2) AND (ends_at IS NULL OR ends_at > $2)
     RETURNING mosque_id, ends_at`,
    [id, now],
  )
  if (!rows[0]) return 0
  const { mosque_id: mosqueDbId, ends_at: endsAt } = rows[0]
  try {
    const need = await fetchNeedById(client, id)
    const { rows: mosques } = await client.query(`SELECT name FROM mosques WHERE id = $1`, [mosqueDbId])
    const payload = { ...needNotice(need, mosques[0].name), refId: id, expiresAt: endsAt }
    return (await notifyMosqueSubscribers(client, mosqueDbId, payload)).notified
  } catch (err) {
    console.warn('[notify] need fan-out failed', err instanceof Error ? err.message : err)
    // Try again later only if nobody has it yet, so no one gets it twice.
    const { rows: sent } = await client.query(`SELECT id FROM notifications WHERE type = 'need' AND ref_id = $1 LIMIT 1`, [id])
    if (!sent.length) await client.query(`UPDATE mosque_needs SET notify_pending = TRUE WHERE id = $1`, [id])
    return 0
  }
}

/** Tells followers about every need whose start time has come. Runs on a timer. */
export async function announceStartedNeeds(client) {
  const { rows } = await client.query(
    `SELECT id FROM mosque_needs
     WHERE notify_pending = TRUE AND status = 'open'
       AND (starts_at IS NULL OR starts_at <= $1) AND (ends_at IS NULL OR ends_at > $1)
     ORDER BY starts_at LIMIT 50`,
    [new Date()],
  )
  for (const row of rows) await announceNeed(client, row.id)
}

/** What is wrong with a start and end time together, or null. */
export function needTimesError(startsAt, endsAt) {
  if (!startsAt || !endsAt || new Date(startsAt).getTime() <= Date.now()) return null
  return new Date(endsAt).getTime() <= new Date(startsAt).getTime() ? 'The end time must be after the start time' : null
}

/** Only plain https links, so a need can never open an app scheme or a script URL. */
function cleanLink(raw) {
  const text = String(raw || '').trim()
  if (!text) return ''
  try {
    const url = new URL(text)
    return url.protocol === 'https:' ? url.toString().slice(0, 500) : null
  } catch {
    return null
  }
}

/** Returns `{ error }` for bad input, otherwise the cleaned fields. `partial` allows updates of single fields. */
export function needFieldsFromBody(body, { partial = false } = {}) {
  const upi = upiInText(body?.title, body?.details, body?.link)
  if (upi) return upi
  const out = {}
  if (!partial || body?.kind !== undefined) {
    const kind = String(body?.kind || '')
    if (!NEED_KINDS.includes(kind)) return { error: 'Pick what kind of help is needed' }
    out.kind = kind
  }
  if (!partial || body?.title !== undefined) {
    const title = String(body?.title || '').trim().slice(0, 160)
    if (!title) return { error: 'Give it a short title' }
    out.title = title
  }
  if (!partial || body?.details !== undefined) out.details = String(body?.details || '').trim().slice(0, 1000)
  if (!partial || body?.link !== undefined) {
    const link = cleanLink(body?.link)
    if (link === null) return { error: 'Links must start with https://' }
    out.link = link
  }
  if (body?.targetAmount !== undefined) {
    const empty = body.targetAmount === null || body.targetAmount === ''
    const amount = empty ? null : Number(body.targetAmount)
    if (!empty && (!Number.isInteger(amount) || amount < 1 || amount > MAX_TARGET)) {
      return { error: 'Enter the target in whole rupees' }
    }
    out.target_amount = amount
  }
  if (body?.startsAt !== undefined) {
    const at = body.startsAt === null || body.startsAt === '' ? null : new Date(String(body.startsAt))
    if (at && Number.isNaN(at.getTime())) return { error: 'Pick a valid start time' }
    if (at && at.getTime() - Date.now() > MAX_AHEAD_MS) return { error: 'The start time can be up to a year ahead' }
    // A time that has just passed means now.
    out.starts_at = at && at.getTime() > Date.now() ? at : null
  }
  if (body?.endsAt !== undefined) {
    const at = body.endsAt === null || body.endsAt === '' ? null : new Date(String(body.endsAt))
    if (at) {
      const ahead = at.getTime() - Date.now()
      if (Number.isNaN(ahead)) return { error: 'Pick a valid end time' }
      if (ahead <= 0) return { error: 'The end time has already passed' }
      if (ahead > MAX_AHEAD_MS) return { error: 'The end time can be up to a year ahead' }
    }
    out.ends_at = at
  }
  if (body?.status !== undefined) {
    const status = String(body.status)
    if (status !== 'open' && status !== 'closed') return { error: 'Status must be open or closed' }
    out.status = status
  }
  return out
}
