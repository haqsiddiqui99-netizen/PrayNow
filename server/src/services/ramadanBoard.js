import { randomUUID } from 'node:crypto'
import { upiInText } from './bankAccount.js'
import { giveOpen, givesFor, managerOffers } from './iftarOffers.js'
import { DAYS_AHEAD, daysBetween, moonDates } from './moonDates.js'
import { adminIdsWith } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'

const IFTAR = ['none', 'daily', 'days']
const IFTAR_FOR = ['all', 'travellers', 'needy']
const ITIKAF = ['none', 'ask', 'places']
const STAYS = ['ten', 'some']

/** People see the boards, and can ask for itikaf, from 10 days before Ramadan until Eid. */
export const boardsOpen = ({ ramadan, today }) =>
  Boolean(ramadan) && daysBetween(today, ramadan.date) <= DAYS_AHEAD && today <= ramadan.eid

const wholeNumber = (value, max) => {
  const n = value === '' || value == null ? 0 : Number(value)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}
const text = (value, max) => String(value ?? '').trim().slice(0, max)

/** Returns `{ error }` for bad input, otherwise the cleaned board. Zero, 'none' and empty mean not shown. */
export function boardFromBody(body) {
  const fitrah = wholeNumber(body?.fitrah, 5000)
  if (fitrah === null) return { error: 'Enter fitrah in whole rupees, up to 5000.' }
  const khatamNight = wholeNumber(body?.khatamNight, 30)
  if (khatamNight === null) return { error: 'Khatam is on a night from 1 to 30.' }
  if (!IFTAR.includes(body?.iftar) || !ITIKAF.includes(body?.itikaf)) return { error: 'Please fill in the form again.' }
  const iftarDays = body.iftar === 'days' && Array.isArray(body.iftarDays) ? [0, 1, 2, 3, 4, 5, 6].filter((d) => body.iftarDays.includes(d)) : []
  if (body.iftar === 'days' && !iftarDays.length) return { error: 'Choose the days iftar is served.' }
  const itikafPlaces = body.itikaf === 'places' ? wholeNumber(body.itikafPlaces, 1000) : 0
  if (itikafPlaces === null || (body.itikaf === 'places' && !itikafPlaces)) return { error: 'Enter how many people can sit itikaf.' }
  const iftarNote = body.iftar === 'none' ? '' : text(body.iftarNote, 200)
  const itikafNote = body.itikaf === 'none' ? '' : text(body.itikafNote, 200)
  const iftarPeople = wholeNumber(body.iftarPeople, 5000)
  if (iftarPeople === null) return { error: 'Enter about how many people come, up to 5000.' }
  const upi = upiInText(iftarNote, itikafNote)
  if (upi) return upi
  return {
    fitrah,
    khatamNight,
    iftar: body.iftar,
    iftarDays,
    iftarFor: IFTAR_FOR.includes(body.iftarFor) ? body.iftarFor : 'all',
    iftarNote,
    // Older apps do not send it, and must not turn it off.
    iftarGive: body.iftar === 'none' ? false : typeof body.iftarGive === 'boolean' ? body.iftarGive : null,
    iftarPeople,
    itikaf: body.itikaf,
    itikafPlaces,
    itikafNote,
  }
}

const boardFromRow = (row, accepted = 0) => ({
  fitrah: row.fitrah,
  khatamNight: row.khatam_night,
  iftar: row.iftar,
  iftarDays: String(row.iftar_days).split('').map(Number),
  iftarFor: row.iftar_for,
  iftarNote: row.iftar_note,
  iftarGive: row.iftar_give,
  iftarPeople: row.iftar_people,
  itikaf: row.itikaf,
  itikafPlaces: row.itikaf_places,
  itikafNote: row.itikaf_note,
  itikafLeft: Math.max(0, row.itikaf_places - accepted),
})

const NOT_SHOWN = { fitrah: 0, khatamNight: 0, itikaf: 'none', itikafPlaces: 0, itikafNote: '', itikafLeft: 0 }

/** Every board to show now, by mosque. Empty outside the days around Ramadan. Before the boards open, only iftar days families can give. */
export async function listBoards(client, moon) {
  const open = boardsOpen(moon)
  if (!open && !giveOpen(moon)) return []
  const { rows } = await client.query(
    `SELECT b.*, COALESCE(m.legacy_id::text, m.id::text) AS public_id
     FROM mosque_ramadan b INNER JOIN mosques m ON m.id = b.mosque_id
     WHERE b.ramadan_key = $1 AND m.is_active = TRUE`,
    [moon.ramadan.key],
  )
  if (!rows.length) return []
  const { rows: counts } = await client.query(
    `SELECT mosque_id, COUNT(*)::int AS n FROM itikaf_requests WHERE ramadan_key = $1 AND status = 'accepted' GROUP BY mosque_id`,
    [moon.ramadan.key],
  )
  const gives = giveOpen(moon) ? await givesFor(client, rows, moon.ramadan) : new Map()
  const accepted = new Map(counts.map((c) => [String(c.mosque_id), Number(c.n)]))
  return rows
    .filter((r) => (open ? r.fitrah || r.khatam_night || r.iftar !== 'none' || r.itikaf !== 'none' : gives.has(String(r.mosque_id))))
    .map((r) => ({
      mosqueId: String(r.public_id),
      ...boardFromRow(r, accepted.get(String(r.mosque_id))),
      ...(open ? {} : NOT_SHOWN),
      give: gives.get(String(r.mosque_id)) ?? null,
    }))
}

