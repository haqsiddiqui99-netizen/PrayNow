import { randomUUID } from 'node:crypto'
import { accessAt } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'
import { metres } from './roadGraph.js'

/** A weaker fix than this could be the next street. */
const MAX_ACCURACY_M = 50
/** Nearer than this the pin is right. */
const SAME_M = 30
/** Farther than this the person is hardly at this mosque. */
const MAX_AWAY_M = 50_000
const MAX_WAITING = 10

const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** Saves where someone stands at a mosque's gate, for the owner to decide. A second try replaces the first. */
export async function reportPin(client, user, mosqueDbId, body) {
  const [lat, lng, accuracy] = [number(body?.lat), number(body?.lng), number(body?.accuracy)]
  if (lat === null || lng === null || accuracy === null || Math.abs(lat) > 85 || Math.abs(lng) > 180) {
    return { status: 400, error: 'Your place could not be read. Please try again.' }
  }
  if (accuracy < 0 || accuracy > MAX_ACCURACY_M) return { status: 400, error: 'The GPS signal is too weak here. Please try again outside.' }
  const { rows } = await client.query(`SELECT name, lat, lng FROM mosques WHERE id = $1`, [mosqueDbId])
  const mosque = rows[0]
  const away = metres(Number(mosque.lat), Number(mosque.lng), lat, lng)
  if (away < SAME_M) {
    // An earlier report from the wrong spot is taken back too.
    await client.query(`DELETE FROM mosque_pin_reports WHERE mosque_id = $1 AND user_id = $2`, [mosqueDbId, user.sub])
    return { same: true }
  }
  if (away > MAX_AWAY_M) return { status: 400, error: 'You seem to be far from this mosque. Send this when you are at its gate.' }
  const { rows: waiting } = await client.query(`SELECT mosque_id FROM mosque_pin_reports WHERE user_id = $1`, [user.sub])
  const again = waiting.some((row) => String(row.mosque_id) === String(mosqueDbId))
  if (!again && waiting.length >= MAX_WAITING) return { status: 429, error: 'You have many places waiting. Please wait until they are checked.' }

  await client.query(`DELETE FROM mosque_pin_reports WHERE mosque_id = $1 AND user_id = $2`, [mosqueDbId, user.sub])
  await client.query(
    `INSERT INTO mosque_pin_reports (id, mosque_id, user_id, lat, lng, accuracy_m) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (mosque_id, user_id) DO NOTHING`,
    [randomUUID(), mosqueDbId, user.sub, lat, lng, Math.round(accuracy)],
  )
  if (!again) {
    try {
      const { rows: owners } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
      const ids = owners.map((row) => row.id).filter((id) => String(id) !== String(user.sub))
      await notifyUsers(client, ids, mosqueDbId, {
        type: 'correction',
        title: `Map pin for ${mosque.name}`.slice(0, 255),
        body: `Someone at the gate says the pin is ${Math.round(away)} m away from it.`,
      })
    } catch (err) {
      console.warn('[notify] pin report failed', err instanceof Error ? err.message : err)
    }
  }
  return { sent: true }
}

/** Reports waiting for the owner, newest first. */
export async function listPins(client) {
  const { rows } = await client.query(
    `SELECT p.id, p.user_id, p.lat, p.lng, p.accuracy_m, p.created_at, p.mosque_id,
            m.name, m.area, m.city, m.lat AS old_lat, m.lng AS old_lng, u.full_name, u.role
     FROM mosque_pin_reports p
     INNER JOIN mosques m ON m.id = p.mosque_id
     INNER JOIN users u ON u.id = p.user_id
     ORDER BY p.created_at DESC LIMIT 200`,
  )
  const pins = []
  for (const row of rows) {
    const access = await accessAt(client, { sub: row.user_id, role: row.role }, row.mosque_id)
    const [lat, lng, oldLat, oldLng] = [row.lat, row.lng, row.old_lat, row.old_lng].map(Number)
    pins.push({
      id: String(row.id),
      mosqueName: row.name,
      area: [row.area, row.city].filter((part, i, all) => part && all.indexOf(part) === i).join(', '),
      lat,
      lng,
      oldLat,
      oldLng,
      awayM: Math.round(metres(oldLat, oldLng, lat, lng)),
      accuracyM: Number(row.accuracy_m),
      by: String(row.full_name || '').trim().split(/\s+/)[0] || '',
      byAdmin: Boolean(access),
      createdAt: new Date(row.created_at).toISOString(),
    })
  }
  return pins
}

/** The owner's decision. The place someone sent is deleted either way. */
export async function decidePin(client, id, move) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return { status: 404, error: 'This report is no longer waiting.' }
  const { rows } = await client.query(`DELETE FROM mosque_pin_reports WHERE id = $1 RETURNING mosque_id, user_id, lat, lng`, [id])
  const pin = rows[0]
  if (!pin) return { status: 404, error: 'This report is no longer waiting.' }
  if (!move) return { ok: true }

  const { rows: saved } = await client.query(`UPDATE mosques SET lat = $2, lng = $3 WHERE id = $1 RETURNING name`, [pin.mosque_id, pin.lat, pin.lng])
  const thanked = [pin.user_id]
  // Others who sent the same gate are answered by this too.
  const { rows: others } = await client.query(`SELECT id, user_id, lat, lng FROM mosque_pin_reports WHERE mosque_id = $1`, [pin.mosque_id])
  for (const other of others) {
    if (metres(Number(pin.lat), Number(pin.lng), Number(other.lat), Number(other.lng)) >= SAME_M) continue
    await client.query(`DELETE FROM mosque_pin_reports WHERE id = $1`, [other.id])
    thanked.push(other.user_id)
  }
  try {
    await notifyUsers(client, thanked, pin.mosque_id, {
      type: 'correction',
      title: saved[0].name,
      body: 'Thank you. The place you sent is now on the map.',
    })
  } catch (err) {
    console.warn('[notify] pin thank-you failed', err instanceof Error ? err.message : err)
  }
  return { ok: true }
}
