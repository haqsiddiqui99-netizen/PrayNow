import { createHash, randomUUID } from 'node:crypto'

export const EVENT_KINDS = ['view', 'call', 'whatsapp', 'website', 'directions', 'save', 'contact']
/** Taps that show a person wanted to reach the business. `contact` is what older app builds send. */
export const CONTACT_KINDS = ['call', 'whatsapp', 'website', 'directions', 'contact']
export const ENQUIRY_STATUSES = ['new', 'sent', 'quoted', 'booked', 'lost']

function ymd(date = new Date()) {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}

function visitorKey(userId, ip, agent) {
  if (userId) return `u:${userId}`
  return `a:${createHash('sha256').update(`${ip || ''}|${agent || ''}`).digest('hex').slice(0, 24)}`
}

/**
 * Records one action per visitor, kind and day. Returns false when it was already counted.
 * The listing counters stay in step so older screens keep showing numbers.
 */
export async function recordEvent(client, { listingId, kind, userId, ip, agent }) {
  const { rows: found } = await client.query(
    `SELECT id FROM halal_listings WHERE id = $1 AND is_active = TRUE`,
    [listingId],
  )
  if (!found[0]) return false
  const visitor = visitorKey(userId, ip, agent)
  const day = ymd()
  const { rows: dup } = await client.query(
    `SELECT id FROM halal_events WHERE listing_id = $1 AND kind = $2 AND visitor = $3 AND day = $4`,
    [listingId, kind, visitor, day],
  )
  if (dup[0]) return false
  try {
    await client.query(
      `INSERT INTO halal_events (id, listing_id, kind, visitor, user_id, day) VALUES ($1,$2,$3,$4,$5,$6)`,
      [randomUUID(), listingId, kind, visitor, userId || null, day],
    )
  } catch {
    return false // a parallel request counted it first
  }
  if (kind === 'view') {
    await client.query(`UPDATE halal_listings SET views = views + 1 WHERE id = $1`, [listingId])
  } else if (CONTACT_KINDS.includes(kind)) {
    await client.query(`UPDATE halal_listings SET contacts = contacts + 1 WHERE id = $1`, [listingId])
  }
  return true
}

function clean(raw, max) {
  return String(raw ?? '').trim().slice(0, max)
}

export function enquiryFromBody(body) {
  const b = body || {}
  const name = clean(b.name, 120)
  if (!name) return { error: 'Please enter your name' }
  const mobile = clean(b.mobile, 20)
  if (mobile.replace(/\D/g, '').length < 8) return { error: 'Please enter a valid mobile number' }
  const group = Math.round(Number(b.groupSize))
  return {
    fields: {
      name,
      mobile,
      message: clean(b.message, 1000),
      groupSize: Number.isFinite(group) && group > 0 ? Math.min(group, 500) : 0,
      travelWhen: clean(b.travelWhen, 60),
    },
  }
}

