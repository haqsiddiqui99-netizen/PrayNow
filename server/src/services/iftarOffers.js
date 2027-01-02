import { randomUUID } from 'node:crypto'
import { addDays, daysBetween, moonDates } from './moonDates.js'
import { boardAdmins, boardRow, mosqueName, personName, tell } from './ramadanBoard.js'

/** Families can choose a day this long before Ramadan, so they can plan. */
export const GIVE_AHEAD = 30
const WHAT = ['whole', 'part']
const MAX_WAITING = 5

export const giveOpen = ({ ramadan, today }) => Boolean(ramadan) && daysBetween(today, ramadan.date) <= GIVE_AHEAD && today < ramadan.eid

/** 30 until Eid is confirmed. */
const lengthOf = (ramadan) => (ramadan.eidConfirmed ? daysBetween(ramadan.date, ramadan.eid) : 30)
const dateOf = (ramadan, day) => addDays(ramadan.date, day - 1)
const dayText = (ramadan, day) =>
  `day ${day} (${new Date(`${dateOf(ramadan, day)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })})`
const whatText = (what, note) => (what === 'whole' ? 'the whole iftar' : `a part: ${note}`)

const closedDays = (row) => String(row.iftar_closed || '').split(',').filter(Boolean).map(Number)
/** Days this mosque serves no iftar at all. */
const offDays = (row, ramadan) =>
  row.iftar === 'days'
    ? Array.from({ length: lengthOf(ramadan) }, (_, i) => i + 1).filter(
        (day) => !String(row.iftar_days).includes(String(new Date(`${dateOf(ramadan, day)}T00:00:00Z`).getUTCDay())),
      )
    : []

/** What everyone sees of a mosque's iftar days: which are taken, and only the names people chose to show. */
function publicDays(row, ramadan, accepted) {
  const whole = accepted.filter((o) => o.what === 'whole').map((o) => o.day)
  const taken = [...new Set([...closedDays(row), ...offDays(row, ramadan), ...whole])].sort((a, b) => a - b)
  return {
    people: row.iftar_people,
    days: lengthOf(ramadan),
    taken,
    part: [...new Set(accepted.map((o) => o.day))].filter((day) => !taken.includes(day)).sort((a, b) => a - b),
    names: accepted.filter((o) => o.show_name && o.full_name).map((o) => ({ day: o.day, name: o.full_name })),
  }
}

/** `give` for each of these board rows, by mosque. */
export async function givesFor(client, rows, ramadan) {
  const open = rows.filter((r) => r.iftar !== 'none' && r.iftar_give)
  if (!open.length) return new Map()
  const { rows: accepted } = await client.query(
    `SELECT o.mosque_id, o.day, o.what, o.show_name, u.full_name FROM iftar_offers o INNER JOIN users u ON u.id = o.user_id
     WHERE o.ramadan_key = $1 AND o.status = 'accepted'`,
    [ramadan.key],
  )
  return new Map(
    open.map((r) => [String(r.mosque_id), publicDays(r, ramadan, accepted.filter((o) => String(o.mosque_id) === String(r.mosque_id)))]),
  )
}

/** For the mosque's own admins: every offer, and the days they closed themselves. */
export async function managerOffers(client, dbId, row, ramadan) {
  const { rows } = await client.query(
    `SELECT o.id, o.day, o.what, o.note, o.show_name, o.status, u.full_name, u.mobile
     FROM iftar_offers o INNER JOIN users u ON u.id = o.user_id
     WHERE o.mosque_id = $1 AND o.ramadan_key = $2 ORDER BY o.day, o.created_at`,
    [dbId, ramadan.key],
  )
  return {
    days: lengthOf(ramadan),
    closed: row ? closedDays(row) : [],
    off: row ? offDays(row, ramadan) : [],
    offers: rows.map((o) => ({
      id: o.id, day: o.day, what: o.what, note: o.note, showName: o.show_name, status: o.status, name: o.full_name || '', mobile: o.mobile || '',
    })),
  }
}

/** The mosque marks a day as taken, e.g. when a family told them in person, or opens it again. */
export async function setIftarDay(client, dbId, ramadan, day, taken) {
  const row = await boardRow(client, dbId, ramadan.key)
  if (!row) return { status: 409, error: 'Save the Ramadan details first.' }
  if (!Number.isInteger(day) || day < 1 || day > 30) return { status: 400, error: 'Choose a day.' }
  const days = closedDays(row).filter((d) => d !== day)
  if (taken) days.push(day)
  await client.query(`UPDATE mosque_ramadan SET iftar_closed = $3, updated_at = NOW() WHERE mosque_id = $1 AND ramadan_key = $2`, [
    dbId, ramadan.key, days.sort((a, b) => a - b).join(','),
  ])
  return {}
}

export async function myOffers(client, userId) {
  const { ramadan } = await moonDates(client)
  if (!ramadan) return []
  const { rows } = await client.query(
    `SELECT o.id, o.day, o.what, o.note, o.status, COALESCE(m.legacy_id::text, m.id::text) AS public_id
     FROM iftar_offers o INNER JOIN mosques m ON m.id = o.mosque_id
     WHERE o.user_id = $1 AND o.ramadan_key = $2 ORDER BY o.day`,
    [userId, ramadan.key],
  )
  return rows.map((o) => ({ id: o.id, mosqueId: String(o.public_id), day: o.day, what: o.what, note: o.note, status: o.status }))
}

const acceptedOn = async (client, dbId, key, day) =>
  (await client.query(`SELECT id, what FROM iftar_offers WHERE mosque_id = $1 AND ramadan_key = $2 AND day = $3 AND status = 'accepted'`, [dbId, key, day])).rows

export async function offerIftar(client, userId, dbId, body) {
  const moon = await moonDates(client)
  const row = giveOpen(moon) ? await boardRow(client, dbId, moon.ramadan.key) : null
  if (!row?.iftar_give || row.iftar === 'none') return { status: 409, error: 'This mosque is not taking iftar offers now.' }
  const { ramadan, today } = moon
  const day = Number(body?.day)
  if (!Number.isInteger(day) || day < 1 || day > lengthOf(ramadan)) return { status: 400, error: 'Choose a day.' }
  if (dateOf(ramadan, day) <= today) return { status: 400, error: 'Choose a day from tomorrow on.' }
  if (!WHAT.includes(body.what)) return { status: 400, error: 'Choose the whole iftar or a part.' }
  const note = String(body.note ?? '').trim().slice(0, 200)
  if (body.what === 'part' && !note) return { status: 400, error: 'Write what you will give.' }
  const accepted = await acceptedOn(client, dbId, ramadan.key, day)
  if (closedDays(row).includes(day) || offDays(row, ramadan).includes(day) || accepted.some((o) => o.what === 'whole'))
    return { status: 409, error: 'This day is already taken. Choose another day.' }
  if (body.what === 'whole' && accepted.length) return { status: 409, error: 'A part of this day is already given. You can offer another part.' }
  const { rows: mine } = await client.query(`SELECT mosque_id, day, status FROM iftar_offers WHERE user_id = $1 AND ramadan_key = $2`, [userId, ramadan.key])
  const same = mine.find((o) => String(o.mosque_id) === String(dbId) && o.day === day)
  if (same) {
    return { status: 409, error: same.status === 'declined' ? 'The mosque could not take this day. Choose another day.' : 'You already offered this day.' }
  }
  if (mine.filter((o) => o.status === 'waiting').length >= MAX_WAITING) return { status: 409, error: 'Wait for the answer to your other offers first.' }
  try {
    await client.query(
      `INSERT INTO iftar_offers (id, mosque_id, ramadan_key, user_id, day, what, note, show_name) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [randomUUID(), dbId, ramadan.key, userId, day, body.what, note, body.showName === true],
    )
  } catch (err) {
    // Two taps at the same moment: the first one counts.
    if (err?.code === '23505') return { status: 409, error: 'You already offered this day.' }
    throw err
  }
  const admins = (await boardAdmins(client, dbId)).filter((id) => String(id) !== String(userId))
  await tell(client, admins, dbId, {
    type: 'iftar_request',
    title: 'New iftar offer',
    body: `${await personName(client, userId)} offers ${whatText(body.what, note)} on ${dayText(ramadan, day)}.`,
  })
  return {}
}

