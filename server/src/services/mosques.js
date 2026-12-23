import { randomUUID } from 'node:crypto'
import { addMaghribToday } from './maghribSunset.js'

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

async function loadMosqueExtras(client, mosqueId) {
  const { rows: timingRows } = await client.query(
    `SELECT prayer_name, prayer_start, azan, jamat, prayer_end FROM mosque_timings WHERE mosque_id = $1`,
    [mosqueId],
  )
  const { rows: nightRows } = await client.query(
    `SELECT tahajjud_start, tahajjud_end, sehri_start, sehri_end, iftar_time
     FROM mosque_night_timings WHERE mosque_id = $1`,
    [mosqueId],
  )
  return { timingRows, night: nightRows[0] || null }
}

export async function fetchMosqueRows(client, { activeOnly = true } = {}) {
  const where = activeOnly ? 'WHERE is_active = TRUE' : ''
  const { rows } = await client.query(`SELECT * FROM mosques ${where} ORDER BY name`)

  const result = []
  for (const row of rows) {
    const { timingRows, night } = await loadMosqueExtras(client, row.id)
    result.push(mapMosqueRow(row, timingRows, night))
  }
  return addMaghribToday(client, result)
}

export async function fetchMosqueById(client, id) {
  const { rows } = await client.query(`SELECT * FROM mosques WHERE id = $1`, [id])
  if (!rows[0]) return null
  const { timingRows, night } = await loadMosqueExtras(client, rows[0].id)
  const [mosque] = await addMaghribToday(client, [mapMosqueRow(rows[0], timingRows, night)])
  return mosque
}

/** Age 1-120 or null. */
function cleanAge(value) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n >= 1 && n <= 120 ? n : null
}

function cleanGender(value) {
  const g = String(value || '').toLowerCase()
  return g === 'male' || g === 'female' ? g : ''
}

/** Position in the combined member list (1 = first). Null when the owner never set one. */
function cleanOrder(value) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n >= 1 && n <= 999 ? n : null
}

function cleanPerson(person) {
  return {
    name: String(person?.name || '').trim().slice(0, 120),
    mobile: String(person?.mobile || '').trim().slice(0, 20),
    photo: String(person?.photo || '').trim(),
    age: cleanAge(person?.age),
    gender: cleanGender(person?.gender),
    order: cleanOrder(person?.order),
  }
}

function parseStaffList(raw, fallback = null) {
  if (raw) {
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (Array.isArray(parsed)) {
        return parsed.map(cleanPerson).filter((person) => person.name)
      }
    } catch {
      // fall through
    }
  }
  if (fallback?.name) return [cleanPerson(fallback)]
  return []
}

/**
 * The owner desk edits only the first imam and moazzin. This turns that into the full lists, so the
 * mosque's other imams and moazzins stay. A blank name removes the first one.
 */
export function withFirstStaff(body, saved) {
  const people = { ...body }
  const lists = [
    ['imams', body.imamDetails ?? (body.imam === undefined ? undefined : { name: body.imam })],
    ['moazzins', body.moazzinDetails],
  ]
  for (const [key, first] of lists) {
    if (body[key] !== undefined || first === undefined) continue
    const [current, ...others] = parseStaffList(saved?.[key])
    people[key] = first?.name ? [{ ...current, ...first }, ...others] : others
  }
  return people
}

export const COMMITTEE_ROLES = [
  'chairman', 'president', 'vice_president', 'secretary', 'joint_secretary',
  'treasurer', 'mutawalli', 'trustee', 'member',
]

/** Committee list: [{ role, name, mobile, photo, age, gender, order }]. An unknown role is kept as typed text. */
function parseCommittee(raw) {
  if (!raw) return []
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((person) => {
        const role = String(person?.role || '').trim()
        return {
          ...cleanPerson(person),
          role: role ? (COMMITTEE_ROLES.includes(role) ? role : role.slice(0, 40)) : 'member',
        }
      })
      .filter((person) => person.name)
      .slice(0, 30)
  } catch {
    return []
  }
}

/**
 * Saves imams, mo'azzins and committee members, each only when the request carries that list.
 * Used by the owner routes and by the assigned mosque admin route.
 */