const acceptedAt = async (client, dbId, key) => {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS n FROM itikaf_requests WHERE mosque_id = $1 AND ramadan_key = $2 AND status = 'accepted'`,
    [dbId, key],
  )
  return Number(rows[0].n)
}

export const boardRow = async (client, dbId, key) =>
  (await client.query(`SELECT * FROM mosque_ramadan WHERE mosque_id = $1 AND ramadan_key = $2`, [dbId, key])).rows[0]

/** What the mosque's own admins see: the board, and who asked for itikaf. */
export async function managerBoard(client, dbId) {
  const { ramadan } = await moonDates(client)
  if (!ramadan) return { ramadan: null, board: null, requests: [], iftar: null }
  const row = await boardRow(client, dbId, ramadan.key)
  const { rows } = await client.query(
    `SELECT r.id, r.stay, r.note, r.status, r.created_at, u.full_name, u.mobile
     FROM itikaf_requests r INNER JOIN users u ON u.id = r.user_id
     WHERE r.mosque_id = $1 AND r.ramadan_key = $2 ORDER BY r.created_at`,
    [dbId, ramadan.key],
  )
  return {
    ramadan,
    board: row ? boardFromRow(row, rows.filter((r) => r.status === 'accepted').length) : null,
    requests: rows.map((r) => ({ id: r.id, name: r.full_name || '', mobile: r.mobile || '', stay: r.stay, note: r.note, status: r.status })),
    iftar: await managerOffers(client, dbId, row, ramadan),
  }
}

export async function saveBoard(client, dbId, key, b, userId) {
  if (b.itikaf === 'places') {
    const taken = await acceptedAt(client, dbId, key)
    if (b.itikafPlaces < taken) return { status: 400, error: `You already accepted ${taken} people for itikaf. Enter ${taken} or more places.` }
  }
  const old = await boardRow(client, dbId, key)
  const values = [dbId, key, b.fitrah, b.khatamNight, b.iftar, b.iftarDays.join(''), b.iftarFor, b.iftarNote, b.itikaf, b.itikafPlaces, b.itikafNote, userId, b.iftarGive ?? old?.iftar_give ?? false, b.iftarGive === null ? old?.iftar_people ?? 0 : b.iftarPeople]
  await client.query(
    old
      ? `UPDATE mosque_ramadan SET fitrah = $3, khatam_night = $4, iftar = $5, iftar_days = $6, iftar_for = $7, iftar_note = $8,
           itikaf = $9, itikaf_places = $10, itikaf_note = $11, updated_by = $12, updated_at = NOW(), iftar_give = $13, iftar_people = $14
         WHERE mosque_id = $1 AND ramadan_key = $2`
      : `INSERT INTO mosque_ramadan (mosque_id, ramadan_key, fitrah, khatam_night, iftar, iftar_days, iftar_for, iftar_note, itikaf, itikaf_places, itikaf_note, updated_by, iftar_give, iftar_people)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    values,
  )
  return {}
}

export const tell = async (client, userIds, dbId, payload) => {
  try {
    await notifyUsers(client, userIds, dbId, payload)
  } catch (err) {
    console.warn('[notify] Ramadan alert failed', err instanceof Error ? err.message : err)
  }
}

/** The mosque's admins who look after the board, or the app owner when it has none. */
export async function boardAdmins(client, dbId) {
  const ids = await adminIdsWith(client, dbId, 'board')
  if (ids.length) return ids
  return (await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)).rows.map((r) => r.id)
}

export const mosqueName = async (client, dbId) => (await client.query(`SELECT name FROM mosques WHERE id = $1`, [dbId])).rows[0]?.name || 'the mosque'
export const personName = async (client, userId) => (await client.query(`SELECT full_name FROM users WHERE id = $1`, [userId])).rows[0]?.full_name || 'Someone'

export async function myItikaf(client, userId) {
  const { ramadan } = await moonDates(client)
  if (!ramadan) return []
  const { rows } = await client.query(
    `SELECT r.id, r.stay, r.status, COALESCE(m.legacy_id::text, m.id::text) AS public_id, m.name
     FROM itikaf_requests r INNER JOIN mosques m ON m.id = r.mosque_id
     WHERE r.user_id = $1 AND r.ramadan_key = $2 ORDER BY r.created_at`,
    [userId, ramadan.key],
  )
  return rows.map((r) => ({ id: r.id, mosqueId: String(r.public_id), mosqueName: r.name, stay: r.stay, status: r.status }))
}