export async function cancelOffer(client, userId, id) {
  const { rows } = await client.query(`DELETE FROM iftar_offers WHERE id = $1 AND user_id = $2 RETURNING mosque_id, ramadan_key, day, status`, [id, userId])
  const offer = rows[0]
  if (offer?.status !== 'accepted') return
  const { ramadan, today } = await moonDates(client)
  if (ramadan?.key !== offer.ramadan_key || dateOf(ramadan, offer.day) < today) return
  await tell(client, await boardAdmins(client, offer.mosque_id), offer.mosque_id, {
    type: 'iftar_request',
    title: 'Iftar day free again',
    body: `${await personName(client, userId)} cancelled their iftar on ${dayText(ramadan, offer.day)}.`,
  })
}

export const iftarOffer = async (client, id) => (await client.query(`SELECT * FROM iftar_offers WHERE id = $1`, [id])).rows[0]

export async function answerOffer(client, offer, status) {
  const { ramadan } = await moonDates(client)
  if (ramadan?.key !== offer.ramadan_key) return { status: 409, error: 'That Ramadan is over.' }
  await client.query('BEGIN')
  try {
    // Holds the board, so two admins cannot give one day to two families.
    await client.query(`UPDATE mosque_ramadan SET updated_at = NOW() WHERE mosque_id = $1 AND ramadan_key = $2`, [offer.mosque_id, offer.ramadan_key])
    if (status === 'accepted') {
      const others = (await acceptedOn(client, offer.mosque_id, offer.ramadan_key, offer.day)).filter((o) => o.id !== offer.id)
      if (others.some((o) => o.what === 'whole') || (offer.what === 'whole' && others.length)) {
        await client.query('ROLLBACK')
        return { status: 409, error: 'You already accepted another offer for this day. Decline that one first.' }
      }
    }
    const { rows } = await client.query(`UPDATE iftar_offers SET status = $2 WHERE id = $1 AND status <> $2 RETURNING id`, [offer.id, status])
    await client.query('COMMIT')
    if (!rows[0]) return {}
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
  const name = await mosqueName(client, offer.mosque_id)
  const day = dayText(ramadan, offer.day)
  await tell(client, [offer.user_id], offer.mosque_id, {
    type: 'iftar',
    title: status === 'accepted' ? 'Your iftar is accepted' : 'Your iftar offer',
    body: status === 'accepted' ? `${name} accepted your iftar on ${day}. You will get a reminder the day before.` : `${name} could not take your offer for ${day}. You can choose another day.`,
  })
  return {}
}

/** Reminds the family once, the day before. */
export async function remindIftar(client, now = new Date()) {
  // Not at night: 10 in the morning to 8 in the evening, India time.
  const hour = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).getUTCHours()
  if (hour < 10 || hour >= 20) return 0
  const { ramadan, today } = await moonDates(client, now)
  const day = ramadan ? daysBetween(ramadan.date, today) + 2 : 0
  if (day < 1 || day > lengthOf(ramadan)) return 0
  // Marked first, so a second server never sends the same reminder.
  const { rows } = await client.query(
    `UPDATE iftar_offers SET reminded_at = $1 WHERE status = 'accepted' AND reminded_at IS NULL AND ramadan_key = $2 AND day = $3
     RETURNING mosque_id, user_id, what, note`,
    [now, ramadan.key, day],
  )
  for (const o of rows) {
    await tell(client, [o.user_id], o.mosque_id, {
      type: 'iftar',
      title: 'Your iftar is tomorrow',
      body: `You are giving ${whatText(o.what, o.note)} at ${await mosqueName(client, o.mosque_id)} on ${dayText(ramadan, day)}.`,
    })
  }
  return rows.length
}

/** Offers hold people's names, so they go once Eid has passed. */
export async function pruneOffers(client) {
  const { ramadan, today } = await moonDates(client)
  if (!ramadan) return
  if (today > ramadan.eid) await client.query(`DELETE FROM iftar_offers`)
  else await client.query(`DELETE FROM iftar_offers WHERE ramadan_key <> $1`, [ramadan.key])
}