export async function savePeople(client, mosqueId, body) {
  if (!body) return
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key)
  const sets = []
  const values = [mosqueId]
  const add = (column, value) => {
    values.push(value)
    sets.push(`${column} = $${values.length}`)
  }
  if (has('imams')) {
    const imams = parseStaffList(body.imams)
    add('imams', JSON.stringify(imams))
    add('imam', imams[0]?.name || null)
    add('imam_mobile', imams[0]?.mobile || null)
    add('imam_photo', imams[0]?.photo || null)
  }
  if (has('moazzins')) {
    const moazzins = parseStaffList(body.moazzins)
    add('moazzins', JSON.stringify(moazzins))
    add('moazzin_name', moazzins[0]?.name || null)
    add('moazzin_mobile', moazzins[0]?.mobile || null)
    add('moazzin_photo', moazzins[0]?.photo || null)
  }
  if (has('committee')) add('committee', JSON.stringify(parseCommittee(body.committee)))
  if (!sets.length) return
  await client.query(`UPDATE mosques SET ${sets.join(', ')} WHERE id = $1`, values)
}

function parseJumaSessions(row) {
  if (row.juma_sessions) {
    try {
      const parsed = typeof row.juma_sessions === 'string'
        ? JSON.parse(row.juma_sessions)
        : row.juma_sessions
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((s) => ({
          azan: s?.azan || '',
          khutba: s?.khutba || '',
          namaz: s?.namaz || '',
        }))
      }
    } catch {
      // fall through to legacy columns
    }
  }
  return [{ azan: '', khutba: row.juma_khutba || '', namaz: row.juma_namaz || '' }]
}

function mapMosqueRow(row, timingRows = [], night = null) {
  const timings = {}
  for (const p of PRAYERS) timings[p] = { start: '', azan: '', jamat: '', end: '' }
  for (const t of timingRows) {
    if (t.prayer_name) {
      timings[t.prayer_name] = {
        start: t.prayer_start || '',
        azan: t.azan || '',
        jamat: t.jamat || '',
        end: t.prayer_end || '',
      }
    }
  }
  const sessions = parseJumaSessions(row)
  const imamDetails = {
    name: row.imam || '',
    mobile: row.imam_mobile || row.phone || '',
    photo: row.imam_photo || '',
  }
  const moazzinDetails = {
    name: row.moazzin_name || '',
    mobile: row.moazzin_mobile || '',
    photo: row.moazzin_photo || '',
  }
  const imams = parseStaffList(row.imams, imamDetails.name ? imamDetails : null)
  const moazzins = parseStaffList(row.moazzins, moazzinDetails.name ? moazzinDetails : null)
  return {
    id: row.legacy_id || row.id,
    dbId: row.id,
    name: row.name,
    nameHi: row.name_hi || '',
    nameUr: row.name_ur || '',
    nameAr: row.name_ar || '',
    address: row.address,
    addressHi: row.address_hi || '',
    addressUr: row.address_ur || '',
    addressAr: row.address_ar || '',
    area: row.area,
    city: row.city || 'Delhi',
    phone: row.phone || '',
    lat: row.lat,
    lng: row.lng,
    sect: row.sect || '',
    imam: imams[0]?.name || row.imam || '',
    imamDetails: imams[0] || imamDetails,
    imams,
    moazzinDetails: moazzins[0] || moazzinDetails,
    moazzins,
    committee: parseCommittee(row.committee),
    jumaTimings: {
      azan: sessions[0]?.azan || '',
      khutba: sessions[0]?.khutba || '',
      namaz: sessions[0]?.namaz || '',
      sessions,
    },
    sermonLanguage: row.sermon_language || '',
    capacity: row.capacity != null ? Number(row.capacity) : 0,
    facilities: row.facilities || [],
    featureOptions: Array.isArray(row.facility_options) ? row.facility_options : [],
    events: row.events || [],
    photos: Array.isArray(row.photos) ? row.photos : [],
    isActive: row.is_active,
    timings,
    venueType: VENUE_TYPES.includes(row.venue_type) ? row.venue_type : 'mosque',
    maghribOffsetMinutes:
      row.maghrib_offset_minutes == null || row.maghrib_offset_minutes === ''
        ? null
        : Number(row.maghrib_offset_minutes),
    nightTimings: {
      tahajjud: { start: night?.tahajjud_start || '', end: night?.tahajjud_end || '' },
      sehri: { start: night?.sehri_start || '', end: night?.sehri_end || '' },
      iftar: night?.iftar_time || '',
    },
    taraweeh: {
      enabled: Boolean(row.taraweeh_enabled),
      startTime: row.taraweeh_start || '8:45 PM',
      nights: Number(row.taraweeh_nights) || 27,
      rakahs: Number(row.taraweeh_rakahs) || 20,
      night: Number(row.taraweeh_night) || 1,
    },
    distance: 0,
    rating: row.rating != null ? Number(row.rating) : 0,
    reviewCount: row.review_count != null ? Number(row.review_count) : 0,
    travelMinutes: 0,
    arrivalStatus: 'early',
    arrivalMessage: '',
    reviews: [],
  }
}