/** One enquiry per person and business per day, so a double tap does not double the count. */
export async function insertEnquiry(client, listingId, userId, fields) {
  const { rows: listing } = await client.query(
    `SELECT id, name FROM halal_listings WHERE id = $1 AND is_active = TRUE`,
    [listingId],
  )
  if (!listing[0]) return { status: 404, error: 'Listing not found' }
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const { rows: recent } = await client.query(
    `SELECT id FROM halal_enquiries WHERE listing_id = $1 AND user_id = $2 AND created_at >= $3`,
    [listingId, userId, since],
  )
  if (recent[0]) return { status: 429, error: 'You already sent an enquiry to this business today' }
  const id = randomUUID()
  await client.query(
    `INSERT INTO halal_enquiries (id, listing_id, user_id, name, mobile, message, group_size, travel_when)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, listingId, userId, fields.name, fields.mobile, fields.message, fields.groupSize, fields.travelWhen],
  )
  return { status: 201, id, listingName: listing[0].name }
}

const iso = (d) => (d ? new Date(d).toISOString() : null)

/** Per-business numbers for the last `days` days, for the owner's lead report. */
export async function leadReport(client, days) {
  const span = Math.min(365, Math.max(1, Number(days) || 30))
  const from = ymd(new Date(Date.now() - (span - 1) * 24 * 60 * 60 * 1000))
  const since = new Date(Date.now() - span * 24 * 60 * 60 * 1000)

  const { rows: listings } = await client.query(
    `SELECT id, name, category, city, featured, verified, phone, whatsapp FROM halal_listings WHERE is_active = TRUE`,
  )
  const { rows: events } = await client.query(
    `SELECT listing_id, kind, COUNT(*)::int AS n FROM halal_events WHERE day >= $1 GROUP BY listing_id, kind`,
    [from],
  )
  const { rows: people } = await client.query(
    `SELECT listing_id, COUNT(DISTINCT visitor)::int AS n FROM halal_events
     WHERE day >= $1 AND kind <> 'view' AND kind <> 'save' GROUP BY listing_id`,
    [from],
  )
  const { rows: enq } = await client.query(
    `SELECT listing_id, status, COUNT(*)::int AS n FROM halal_enquiries WHERE created_at >= $1 GROUP BY listing_id, status`,
    [since],
  )

  const byId = new Map()
  for (const l of listings) {
    byId.set(l.id, {
      id: l.id,
      name: l.name,
      category: l.category,
      city: l.city,
      featured: Boolean(l.featured),
      verified: Boolean(l.verified),
      phone: l.phone || '',
      whatsapp: l.whatsapp || '',
      views: 0,
      calls: 0,
      whatsapps: 0,
      websites: 0,
      directions: 0,
      saves: 0,
      otherTaps: 0,
      reached: 0,
      enquiries: 0,
      booked: 0,
    })
  }
  for (const e of events) {
    const row = byId.get(e.listing_id)
    if (!row) continue
    if (e.kind === 'view') row.views += e.n
    else if (e.kind === 'call') row.calls += e.n
    else if (e.kind === 'whatsapp') row.whatsapps += e.n
    else if (e.kind === 'website') row.websites += e.n
    else if (e.kind === 'directions') row.directions += e.n
    else if (e.kind === 'save') row.saves += e.n
    else row.otherTaps += e.n
  }
  for (const p of people) {
    const row = byId.get(p.listing_id)
    if (row) row.reached = p.n
  }
  for (const e of enq) {
    const row = byId.get(e.listing_id)
    if (!row) continue
    row.enquiries += e.n
    if (e.status === 'booked') row.booked += e.n
  }
  const rows = [...byId.values()]
    .filter((r) => r.views || r.reached || r.enquiries || r.saves)
    .sort((a, b) => b.enquiries - a.enquiries || b.reached - a.reached || b.views - a.views)
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0)
  return {
    days: span,
    from,
    totals: { views: sum('views'), reached: sum('reached'), enquiries: sum('enquiries'), booked: sum('booked') },
    listings: rows,
  }
}

export async function listEnquiries(client, { status, listingId, limit }) {
  const params = []
  const where = []
  if (status && ENQUIRY_STATUSES.includes(status)) {
    params.push(status)
    where.push(`e.status = $${params.length}`)
  }
  if (listingId) {
    params.push(listingId)
    where.push(`e.listing_id = $${params.length}`)
  }
  const cap = Math.min(200, Math.max(1, Number(limit) || 100))
  const { rows } = await client.query(
    `SELECT e.id, e.listing_id, e.name, e.mobile, e.message, e.group_size, e.travel_when, e.status, e.note,
            e.created_at, l.name AS listing_name, l.phone AS listing_phone, l.whatsapp AS listing_whatsapp
     FROM halal_enquiries e INNER JOIN halal_listings l ON l.id = e.listing_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY e.created_at DESC LIMIT ${cap}`,
    params,
  )
  return rows.map((r) => ({
    id: r.id,
    listingId: r.listing_id,
    listingName: r.listing_name,
    listingPhone: r.listing_phone || '',
    listingWhatsapp: r.listing_whatsapp || '',
    name: r.name,
    mobile: r.mobile,
    message: r.message || '',
    groupSize: Number(r.group_size) || 0,
    travelWhen: r.travel_when || '',
    status: r.status,
    note: r.note || '',
    createdAt: iso(r.created_at),
  }))
}
