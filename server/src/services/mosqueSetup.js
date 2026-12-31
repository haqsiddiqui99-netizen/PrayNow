import { permissionsOf } from './mosquePermissions.js'

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
/** What every mosque page needs, and who may fill it in. The app shows them in this order. */
const NEEDS = { times: 'times', juma: 'times', school: 'board', facilities: 'board', imam: 'board' }

const filled = (value) => Boolean(String(value ?? '').trim())
function list(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}
/** Old choices the app no longer shows. */
const shownFacility = (name) => filled(name) && !/wi-?fi|library/i.test(name)
const facilitiesOf = (raw) => (Array.isArray(raw) ? raw : String(raw ?? '').replace(/^\{|\}$/g, '').split(',')).filter(shownFacility)

/** Each need this kind of place has, and whether it is filled in. */
function setupOf(mosque, jamats) {
  const items = {}
  if (mosque.venue_type !== 'juma_only') {
    // Maghrib can follow sunset instead of having its own time.
    items.times = PRAYERS.every((p) => jamats.has(p) || (p === 'Maghrib' && mosque.maghrib_offset_minutes != null))
  }
  items.juma = Boolean(mosque.no_juma) || filled(mosque.juma_namaz) || list(mosque.juma_sessions).some((s) => filled(s?.namaz))
  items.school = filled(mosque.sect)
  // Facilities switched off still answer the question.
  items.facilities = facilitiesOf(mosque.facilities).length > 0 || facilitiesOf(mosque.facility_options).length > 0
  items.imam = filled(mosque.imam) || list(mosque.imams).some((person) => filled(person?.name))
  return items
}

/** Places for Taraweeh only have none of these details, so they are left out. */
async function mosquesWithSetup(client, dbId = null) {
  const only = dbId ? [dbId] : []
  const { rows } = await client.query(
    `SELECT id, legacy_id, name, area, city, venue_type, sect, facilities, facility_options, imam, imams, juma_namaz, juma_sessions,
       maghrib_offset_minutes, no_juma, setup_asked_at
     FROM mosques WHERE venue_type <> 'taraweeh_only' AND ${dbId ? 'id = $1' : 'is_active = TRUE'}`,
    only,
  )
  const { rows: times } = await client.query(`SELECT mosque_id, prayer_name FROM mosque_timings WHERE jamat <> ''${dbId ? ' AND mosque_id = $1' : ''}`, only)
  const jamats = new Map()
  for (const row of times) {
    const id = String(row.mosque_id)
    jamats.set(id, (jamats.get(id) ?? new Set()).add(row.prayer_name))
  }
  return rows.map((row) => ({ row, items: setupOf(row, jamats.get(String(row.id)) ?? new Set()) }))
}

/** The checklist for one admin: only what they may fill in. */
export async function setupFor(client, dbId, permissions) {
  const [mosque] = await mosquesWithSetup(client, dbId)
  return Object.entries(mosque?.items ?? {})
    .filter(([id]) => permissions.includes(NEEDS[id]))
    .map(([id, done]) => ({ id, done }))
}

/** For the app owner: every mosque with something missing, the emptiest first. */
export async function listIncomplete(client) {
  const { rows: staff } = await client.query(
    `SELECT a.mosque_id, a.permissions, a.is_main, u.full_name, u.mobile FROM mosque_assignments a
     INNER JOIN users u ON u.id = a.user_id WHERE u.is_active = TRUE`,
  )
  const admins = new Map()
  for (const row of staff) {
    const id = String(row.mosque_id)
    admins.set(id, [...(admins.get(id) ?? []), row])
  }
  return (await mosquesWithSetup(client))
    .map(({ row, items }) => {
      const missing = Object.keys(items).filter((id) => !items[id])
      const people = (admins.get(String(row.id)) ?? [])
        .map((a) => ({
          name: a.full_name || '',
          mobile: a.mobile || '',
          main: Boolean(a.is_main),
          can: missing.filter((id) => permissionsOf(a).includes(NEEDS[id])),
        }))
        // The one who can fill in the most is asked first.
        .sort((a, b) => b.can.length - a.can.length || Number(b.main) - Number(a.main))
      return {
        id: String(row.legacy_id || row.id),
        name: row.name,
        area: [row.area, row.city].filter((part, i, all) => part && all.indexOf(part) === i).join(', '),
        missing,
        admins: people.map(({ name, mobile, can }) => ({ name, mobile, can })),
        askedAt: row.setup_asked_at ? new Date(row.setup_asked_at).toISOString() : null,
      }
    })
    .filter((m) => m.missing.length)
    .sort((a, b) => b.missing.length - a.missing.length || a.name.localeCompare(b.name))
}

export const markAsked = (client, dbId) => client.query(`UPDATE mosques SET setup_asked_at = NOW() WHERE id = $1`, [dbId])

/** A mosque without a Juma prayer is not asked for its time again. */
export const markNoJuma = (client, dbId) => client.query(`UPDATE mosques SET no_juma = TRUE WHERE id = $1`, [dbId])