export function mosqueFieldsFromBody(body) {
  const imam = body.imamDetails || {}
  const moazzin = body.moazzinDetails || {}
  const imams = parseStaffList(
    body.imams,
    imam.name || body.imam
      ? { name: imam.name || body.imam || '', mobile: imam.mobile || '', photo: imam.photo || '' }
      : null,
  )
  const moazzins = parseStaffList(
    body.moazzins,
    moazzin.name ? moazzin : null,
  )
  const leadImam = imams[0] || { name: imam.name || body.imam || '', mobile: imam.mobile || '', photo: imam.photo || '' }
  const leadMoazzin = moazzins[0] || { name: moazzin.name || '', mobile: moazzin.mobile || '', photo: moazzin.photo || '' }
  const juma = body.jumaTimings || {}
  const sessions = Array.isArray(juma.sessions) && juma.sessions.length > 0
    ? juma.sessions.map((s) => ({
      azan: s?.azan || '',
      khutba: s?.khutba || '',
      namaz: s?.namaz || '',
    }))
    : [{ azan: juma.azan || '', khutba: juma.khutba || '', namaz: juma.namaz || '' }]
  const localized = (value) => (value == null ? undefined : String(value))
  return {
    name: body.name,
    name_hi: localized(body.nameHi ?? body.name_hi),
    name_ur: localized(body.nameUr ?? body.name_ur),
    name_ar: localized(body.nameAr ?? body.name_ar),
    address: body.address,
    address_hi: localized(body.addressHi ?? body.address_hi),
    address_ur: localized(body.addressUr ?? body.address_ur),
    address_ar: localized(body.addressAr ?? body.address_ar),
    area: body.area,
    city: body.city || null,
    phone: body.phone || null,
    lat: body.lat,
    lng: body.lng,
    sect: typeof body.sect === 'string' ? body.sect.trim().slice(0, 64) : null,
    imam: leadImam.name || null,
    imam_mobile: leadImam.mobile || null,
    imam_photo: leadImam.photo || null,
    moazzin_name: leadMoazzin.name || null,
    moazzin_mobile: leadMoazzin.mobile || null,
    moazzin_photo: leadMoazzin.photo || null,
    imams: JSON.stringify(imams),
    moazzins: JSON.stringify(moazzins),
    juma_khutba: sessions[0]?.khutba || null,
    juma_namaz: sessions[0]?.namaz || null,
    juma_sessions: JSON.stringify(sessions),
    sermon_language: body.sermonLanguage || null,
    capacity: body.capacity != null ? Number(body.capacity) : 0,
    facilities: body.facilities || [],
    events: body.events || [],
    photos: body.photos || [],
  }
}

export async function upsertMosqueTimings(client, mosqueId, timings) {
  for (const prayer of PRAYERS) {
    const slot = timings[prayer]
    if (!slot) continue
    if (!slot.azan && !slot.jamat) {
      // Both boxes were emptied, so the prayer has no time any more.
      if (slot.azan === '' && slot.jamat === '') {
        await client.query(`DELETE FROM mosque_timings WHERE mosque_id = $1 AND prayer_name = $2`, [mosqueId, prayer])
      }
      continue
    }
    await client.query(
      `INSERT INTO mosque_timings (id, mosque_id, prayer_name, prayer_start, azan, jamat, prayer_end)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (mosque_id, prayer_name) DO UPDATE SET
         prayer_start = EXCLUDED.prayer_start,
         azan = EXCLUDED.azan,
         jamat = EXCLUDED.jamat,
         prayer_end = EXCLUDED.prayer_end`,
      [
        randomUUID(),
        mosqueId,
        prayer,
        slot.start || '',
        slot.azan || '',
        slot.jamat || '',
        slot.end || '',
      ],
    )
  }
}