export async function askItikaf(client, userId, dbId, body) {
  const moon = await moonDates(client)
  const board = boardsOpen(moon) ? await boardRow(client, dbId, moon.ramadan.key) : null
  if (board?.itikaf !== 'places') return { status: 409, error: 'This mosque is not taking itikaf requests now.' }
  if (!STAYS.includes(body?.stay)) return { status: 400, error: 'Choose how long you want to stay.' }
  const note = text(body.note, 200)
  const key = moon.ramadan.key
  await clearOldRequests(client, key)
  const { rows: mine } = await client.query(`SELECT mosque_id, status FROM itikaf_requests WHERE user_id = $1`, [userId])
  if (mine.some((r) => r.status !== 'declined')) return { status: 409, error: 'You already have an itikaf request. Cancel it first to ask again.' }
  if (mine.some((r) => String(r.mosque_id) === String(dbId))) return { status: 409, error: 'This mosque could not give you a place. Please speak to them.' }
  if ((await acceptedAt(client, dbId, key)) >= board.itikaf_places) return { status: 409, error: 'All itikaf places are taken.' }
  try {
    await client.query(`INSERT INTO itikaf_requests (id, mosque_id, ramadan_key, user_id, stay, note) VALUES ($1, $2, $3, $4, $5, $6)`, [
      randomUUID(), dbId, key, userId, body.stay, note,
    ])
  } catch (err) {
    // Two taps at the same moment: the first one counts.
    if (err?.code === '23505') return { status: 409, error: 'You already have an itikaf request. Cancel it first to ask again.' }
    throw err
  }
  const admins = (await boardAdmins(client, dbId)).filter((id) => String(id) !== String(userId))
  await tell(client, admins, dbId, {
    type: 'itikaf_request',
    title: 'New itikaf request',
    body: `${await personName(client, userId)} asked for a place${body.stay === 'ten' ? ' for the last 10 days' : ' for some days'}.`,
  })
  return {}
}

export async function cancelItikaf(client, userId, id) {
  const { rows } = await client.query(`DELETE FROM itikaf_requests WHERE id = $1 AND user_id = $2 RETURNING mosque_id, status`, [id, userId])
  if (rows[0]?.status !== 'accepted') return
  await tell(client, await boardAdmins(client, rows[0].mosque_id), rows[0].mosque_id, {
    type: 'itikaf_request',
    title: 'Itikaf place free again',
    body: `${await personName(client, userId)} cancelled their itikaf place.`,
  })
}

export const itikafRequest = async (client, id) => (await client.query(`SELECT * FROM itikaf_requests WHERE id = $1`, [id])).rows[0]

export async function answerItikaf(client, request, status) {
  if (request.status === status) return {}
  await client.query('BEGIN')
  try {
    // Holds the board, so two admins accepting at once cannot go over the number of places.
    const { rows: boards } = await client.query(
      `UPDATE mosque_ramadan SET updated_at = NOW() WHERE mosque_id = $1 AND ramadan_key = $2 RETURNING itikaf, itikaf_places`,
      [request.mosque_id, request.ramadan_key],
    )
    if (status === 'accepted') {
      const places = boards[0]?.itikaf === 'places' ? boards[0].itikaf_places : 0
      if ((await acceptedAt(client, request.mosque_id, request.ramadan_key)) >= places) {
        await client.query('ROLLBACK')
        return { status: 409, error: 'All places are taken. Add more places first.' }
      }
    }
    const { rows } = await client.query(`UPDATE itikaf_requests SET status = $2 WHERE id = $1 AND status <> $2 RETURNING id`, [request.id, status])
    await client.query('COMMIT')
    if (!rows[0]) return {}
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    if (err?.code === '23505') return { status: 409, error: 'This person has asked another mosque since.' }
    throw err
  }
  const name = await mosqueName(client, request.mosque_id)
  await tell(client, [request.user_id], request.mosque_id, {
    type: 'itikaf',
    title: status === 'accepted' ? 'Your itikaf place is confirmed' : 'No itikaf place this time',
    body: status === 'accepted' ? `${name} accepted your request.` : `${name} could not give you a place. You can ask another mosque.`,
  })
  return {}
}

const clearOldRequests = (client, key) => client.query(`DELETE FROM itikaf_requests WHERE ramadan_key <> $1`, [key])

/** Requests hold people's names and plans, so they go once Eid has passed. */
export async function pruneItikaf(client) {
  const { ramadan, today } = await moonDates(client)
  if (!ramadan) return
  if (today > ramadan.eid) await client.query(`DELETE FROM itikaf_requests`)
  else await clearOldRequests(client, ramadan.key)
}