export async function upsertNightTimings(client, mosqueId, nightTimings) {
  if (!nightTimings) return
  const n = nightTimings
  const tahajjud = n.tahajjud || {}
  const sehri = n.sehri || {}
  const hasIftar = n.iftar !== undefined
  await client.query(
    `INSERT INTO mosque_night_timings (mosque_id, tahajjud_start, tahajjud_end, sehri_start, sehri_end, iftar_time)
     VALUES ($1,$2,$3,$4,$5,COALESCE($6, '')) ON CONFLICT (mosque_id) DO UPDATE SET
       tahajjud_start=EXCLUDED.tahajjud_start, tahajjud_end=EXCLUDED.tahajjud_end,
       sehri_start=EXCLUDED.sehri_start, sehri_end=EXCLUDED.sehri_end,
       iftar_time = CASE WHEN $7 THEN EXCLUDED.iftar_time ELSE mosque_night_timings.iftar_time END`,
    [
      mosqueId,
      tahajjud.start || '',
      tahajjud.end || tahajjud.jamat || '',
      sehri.start || '',
      sehri.end || '',
      hasIftar ? n.iftar || '' : null,
      hasIftar,
    ],
  )
}

/** Blank clears the gap. A mosque that prints a Maghrib clock can leave this empty. */
export async function saveMaghribOffset(client, mosqueId, value) {
  let offset = null
  if (value !== null && value !== undefined && value !== '') {
    const n = Number(value)
    if (!Number.isInteger(n) || n < 0 || n > 45) {
      throw new Error('Maghrib minutes after sunset must be a whole number from 0 to 45')
    }
    offset = n
  }
  await client.query(
    `UPDATE mosques SET maghrib_offset_minutes = $2, updated_at = NOW() WHERE id = $1`,
    [mosqueId, offset],
  )
}

/**
 * The prayer-times pages have no "after sunset" box. When someone types a new Maghrib azan there,
 * that clock time is what they want, so it replaces the sunset setting.
 */
export async function useTypedMaghrib(client, mosqueId, timings) {
  const azan = String(timings?.Maghrib?.azan || '').trim()
  if (!azan) return
  const { rows } = await client.query(
    `SELECT azan FROM mosque_timings WHERE mosque_id = $1 AND prayer_name = 'Maghrib'`,
    [mosqueId],
  )
  if (azan !== String(rows[0]?.azan || '').trim()) await saveMaghribOffset(client, mosqueId, null)
}

export const VENUE_TYPES = ['mosque', 'juma_only', 'taraweeh_only', 'musalla']

/** Saves the venue type when the request names a valid one; anything else is left unchanged. */
export async function saveVenueType(client, mosqueId, value) {
  if (!VENUE_TYPES.includes(value)) return
  await client.query(`UPDATE mosques SET venue_type = $2, updated_at = NOW() WHERE id = $1`, [mosqueId, value])
}

const TARAWEEH_RAKAHS = new Set([8, 20])

/** Saves Taraweeh settings from an owner create/update request; invalid values are left unchanged. */
export async function saveTaraweehSettings(client, mosqueId, t) {
  if (!t || typeof t !== 'object') return
  const nights = Number(t.nights)
  const rakahs = Number(t.rakahs)
  if (!Number.isInteger(nights) || nights < 1 || nights > 30 || !TARAWEEH_RAKAHS.has(rakahs)) return
  let night = Number(t.night)
  if (!Number.isFinite(night)) night = 1
  night = Math.min(nights, Math.max(1, Math.round(night)))
  const startTime = String(t.startTime || '8:45 PM').trim().slice(0, 16)
  await client.query(
    `UPDATE mosques SET taraweeh_enabled = $2, taraweeh_start = $3, taraweeh_nights = $4,
       taraweeh_rakahs = $5, taraweeh_night = $6, updated_at = NOW() WHERE id = $1`,
    [mosqueId, Boolean(t.enabled), startTime, nights, rakahs, night],
  )
}

export async function userCanManageMosque(client, userId, role, mosqueId) {
  if (role === 'admin') return true
  const { rows } = await client.query(
    `SELECT 1 FROM mosque_assignments WHERE user_id = $1 AND mosque_id = $2`,
    [userId, mosqueId],
  )
  return rows.length > 0
}

export async function resolveMosqueDbId(client, idOrLegacy) {
  const { rows } = await client.query(
    `SELECT id FROM mosques WHERE id::text = $1 OR legacy_id = $1 LIMIT 1`,
    [idOrLegacy],
  )
  return rows[0]?.id || null
}
