import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { getPool, withClient } from '../db/pool.js'
import { signToken, authMiddleware, requireRole } from '../middleware/auth.js'
import { managerWaiting } from '../services/managerWaiting.js'
import { upiInText } from '../services/bankAccount.js'
import {
  fetchMosqueRows,
  fetchMosqueById,
  upsertMosqueTimings,
  saveVenueType,
  savePeople,
  saveTaraweehSettings,
  upsertNightTimings,
  saveMaghribOffset,
  useTypedMaghrib,
  mosqueFieldsFromBody,
  withFirstStaff,
  resolveMosqueDbId,
} from '../services/mosques.js'
import { markTimesChecked } from '../services/timesCheck.js'
import { TEAM_PERMISSIONS, accessAt, denied, permissionsOf, savedPermissions } from '../services/mosquePermissions.js'
import { liveAzanChanged } from '../services/liveWatch.js'
import { alertOnce, azanDone, knownPrayer } from '../services/azanDone.js'
import { startAzan, onAirAt, beatSession, stopSession, getLiveSessionForMosque, saveMosqueAzanRecording, sessionSecondsLeft } from '../services/liveAzanSessions.js'
import { buildAgoraCredentials } from '../services/agora.js'
import { notifyMosqueSubscribers, notifyUsers } from '../services/notifications.js'
import {
  MOSQUE_SCHOOLS,
  correctionFromRow,
  correctionPermission,
  correctionSummary,
  fetchCorrectionById,
  listCorrectionsForMosque,
  listCorrectionsForOwner,
} from '../services/mosqueCorrections.js'
import { eventFieldsFromBody, fetchEventById } from '../services/mosqueEvents.js'
import { LOCKED_FIELDS, lockedEdits, queueDetailChange } from '../services/mosqueDetailChanges.js'
import { claimJanazaReminder, fetchJanazaById, janazaEndsAt, janazaFieldsFromBody, janazaNotice, noticeTimeFromBody } from '../services/mosqueJanaza.js'
import { announceNeed, fetchNeedById, listNeeds, needFieldsFromBody, needTimesError } from '../services/mosqueNeeds.js'
import {
  listCityDays,
  dayRowToScheduleAndExtras,
  countCityDays,
  normalizeCityName,
  csvTemplateHeader,
  normalizeDayInput,
  upsertCityDays,
  parseCityDaysCsv,
  generateYearFromDefaults,
} from '../services/cityPrayerDays.js'
import { fetchSunTimes, generateYearFromAladhan } from '../services/aladhanCityDays.js'
import { ensureCityYear, generateYearFromSunCalc, ensureAllCatalogCityYears } from '../services/ensureCityPrayer.js'
import { recordLogin } from '../services/appUsers.js'
import {
  fetchRequestById,
  listRequestsForAdmin,
  markRequestReviewed,
  parseJsonList,
  photoUrl,
  requestPhotoIds,
  prunePhotos,
  scheduleFromRequest,
  OPEN_STATUSES,
  infoRequestFromBody,
  askForDetails,
} from '../services/mosqueRequests.js'

const router = Router()
// About 2 minutes of compressed speech, base64-encoded.
const MAX_VOICE_NOTE_B64 = 3 * 1024 * 1024
// A low-quality azan is well under this. Roughly 4.5 MB of audio.
const MAX_AZAN_RECORDING_B64 = 6 * 1024 * 1024

/** pg-mem can return TEXT[] defaults as the literal '{}' / '{a,b}' instead of an array. */
function toTextArray(value) {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value !== 'string') return []
  const inner = value.trim().replace(/^\{|\}$/g, '')
  return inner ? inner.split(',').map((item) => item.replace(/^"|"$/g, '').trim()).filter(Boolean) : []
}
const pool = getPool()

router.post('/login', async (req, res) => {
  const { email, mobile, password: rawPassword } = req.body || {}
  const password = typeof rawPassword === 'string' ? rawPassword.trim() : ''
  if (!password) return res.status(400).json({ error: 'Password required' })
  if (!email && !mobile) return res.status(400).json({ error: 'Email or mobile required' })

  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    let rows = []
    if (mobile) {
      const digits = String(mobile).replace(/\D/g, '')
      const candidates = [...new Set([digits, digits.length > 10 ? digits.slice(-10) : null].filter(Boolean))]
      for (const candidate of candidates) {
        ;({ rows } = await client.query(
          `SELECT id, email, password_hash, full_name, mobile, role, is_active FROM users WHERE mobile = $1`,
          [candidate],
        ))
        if (rows[0]) break
      }
    } else {
      ;({ rows } = await client.query(
        `SELECT id, email, password_hash, full_name, mobile, role, is_active FROM users WHERE email = $1`,
        [String(email).toLowerCase().trim()],
      ))
    }
    const user = rows?.[0]
    if (!user || user.is_active === false) {
      console.warn('[login] unknown or inactive user', { mobile, email })
      return res.status(401).json({ error: 'Invalid credentials' })
    }
    const ok = await bcrypt.compare(password, user.password_hash)
    if (!ok) {
      console.warn('[login] bad password for', user.mobile || user.email, 'len=', password.length)
      return res.status(401).json({ error: 'Invalid credentials' })
    }
    await recordLogin(client, user.id)
    const token = signToken(user)
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.full_name,
        mobile: user.mobile || '',
        role: user.role,
      },
    })
  } finally {
    client.release()
  }
})

router.get('/me', authMiddleware, async (req, res) => {
  res.json({ user: req.user })
})

// --- Admin: full access ---
router.get('/admin/users', authMiddleware, requireRole('admin'), async (_req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const { rows: users } = await client.query(
      `SELECT id, email, full_name, mobile, role, is_active, created_at
       FROM users ORDER BY created_at DESC`,
    )
    const rows = []
    for (const user of users) {
      const { rows: assignments } = await client.query(
        `SELECT mosque_assignments.mosque_id, mosques.name AS mosque_name,
                mosques.area, mosques.city, mosques.address, mosque_assignments.role_at_mosque,
                mosque_assignments.permissions, mosque_assignments.is_main, mosque_assignments.donations_asked_at,
                COALESCE(mosques.legacy_id::text, mosques.id::text) AS public_mosque_id
         FROM mosque_assignments
         INNER JOIN mosques ON mosques.id = mosque_assignments.mosque_id
         WHERE mosque_assignments.user_id = $1`,
        [user.id],
      )
      rows.push({ ...user, assignments: assignments.map((a) => ({ ...a, permissions: permissionsOf(a), is_main: Boolean(a.is_main) })) })
    }
    res.json(rows)
  } finally {
    client.release()
  }
})

router.post('/admin/users', authMiddleware, requireRole('admin'), async (req, res) => {
  const { email, mobile, password, fullName, role = 'mosque_manager', mosqueIds = [] } = req.body || {}
  if (!password || !fullName) return res.status(400).json({ error: 'Missing fields' })
  if (!['admin', 'mosque_manager'].includes(role)) return res.status(400).json({ error: 'Invalid role' })

  const cleanMobile = mobile ? String(mobile).replace(/\D/g, '') : ''
  if (role === 'mosque_manager' && cleanMobile.length < 10) {
    return res.status(400).json({ error: 'Mobile number required for mosque admin (10+ digits)' })
  }
  const resolvedEmail =
    email?.trim()
      ? String(email).toLowerCase().trim()
      : cleanMobile
        ? `manager_${cleanMobile}@app.praynow.local`
        : null
  if (!resolvedEmail) return res.status(400).json({ error: 'Email or mobile required' })

  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    if (cleanMobile) {
      const existing = await client.query(`SELECT id FROM users WHERE mobile = $1`, [cleanMobile])
      if (existing.rows[0]) return res.status(409).json({ error: 'Mobile number already registered' })
    }
    const hash = await bcrypt.hash(password, 10)
    const { rows } = await client.query(
      `INSERT INTO users (id, email, password_hash, full_name, mobile, role)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, email, full_name, mobile, role`,
      [randomUUID(), resolvedEmail, hash, fullName, cleanMobile || null, role],
    )
    const user = rows[0]
    for (const mosqueId of mosqueIds) {
      const dbId = await resolveMosqueDbId(client, mosqueId)
      if (!dbId) continue
      await client.query(
        `INSERT INTO mosque_assignments (user_id, mosque_id, permissions) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [user.id, dbId, savedPermissions(TEAM_PERMISSIONS)],
      )
    }
    res.status(201).json(user)
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Email or mobile already exists' })
    throw err
  } finally {
    client.release()
  }
})

router.patch('/admin/users/:id', authMiddleware, requireRole('admin'), async (req, res) => {
  const { isActive, password } = req.body || {}
  const hasActive = typeof isActive === 'boolean'
  const nextPassword = typeof password === 'string' ? password : ''
  if (!hasActive && !nextPassword) {
    return res.status(400).json({ error: 'Nothing to update' })
  }
  if (nextPassword && nextPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' })
  }

  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const { rows } = await client.query(`SELECT id, role FROM users WHERE id = $1`, [req.params.id])
    const user = rows[0]
    if (!user) return res.status(404).json({ error: 'User not found' })
    if (hasActive && isActive === false && user.role === 'admin') {
      const { rows: others } = await client.query(
        `SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE AND id <> $1`,
        [user.id],
      )
      if (!others.length) {
        return res.status(400).json({ error: 'Keep at least one active app owner' })
      }
    }
    if (hasActive) {
      await client.query(`UPDATE users SET is_active = $2, updated_at = NOW() WHERE id = $1`, [user.id, isActive])
    }
    if (nextPassword) {
      const hash = await bcrypt.hash(nextPassword, 10)
      await client.query(`UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`, [user.id, hash])
    }
    res.json({ ok: true, isActive: hasActive ? isActive : undefined, passwordUpdated: Boolean(nextPassword) })
  } catch (err) {
    console.error('update user failed', err)
    res.status(500).json({ error: err.message || 'Failed to update user' })
  } finally {
    client.release()
  }
})

router.post('/admin/mosques', authMiddleware, requireRole('admin'), async (req, res) => {
  const body = req.body || {}
  const f = mosqueFieldsFromBody(body)
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const { rows } = await client.query(
      `INSERT INTO mosques (id, name, name_hi, name_ur, name_ar, address, address_hi, address_ur, address_ar,
         area, city, phone, lat, lng, sect, imam, imam_mobile, imam_photo,
         moazzin_name, moazzin_mobile, moazzin_photo, imams, moazzins, juma_khutba, juma_namaz, juma_sessions, sermon_language, facilities, events, photos, capacity)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31) RETURNING id`,
      [
        randomUUID(), f.name, f.name_hi || '', f.name_ur || '', f.name_ar || '',
        f.address, f.address_hi || '', f.address_ur || '', f.address_ar || '',
        f.area, f.city || 'Kanpur', f.phone, f.lat, f.lng, f.sect,
        f.imam, f.imam_mobile, f.imam_photo, f.moazzin_name, f.moazzin_mobile, f.moazzin_photo,
        f.imams, f.moazzins, f.juma_khutba, f.juma_namaz, f.juma_sessions, f.sermon_language, f.facilities, f.events, f.photos, f.capacity,
      ],
    )
    const mosqueId = rows[0].id
    await saveVenueType(client, mosqueId, body.venueType)
    await savePeople(client, mosqueId, body)
    await saveTaraweehSettings(client, mosqueId, body.taraweeh)
    if (body.timings) {
      await upsertMosqueTimings(client, mosqueId, body.timings)
      await markTimesChecked(client, mosqueId)
    }
    await upsertNightTimings(client, mosqueId, body.nightTimings)
    if (Object.prototype.hasOwnProperty.call(body, 'maghribOffsetMinutes')) {
      await saveMaghribOffset(client, mosqueId, body.maghribOffsetMinutes)
    }
    const mosque = await fetchMosqueById(client, mosqueId)
    res.status(201).json(mosque)
  } catch (err) {
    console.error('Create mosque failed:', err)
    res.status(500).json({ error: err.message || 'Failed to create mosque' })
  } finally {
    client.release()
  }
})

router.put('/admin/mosques/:id', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Not found' })
    const b = req.body || {}
    // Only what the request carries is changed; anything left out keeps its saved value.
    const has = (key) => b[key] !== undefined
    const f = mosqueFieldsFromBody(b)
    const before = await fetchMosqueById(client, dbId)
    await client.query(
      `UPDATE mosques SET name=COALESCE($2,name),
       name_hi=COALESCE($3,name_hi), name_ur=COALESCE($4,name_ur), name_ar=COALESCE($5,name_ar),
       address=COALESCE($6,address),
       address_hi=COALESCE($7,address_hi), address_ur=COALESCE($8,address_ur), address_ar=COALESCE($9,address_ar),
       area=COALESCE($10,area),
       city=COALESCE($11,city), phone=COALESCE($12,phone), lat=COALESCE($13,lat), lng=COALESCE($14,lng), sect=COALESCE($15,sect),
       juma_khutba=COALESCE($16,juma_khutba),
       juma_namaz=COALESCE($17,juma_namaz), juma_sessions=COALESCE($18,juma_sessions),
       sermon_language=COALESCE($19,sermon_language),
       facilities=COALESCE($20,facilities), events=COALESCE($21,events), photos=COALESCE($22,photos),
       capacity=COALESCE($23,capacity), is_active=COALESCE($24,is_active), updated_at=NOW() WHERE id=$1`,
      [
        // A mosque always keeps a name.
        dbId, String(f.name ?? '').trim() || null, f.name_hi ?? null, f.name_ur ?? null, f.name_ar ?? null,
        f.address, f.address_hi ?? null, f.address_ur ?? null, f.address_ar ?? null,
        f.area, f.city, has('phone') ? String(b.phone ?? '') : null, f.lat, f.lng, f.sect,
        has('jumaTimings') ? f.juma_khutba ?? '' : null,
        has('jumaTimings') ? f.juma_namaz ?? '' : null,
        has('jumaTimings') ? f.juma_sessions : null,
        has('sermonLanguage') ? f.sermon_language ?? '' : null,
        // Left out means keep what is saved, so editing a mosque never wipes its photos or notices.
        b.facilities ?? null, b.events ?? null, b.photos ?? null, has('capacity') ? f.capacity : null, b.isActive ?? null,
      ],
    )
    await saveVenueType(client, dbId, b.venueType)
    await savePeople(client, dbId, withFirstStaff(b, before))
    await saveTaraweehSettings(client, dbId, b.taraweeh)
    if (b.timings) await upsertMosqueTimings(client, dbId, b.timings)
    await upsertNightTimings(client, dbId, b.nightTimings)
    if (Object.prototype.hasOwnProperty.call(b, 'maghribOffsetMinutes')) {
      await saveMaghribOffset(client, dbId, b.maghribOffsetMinutes)
    }
    let mosque = await fetchMosqueById(client, dbId)
    // Subscribers hear about it only when a time really changed, not when a phone number did.
    const times = (m) => JSON.stringify([m?.timings, m?.jumaTimings])
    if (times(before) !== times(mosque)) {
      await markTimesChecked(client, dbId)
      mosque = await fetchMosqueById(client, dbId)
      try {
        await notifyMosqueSubscribers(client, dbId, {
          type: 'timings',
          title: `${mosque.name}: prayer timings updated`,
          body: 'Azan / Jamat (or Juma) timings were changed. Open the app to see the latest schedule.',
        })
      } catch (err) {
        console.warn('[notify] admin update fan-out failed', err instanceof Error ? err.message : err)
      }
    }
    res.json(mosque)
  } catch (err) {
    console.error('Update mosque failed:', err)
    res.status(500).json({ error: err.message || 'Failed to update mosque' })
  } finally {
    client.release()
  }
})

router.put('/admin/mosques/:id/timings', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Not found' })
    await useTypedMaghrib(client, dbId, req.body.timings || req.body)
    await upsertMosqueTimings(client, dbId, req.body.timings || req.body)
    await markTimesChecked(client, dbId)
    const mosque = await fetchMosqueById(client, dbId)
    try {
      await notifyMosqueSubscribers(client, dbId, {
        type: 'timings',
        title: `${mosque.name}: prayer timings updated`,
        body: 'Azan / Jamat (or Juma) timings were changed. Open the app to see the latest schedule.',
      })
    } catch (err) {
      console.warn('[notify] admin timings fan-out failed', err instanceof Error ? err.message : err)
    }
    res.json(mosque)
  } finally {
    client.release()
  }
})

router.post('/admin/mosques/:id/assign', authMiddleware, requireRole('admin'), async (req, res) => {
  const { userId } = req.body || {}
  if (!userId) return res.status(400).json({ error: 'userId required' })
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
    await client.query(
      `INSERT INTO mosque_assignments (user_id, mosque_id, permissions) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [userId, dbId, savedPermissions(TEAM_PERMISSIONS)],
    )
    res.json({ ok: true })
  } finally {
    client.release()
  }
})

router.get('/admin/city/settings', authMiddleware, requireRole('admin'), async (_req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const { rows: settings } = await client.query(`SELECT * FROM city_settings WHERE id = 1`)
    const { rows: schedule } = await client.query(`SELECT * FROM city_prayer_schedule ORDER BY prayer_name`)
    res.json({ settings: settings[0] || null, schedule })
  } finally {
    client.release()
  }
})

router.put('/admin/city/settings', authMiddleware, requireRole('admin'), async (req, res) => {
  const { settings = {}, schedule = [] } = req.body || {}
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    await client.query(
      `INSERT INTO city_settings (
         id, city, country, lat, lng, zawal_start, zawal_end, sunrise, fajr_namaz_end,
         tahajjud_start, tahajjud_end, sehri_start, sehri_end, updated_at
       )
       VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
       ON CONFLICT (id) DO UPDATE SET
         city = COALESCE(EXCLUDED.city, city_settings.city),
         country = COALESCE(EXCLUDED.country, city_settings.country),
         lat = COALESCE(EXCLUDED.lat, city_settings.lat),
         lng = COALESCE(EXCLUDED.lng, city_settings.lng),
         zawal_start = COALESCE(EXCLUDED.zawal_start, city_settings.zawal_start),
         zawal_end = COALESCE(EXCLUDED.zawal_end, city_settings.zawal_end),
         sunrise = COALESCE(EXCLUDED.sunrise, city_settings.sunrise),
         fajr_namaz_end = COALESCE(EXCLUDED.fajr_namaz_end, city_settings.fajr_namaz_end),
         tahajjud_start = COALESCE(EXCLUDED.tahajjud_start, city_settings.tahajjud_start),
         tahajjud_end = COALESCE(EXCLUDED.tahajjud_end, city_settings.tahajjud_end),
         sehri_start = COALESCE(EXCLUDED.sehri_start, city_settings.sehri_start),
         sehri_end = COALESCE(EXCLUDED.sehri_end, city_settings.sehri_end),
         updated_at = NOW()`,
      [
        settings.city || 'Delhi',
        settings.country || 'India',
        settings.lat ?? 28.6139,
        settings.lng ?? 77.209,
        settings.zawal_start || '11:20 AM',
        settings.zawal_end || '11:55 AM',
        settings.sunrise || '5:45 AM',
        settings.fajr_namaz_end || '5:40 AM',
        settings.tahajjud_start || '12:30 AM',
        settings.tahajjud_end || '4:40 AM',
        settings.sehri_start || '3:10 AM',
        settings.sehri_end || '4:50 AM',
      ],
    )

    for (const row of schedule) {
      if (!row?.prayer_name) continue
      await client.query(
        `INSERT INTO city_prayer_schedule (id, prayer_name, start_time, end_time)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (prayer_name) DO UPDATE SET
           start_time = EXCLUDED.start_time,
           end_time = EXCLUDED.end_time`,
        [randomUUID(), row.prayer_name, row.start_time || '', row.end_time || ''],
      )
    }

    const { rows: savedSettings } = await client.query(`SELECT * FROM city_settings WHERE id = 1`)
    const { rows: savedSchedule } = await client.query(`SELECT * FROM city_prayer_schedule ORDER BY prayer_name`)
    res.json({ settings: savedSettings[0] || null, schedule: savedSchedule })
  } finally {
    client.release()
  }
})

router.get('/admin/city/days', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const { rows: settingsRows } = await client.query(`SELECT city FROM city_settings WHERE id = 1`)
    const city = normalizeCityName(req.query.city || settingsRows[0]?.city || 'Delhi')
    const year = Number(req.query.year) || new Date().getFullYear()
    const from = String(req.query.from || `${year}-01-01`).slice(0, 10)
    const to = String(req.query.to || `${year}-12-31`).slice(0, 10)
    const rows = await listCityDays(client, city, from, to)
    res.json({
      city,
      year,
      from,
      to,
      count: rows.length,
      yearDaysLoaded: await countCityDays(client, city, year),
      csvHeader: csvTemplateHeader(),
      days: rows.map((r) => dayRowToScheduleAndExtras(r)),
    })
  } finally {
    client.release()
  }
})

router.put('/admin/city/days', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const { rows: settingsRows } = await client.query(`SELECT city FROM city_settings WHERE id = 1`)
    const city = normalizeCityName(req.body?.city || settingsRows[0]?.city || 'Delhi')
    const rawDays = Array.isArray(req.body?.days) ? req.body.days : []
    if (!rawDays.length) return res.status(400).json({ error: 'days array required' })
    const days = rawDays.map((d) => normalizeDayInput(d, city))
    const upserted = await upsertCityDays(client, days, { manual: true })
    const year = Number(String(days[0].prayer_date).slice(0, 4)) || new Date().getFullYear()
    res.json({ ok: true, city, upserted, yearDaysLoaded: await countCityDays(client, city, year) })
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Import failed' })
  } finally {
    client.release()
  }
})

router.post('/admin/city/days/import-csv', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const { rows: settingsRows } = await client.query(`SELECT city FROM city_settings WHERE id = 1`)
    const city = normalizeCityName(req.body?.city || settingsRows[0]?.city || 'Delhi')
    const csv = req.body?.csv
    if (!csv || typeof csv !== 'string') return res.status(400).json({ error: 'csv string required' })
    const days = parseCityDaysCsv(csv, city)
    const upserted = await upsertCityDays(client, days, { manual: true })
    const year = Number(String(days[0]?.prayer_date || '').slice(0, 4)) || new Date().getFullYear()
    res.json({ ok: true, city, upserted, yearDaysLoaded: await countCityDays(client, city, year) })
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'CSV import failed' })
  } finally {
    client.release()
  }
})

router.post('/admin/city/days/generate-year', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const year = Number(req.body?.year) || new Date().getFullYear()
    const city = req.body?.city ? normalizeCityName(req.body.city) : undefined
    const source = String(req.body?.source || 'aladhan').toLowerCase()
    let result
    if (source === 'defaults') {
      result = await generateYearFromDefaults(client, year, city)
    } else if (source === 'calculated' || source === 'suncalc') {
      result = await generateYearFromSunCalc(client, year, city || 'Delhi')
    } else if (source === 'ensure') {
      result = await ensureCityYear(client, city || 'Delhi', year)
    } else {
      try {
        result = await generateYearFromAladhan(client, year, city || 'Delhi')
      } catch (err) {
        console.warn('Aladhan generate-year failed; using sunCalc', err instanceof Error ? err.message : err)
        result = await generateYearFromSunCalc(client, year, city || 'Delhi')
      }
    }
    res.json({ ok: true, ...result })
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Generate failed' })
  } finally {
    client.release()
  }
})

/** Fill prayer calendars for every catalog city (Aladhan, then offline sunCalc). */
router.post('/admin/city/days/ensure-all', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const year = Number(req.body?.year) || new Date().getFullYear()
    const results = await ensureAllCatalogCityYears(year)
    res.json({ ok: true, year, results })
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Ensure-all failed' })
  }
})

// Sunset, Fajr tomorrow and sunrise for a place. The desk derives Tahajjud, Sehri and Iftar from these.
router.get('/admin/sun-times', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    res.json(await fetchSunTimes({ lat: req.query.lat, lng: req.query.lng, date: req.query.date }))
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Could not load sun times' })
  }
})

// --- Mosque manager: assigned mosques only ---
router.get('/manager/mosques', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    if (req.user.role === 'admin') {
      return res.json(await fetchMosqueRows(client, { activeOnly: false }))
    }
    const { rows } = await client.query(
      `SELECT mosques.id FROM mosques
       INNER JOIN mosque_assignments ON mosque_assignments.mosque_id = mosques.id
       WHERE mosque_assignments.user_id = $1`,
      [req.user.sub],
    )
    const mosques = []
    for (const r of rows) {
      const access = await accessAt(client, req.user, r.id)
      if (!access) continue
      const { permissions, isMain, role } = access
      mosques.push({ ...(await fetchMosqueById(client, r.id)), myAccess: { permissions, isMain, role } })
    }
    res.json(mosques)
  } finally {
    client.release()
  }
})

// Assigned mosque admin can edit that mosque's details and prayer timings.
router.put('/manager/mosques/:id', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Not found' })
    const access = await accessAt(client, req.user, dbId)
    if (!access) return res.status(403).json({ error: 'Not assigned to this mosque' })

    const b = { ...(req.body || {}) }
    // Times and everything else on the page are separate permissions.
    const timeFields = ['timings', 'nightTimings']
    if (Object.keys(b).some((field) => !access.permissions.includes(timeFields.includes(field) ? 'times' : 'board'))) {
      return res.status(403).json({ error: 'You do not have access to this. Ask your main admin or PrayNow.' })
    }
    let pendingReview = []
    if (req.user.role !== 'admin') {
      const { rows: currentRows } = await client.query(
        `SELECT name, address, phone, lat, lng FROM mosques WHERE id = $1`,
        [dbId],
      )
      const edits = lockedEdits(currentRows[0], b)
      pendingReview = Object.keys(edits)
      if (pendingReview.length) await queueDetailChange(client, dbId, req.user.sub, edits)
      for (const field of LOCKED_FIELDS) delete b[field]
    }
    const mf = mosqueFieldsFromBody(b)
    await client.query(
      `UPDATE mosques SET
         name = COALESCE($2, name),
         name_hi = COALESCE($3, name_hi),
         name_ur = COALESCE($4, name_ur),
         name_ar = COALESCE($5, name_ar),
         address = COALESCE($6, address),
         address_hi = COALESCE($7, address_hi),
         address_ur = COALESCE($8, address_ur),
         address_ar = COALESCE($9, address_ar),
         area = COALESCE($10, area),
         phone = COALESCE($11, phone),
         sect = COALESCE($12, sect),
         lat = COALESCE($13, lat),
         lng = COALESCE($14, lng),
         capacity = COALESCE($15, capacity),
         updated_at = NOW()
       WHERE id = $1`,
      [
        dbId,
        b.name || null,
        mf.name_hi ?? null,
        mf.name_ur ?? null,
        mf.name_ar ?? null,
        b.address || null,
        mf.address_hi ?? null,
        mf.address_ur ?? null,
        mf.address_ar ?? null,
        b.area || null,
        b.phone ?? null,
        // An empty text clears it; leaving it out keeps what is saved.
        typeof b.sect === 'string' ? b.sect.trim().slice(0, 64) : null,
        b.lat ?? null,
        b.lng ?? null,
        b.capacity ?? null,
      ],
    )
    if (Array.isArray(b.facilities) || Array.isArray(b.featureOptions)) {
      const options = Array.isArray(b.featureOptions) ? b.featureOptions : b.facilities
      const names = [...new Set(options.map((item) => String(item || '').trim()).filter(Boolean))].slice(0, 40)
      const enabled = new Set(
        (Array.isArray(b.facilities) ? b.facilities : names).map((item) => String(item || '').trim()),
      )
      const active = names.filter((name) => enabled.has(name))
      const { rows: prevRows } = await client.query(
        `SELECT name, facilities, facility_options FROM mosques WHERE id = $1`,
        [dbId],
      )
      const prevActive = new Set(toTextArray(prevRows[0]?.facilities))
      const prevOptions = new Set([...toTextArray(prevRows[0]?.facility_options), ...prevActive])
      await client.query(
        `UPDATE mosques SET facilities = $2, facility_options = $3, updated_at = NOW() WHERE id = $1`,
        [dbId, active, names],
      )
      const nowActive = new Set(active)
      const nowOptions = new Set(names)
      const changes = []
      for (const name of prevOptions) {
        if (!nowOptions.has(name)) changes.push(`${name} is no longer listed`)
        else if (prevActive.has(name) && !nowActive.has(name)) changes.push(`${name} is not available right now`)
      }
      for (const name of nowActive) {
        if (!prevActive.has(name)) changes.push(`${name} is now available`)
      }
      if (changes.length) {
        try {
          await notifyMosqueSubscribers(client, dbId, {
            type: 'facilities',
            title: `${prevRows[0]?.name || 'Your mosque'}: facilities updated`,
            body: changes.join('. ') + '.',
          })
        } catch (err) {
          console.warn('[notify] facilities fan-out failed', err instanceof Error ? err.message : err)
        }
      }
    }
    await savePeople(client, dbId, b)
    if (b.timings) {
      await upsertMosqueTimings(client, dbId, b.timings)
      await markTimesChecked(client, dbId, req.user.sub)
    }
    if (b.nightTimings) await upsertNightTimings(client, dbId, b.nightTimings)
    const mosque = await fetchMosqueById(client, dbId)
    if (b.timings) {
      try {
        await notifyMosqueSubscribers(client, dbId, {
          type: 'timings',
          title: `${mosque.name}: prayer timings updated`,
          body: 'Azan / Jamat timings were changed. Open the app to see the latest schedule.',
        })
      } catch (err) {
        console.warn('[notify] manager update fan-out failed', err instanceof Error ? err.message : err)
      }
    }
    res.json({ ...mosque, pendingReview })
  } catch (err) {
    console.error('Manager update mosque failed:', err)
    res.status(500).json({ error: err.message || 'Failed to update mosque' })
  } finally {
    client.release()
  }
})

router.put('/manager/mosques/:id/taraweeh', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const RAKAHS = new Set([8, 20])
  const body = req.body || {}
  const nights = Number(body.nights)
  const rakahs = Number(body.rakahs)
  let night = Number(body.night)
  if (!Number.isInteger(nights) || nights < 1 || nights > 30) return res.status(400).json({ error: 'Nights must be a whole number from 1 to 30' })
  if (!RAKAHS.has(rakahs)) return res.status(400).json({ error: 'Rak‘ahs must be 8 or 20' })
  if (!Number.isFinite(night)) night = 1
  night = Math.min(nights, Math.max(1, Math.round(night)))
  const startTime = String(body.startTime || '8:45 PM').trim().slice(0, 16)

  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Not found' })
    const refused = await denied(client, req.user, dbId, 'times')
    if (refused) return res.status(403).json({ error: refused })
    await client.query(
      `UPDATE mosques SET
         taraweeh_enabled = $2,
         taraweeh_start = $3,
         taraweeh_nights = $4,
         taraweeh_rakahs = $5,
         taraweeh_night = $6,
         updated_at = NOW()
       WHERE id = $1`,
      [dbId, Boolean(body.enabled), startTime, nights, rakahs, night],
    )
    res.json(await fetchMosqueById(client, dbId))
  } catch (err) {
    console.error('Taraweeh update failed:', err)
    res.status(500).json({ error: err.message || 'Failed to save Taraweeh' })
  } finally {
    client.release()
  }
})

router.put('/manager/mosques/:id/timings', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Not found' })
    const refused = await denied(client, req.user, dbId, 'times')
    if (refused) return res.status(403).json({ error: refused })
    // The app sends the sunset setting with the times. Older versions only know the clock time.
    if (Object.prototype.hasOwnProperty.call(req.body, 'maghribOffsetMinutes')) {
      const minutes = req.body.maghribOffsetMinutes
      if (minutes !== null && !(Number.isInteger(minutes) && minutes >= 0 && minutes <= 45)) {
        return res.status(400).json({ error: 'Maghrib minutes after sunset must be a whole number from 0 to 45' })
      }
      await saveMaghribOffset(client, dbId, minutes)
    } else {
      await useTypedMaghrib(client, dbId, req.body.timings || req.body)
    }
    await upsertMosqueTimings(client, dbId, req.body.timings || req.body)
    await upsertNightTimings(client, dbId, req.body.nightTimings)
    const juma = req.body.jumaTimings
    if (juma) {
      const sessions = Array.isArray(juma.sessions) && juma.sessions.length > 0
        ? juma.sessions.map((s) => ({
          azan: s?.azan || '',
          khutba: s?.khutba || '',
          namaz: s?.namaz || '',
        }))
        : [{ azan: juma.azan || '', khutba: juma.khutba || '', namaz: juma.namaz || '' }]
      await client.query(
        `UPDATE mosques SET juma_khutba = $2, juma_namaz = $3, juma_sessions = $4, updated_at = NOW()
         WHERE id = $1`,
        [dbId, sessions[0]?.khutba || null, sessions[0]?.namaz || null, JSON.stringify(sessions)],
      )
    }
    await markTimesChecked(client, dbId, req.user.sub)
    const mosque = await fetchMosqueById(client, dbId)
    try {
      await notifyMosqueSubscribers(client, dbId, {
        type: 'timings',
        title: `${mosque.name}: prayer timings updated`,
        body: 'Azan / Jamat (or Juma) timings were changed. Open the app to see the latest schedule.',
      })
    } catch (err) {
      console.warn('[notify] timings fan-out failed', err instanceof Error ? err.message : err)
    }
    res.json(mosque)
  } finally {
    client.release()
  }
})

// Mosque admin posts an announcement → inbox + push for subscribers
router.post(
  '/manager/mosques/:id/announcements',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const title = String(req.body?.title || '').trim()
    const body = String(req.body?.body || '').trim()
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.replace(/\s/g, '') : ''
    const mime = String(req.body?.mime || 'audio/mp4').slice(0, 64)
    if (!title && !body && !audioBase64) return res.status(400).json({ error: 'Write a message or record a voice note' })
    const upi = upiInText(title, body)
    if (upi) return res.status(400).json(upi)
    if (audioBase64 && (audioBase64.length > MAX_VOICE_NOTE_B64 || !/^[A-Za-z0-9+/=]+$/.test(audioBase64))) {
      return res.status(400).json({ error: 'Voice note is too long or unreadable (keep it under 2 minutes)' })
    }
    if (audioBase64 && !mime.startsWith('audio/')) return res.status(400).json({ error: 'Voice note must be audio' })
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, 'messages')
      if (refused) return res.status(403).json({ error: refused })
      const mosque = await fetchMosqueById(client, dbId)
      let voiceNoteId = null
      if (audioBase64) {
        voiceNoteId = randomUUID()
        await client.query(
          `INSERT INTO mosque_voice_notes (id, mosque_id, mime, audio) VALUES ($1, $2, $3, $4)`,
          [voiceNoteId, dbId, mime, audioBase64],
        )
      }
      const result = await notifyMosqueSubscribers(client, dbId, {
        type: 'announcement',
        title: (title || `Message from ${mosque.name}`).slice(0, 255),
        body: body || (voiceNoteId ? 'Voice note' : `Announcement from ${mosque.name}`),
        voiceNoteId,
      })
      res.status(201).json({ ok: true, notified: result.notified, mosqueId: mosque.id })
    } catch (err) {
      console.error('announcement failed', err)
      res.status(500).json({ error: err.message || 'Failed to post announcement' })
    } finally {
      client.release()
    }
  },
)

// Classes, talks and iftars: followers see them on the mosque card and can set a reminder.
router.post('/manager/mosques/:id/events', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const fields = eventFieldsFromBody(req.body)
  if (fields.error) return res.status(400).json({ error: fields.error })
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
    const refused = await denied(client, req.user, dbId, 'board')
    if (refused) return res.status(403).json({ error: refused })
    const id = randomUUID()
    await client.query(
      `INSERT INTO mosque_events (id, mosque_id, title, details, starts_at, weekly, repeats, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, dbId, fields.title, fields.details, fields.startsAt, fields.weekly, fields.repeats, req.user.sub],
    )
    const mosque = await fetchMosqueById(client, dbId)
    let notified = 0
    try {
      const result = await notifyMosqueSubscribers(client, dbId, {
        type: 'announcement',
        title: `${mosque.name}: ${fields.title}`.slice(0, 255),
        body: fields.details || 'New event. Open the app to see the time and set a reminder.',
        refId: id,
      })
      notified = result.notified
    } catch (err) {
      console.warn('[notify] event fan-out failed', err instanceof Error ? err.message : err)
    }
    res.status(201).json({ event: await fetchEventById(client, id), notified })
  } catch (err) {
    console.error('event create failed', err)
    res.status(500).json({ error: err.message || 'Failed to add event' })
  } finally {
    client.release()
  }
})

router.delete(
  '/manager/mosques/:id/events/:eventId',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.eventId)) return res.status(404).json({ error: 'Event not found' })
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, 'board')
      if (refused) return res.status(403).json({ error: refused })
      await client.query(`DELETE FROM mosque_events WHERE id = $1 AND mosque_id = $2`, [req.params.eventId, dbId])
      res.json({ ok: true })
    } catch (err) {
      console.error('event delete failed', err)
      res.status(500).json({ error: err.message || 'Failed to remove event' })
    } finally {
      client.release()
    }
  },
)

/** Runs `fn(client, dbId)` once the caller may keep the board of the mosque in `req.params.id`. */
async function withManagedMosque(req, res, label, fn) {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
    const refused = await denied(client, req.user, dbId, 'board')
    if (refused) return res.status(403).json({ error: refused })
    await fn(client, dbId)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: err.message || `${label} failed` })
  } finally {
    client.release()
  }
}

const isUuid = (value) => /^[0-9a-f-]{36}$/i.test(String(value || ''))

// --- Janaza (funeral prayer) announcements ---

router.post('/manager/mosques/:id/janaza', authMiddleware, requireRole('admin', 'mosque_manager'), (req, res) => {
  const fields = janazaFieldsFromBody(req.body)
  if (fields.error) return res.status(400).json({ error: fields.error })
  return withManagedMosque(req, res, 'Janaza post', async (client, dbId) => {
    const id = randomUUID()
    await client.query(
      `INSERT INTO mosque_janaza (id, mosque_id, deceased_name, after_prayer, prayer_at, burial, note, created_by, before_prayer, prayer_place, community)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, dbId, fields.deceasedName, fields.afterPrayer, fields.prayerAt, fields.burial, fields.note, req.user.sub, fields.beforePrayer, fields.prayerPlace, fields.community],
    )
    const janaza = await fetchJanazaById(client, id)
    let notified = 0
    try {
      const result = await notifyMosqueSubscribers(client, dbId, {
        type: 'janaza',
        title: `Janaza · ${janaza.mosqueName}`.slice(0, 255),
        body: janazaNotice(fields),
        refId: id,
        expiresAt: janazaEndsAt(fields.prayerAt),
      })
      notified = result.notified
    } catch (err) {
      console.warn('[notify] janaza fan-out failed', err instanceof Error ? err.message : err)
    }
    res.status(201).json({ janaza, notified })
  })
})

// "Remind followers": the same notification again, in place of the one they have.
router.post('/manager/mosques/:id/janaza/:janazaId/remind', authMiddleware, requireRole('admin', 'mosque_manager'), (req, res) => {
  if (!isUuid(req.params.janazaId)) return res.status(404).json({ error: 'Janaza not found' })
  return withManagedMosque(req, res, 'Janaza reminder', async (client, dbId) => {
    const { janaza, undo, error, status } = await claimJanazaReminder(client, req.params.janazaId, dbId)
    if (error) return res.status(status).json({ error })
    try {
      await client.query(
        `DELETE FROM notifications WHERE type = 'janaza' AND ref_id = $1
           AND user_id IN (SELECT user_id FROM mosque_subscriptions WHERE mosque_id = $2)`,
        [janaza.id, dbId],
      )
      const { notified } = await notifyMosqueSubscribers(client, dbId, {
        type: 'janaza',
        title: `Janaza reminder · ${janaza.mosqueName}`.slice(0, 255),
        body: janazaNotice({ ...janaza, ...noticeTimeFromBody(req.body) }),
        refId: janaza.id,
        expiresAt: janazaEndsAt(janaza.prayerAt),
      })
      res.json({ janaza, notified })
    } catch (err) {
      await undo().catch(() => {})
      throw err
    }
  })
})

router.delete('/manager/mosques/:id/janaza/:janazaId', authMiddleware, requireRole('admin', 'mosque_manager'), (req, res) => {
  if (!isUuid(req.params.janazaId)) return res.status(404).json({ error: 'Janaza not found' })
  return withManagedMosque(req, res, 'Janaza delete', async (client, dbId) => {
    await client.query(`DELETE FROM mosque_janaza WHERE id = $1 AND mosque_id = $2`, [req.params.janazaId, dbId])
    res.json({ ok: true })
  })
})

// --- Needs board: volunteers, fundraising links, items ---

router.get('/manager/mosques/:id/needs', authMiddleware, requireRole('admin', 'mosque_manager'), (req, res) =>
  withManagedMosque(req, res, 'Needs list', async (client, dbId) => {
    res.json({ needs: await listNeeds(client, dbId, { includeClosed: true }) })
  }),
)

router.post('/manager/mosques/:id/needs', authMiddleware, requireRole('admin', 'mosque_manager'), (req, res) => {
  const fields = needFieldsFromBody(req.body)
  const wrong = fields.error || needTimesError(fields.starts_at, fields.ends_at)
  if (wrong) return res.status(400).json({ error: wrong })
  return withManagedMosque(req, res, 'Need create', async (client, dbId) => {
    const id = randomUUID()
    await client.query(
      `INSERT INTO mosque_needs (id, mosque_id, kind, title, details, link, created_by, target_amount, ends_at, starts_at, notify_pending)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        id, dbId, fields.kind, fields.title, fields.details, fields.link, req.user.sub,
        fields.kind === 'fundraising' ? (fields.target_amount ?? null) : null,
        fields.ends_at ?? null, fields.starts_at ?? null, req.body?.notify !== false,
      ],
    )
    // One that starts later is announced by the timer in index.js.
    const notified = await announceNeed(client, id)
    res.status(201).json({ need: await fetchNeedById(client, id), notified })
  })
})

router.patch('/manager/mosques/:id/needs/:needId', authMiddleware, requireRole('admin', 'mosque_manager'), (req, res) => {
  if (!isUuid(req.params.needId)) return res.status(404).json({ error: 'Need not found' })
  const fields = needFieldsFromBody(req.body, { partial: true })
  if (fields.error) return res.status(400).json({ error: fields.error })
  return withManagedMosque(req, res, 'Need update', async (client, dbId) => {
    const columns = Object.keys(fields)
    if (fields.starts_at !== undefined || fields.ends_at !== undefined) {
      const { rows } = await client.query(`SELECT starts_at, ends_at FROM mosque_needs WHERE id = $1 AND mosque_id = $2`, [req.params.needId, dbId])
      if (!rows[0]) return res.status(404).json({ error: 'Need not found' })
      const times = { ...rows[0], ...fields }
      const wrong = needTimesError(times.starts_at, times.ends_at)
      if (wrong) return res.status(400).json({ error: wrong })
    }
    if (columns.length) {
      const sets = columns.map((col, i) => `${col} = $${i + 3}`)
      const { rowCount } = await client.query(
        `UPDATE mosque_needs SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1 AND mosque_id = $2`,
        [req.params.needId, dbId, ...columns.map((col) => fields[col])],
      )
      if (!rowCount) return res.status(404).json({ error: 'Need not found' })
      // The notification about it leaves followers' lists at the same time.
      if (fields.ends_at !== undefined) {
        await client.query(`UPDATE notifications SET expires_at = $2 WHERE type = 'need' AND ref_id = $1`, [
          req.params.needId,
          fields.ends_at,
        ])
      }
    }
    // "Show now", or reopening one whose start time passed while it was closed.
    const notified = columns.length ? await announceNeed(client, req.params.needId) : 0
    res.json({ need: await fetchNeedById(client, req.params.needId), notified })
  })
})

router.delete('/manager/mosques/:id/needs/:needId', authMiddleware, requireRole('admin', 'mosque_manager'), (req, res) => {
  if (!isUuid(req.params.needId)) return res.status(404).json({ error: 'Need not found' })
  return withManagedMosque(req, res, 'Need delete', async (client, dbId) => {
    await client.query(`DELETE FROM mosque_needs WHERE id = $1 AND mosque_id = $2`, [req.params.needId, dbId])
    res.json({ ok: true })
  })
})

// Tell subscribers the azan is about to start.
router.post(
  '/manager/mosques/:id/azan/alert',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const prayer = String(req.body?.prayerName || '').trim().slice(0, 16)
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, 'azan')
      if (refused) return res.status(403).json({ error: refused })
      const mosque = await fetchMosqueById(client, dbId)
      // `prayer` is the English name; older apps send only `prayerName`, in the admin's language.
      const once = { mosqueDbId: dbId, userId: req.user.sub, prayer: knownPrayer(req.body?.prayer) || knownPrayer(prayer) }
      const { already, result } = await alertOnce(client, once, () =>
        notifyMosqueSubscribers(client, dbId, {
          type: 'azan_alert',
          title: `${prayer ? `${prayer} azan` : 'Azan'} starts soon`,
          body: `${mosque.name} is about to give the azan live. Open the app to listen.`,
        }),
      )
      if (already) {
        const who = already.mine ? 'You have' : `${already.name || 'Someone else'} has`
        return res.status(409).json({ error: `${who} already alerted followers for this azan.`, alerted: already })
      }
      res.status(201).json({ ok: true, notified: result.notified })
    } catch (err) {
      console.error('azan alert failed', err)
      res.status(500).json({ error: err.message || 'Failed to alert subscribers' })
    } finally {
      client.release()
    }
  },
)

// --- Live azan broadcast (mosque manager / admin, assigned mosques only) ---

// Start broadcasting azan for a mosque. Returns Agora publisher credentials.
router.post(
  '/manager/mosques/:id/azan/start',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, 'azan')
      if (refused) return res.status(403).json({ error: refused })

      // The app asks before a second azan for one prayer. Older apps can't ask, so they just start.
      if (req.body?.askAgain === true) {
        const prayer = knownPrayer(req.body?.prayerName)
        const given = prayer && (await azanDone(client, dbId, req.user.sub)).given.find((g) => g.prayer === prayer)
        // Someone live now is the bigger news: startAzan says so.
        if (given && !(await getLiveSessionForMosque(client, dbId))) {
          return res.status(409).json({ error: 'This azan was already given.', given })
        }
      }

      const { session, error, onAir } = await startAzan(client, {
        mosqueDbId: dbId,
        prayerName: req.body?.prayerName || null,
        userId: req.user.sub,
        heartbeat: req.body?.heartbeat === true,
      })
      if (error) return res.status(409).json({ error, onAir })
      const agora = buildAgoraCredentials(session.channel, 'publisher', 0, sessionSecondsLeft(session))
      res.status(201).json({ session, agora })
      void liveAzanChanged()
    } catch (err) {
      console.error('Start azan failed:', err)
      res.status(500).json({ error: err.message || 'Failed to start azan' })
    } finally {
      client.release()
    }
  },
)

// Which azans were given and alerted already, so a second admin does not repeat them.
router.get('/manager/mosques/:id/azan/done', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
    const refused = await denied(client, req.user, dbId, 'azan')
    if (refused) return res.status(403).json({ error: refused })
    res.json(await azanDone(client, dbId, req.user.sub))
  } catch (err) {
    console.error('azan done check failed', err)
    res.status(500).json({ error: 'Could not check earlier azans' })
  } finally {
    client.release()
  }
})

// Who is on air, so a second admin knows whom they are waiting for.
router.get('/manager/mosques/:id/on-air', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
    const refused = await denied(client, req.user, dbId)
    if (refused) return res.status(403).json({ error: refused })
    res.json({ onAir: await onAirAt(client, dbId, req.user.sub) })
  } catch (err) {
    console.error('on air check failed', err)
    res.status(500).json({ error: 'Could not check what is live' })
  } finally {
    client.release()
  }
})

// The broadcasting phone or computer reports every few seconds while the azan is on air.
router.post(
  '/manager/mosques/:id/azan/heartbeat',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, ['azan', 'messages'])
      if (refused) return res.status(403).json({ error: refused })
      res.json({ live: await beatSession(client, { mosqueDbId: dbId, sessionId: String(req.body?.sessionId || '') }) })
    } catch (err) {
      console.error('azan heartbeat failed', err)
      res.status(500).json({ error: 'Heartbeat failed' })
    } finally {
      client.release()
    }
  },
)

// Stop broadcasting azan. Optionally attach a recording URL for later playback.
router.post(
  '/manager/mosques/:id/azan/stop',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, ['azan', 'messages'])
      if (refused) return res.status(403).json({ error: refused })

      // An app that could not start also asks to stop. That must not end someone else's azan.
      const onAir = await onAirAt(client, dbId, req.user.sub)
      if (onAir && !onAir.mine && !(req.user.role === 'admin' && req.body?.force === true)) {
        return res.json({ session: null, ended: false, onAir })
      }
      const session = await stopSession(client, {
        mosqueDbId: dbId,
        recordingUrl: req.body?.recordingUrl || null,
      })
      res.json({ session, ended: Boolean(session) })
      void liveAzanChanged()
    } finally {
      client.release()
    }
  },
)

// The phone that broadcast the azan uploads the local mic file when it stops.
router.post(
  '/manager/mosques/:id/azan/recording',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.replace(/\s/g, '') : ''
    const mime = String(req.body?.mime || 'audio/aac').slice(0, 64)
    const prayerName = String(req.body?.prayerName || '').trim().slice(0, 16) || null
    if (!audioBase64 || audioBase64.length < 1000) {
      return res.status(400).json({ error: 'Recording is empty' })
    }
    if (audioBase64.length > MAX_AZAN_RECORDING_B64 || !/^[A-Za-z0-9+/=]+$/.test(audioBase64)) {
      return res.status(400).json({ error: 'Recording is too long or unreadable' })
    }
    if (!mime.startsWith('audio/')) return res.status(400).json({ error: 'Recording must be audio' })

    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, 'azan')
      if (refused) return res.status(403).json({ error: refused })

      const recordingUrl = `/api/mosques/${encodeURIComponent(req.params.id)}/azan/latest/audio`
      await saveMosqueAzanRecording(client, {
        mosqueDbId: dbId,
        prayerName,
        mime,
        audio: audioBase64,
        recordingUrl,
      })
      res.status(201).json({ ok: true, url: recordingUrl })
    } catch (err) {
      console.error('azan recording upload failed', err)
      res.status(500).json({ error: err.message || 'Failed to save azan recording' })
    } finally {
      client.release()
    }
  },
)

// Follower and reminder counts so a mosque can see who relies on its timings.
router.get('/manager/mosques/:id/stats', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
    const refused = await denied(client, req.user, dbId)
    if (refused) return res.status(403).json({ error: refused })

    const { rows } = await client.query(
      `SELECT remind_jamaat, remind_azan, remind_leave, remind_taraweeh, remind_prayers, created_at
       FROM mosque_subscriptions WHERE mosque_id = $1`,
      [dbId],
    )
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
    const prayers = { Fajr: 0, Dhuhr: 0, Asr: 0, Maghrib: 0, Isha: 0 }
    const stats = {
      followers: rows.length,
      newThisWeek: 0,
      withReminders: 0,
      jamaat: 0,
      azan: 0,
      leave: 0,
      taraweeh: 0,
      prayers,
    }
    for (const row of rows) {
      if (new Date(row.created_at).getTime() >= weekAgo) stats.newThisWeek += 1
      const daily = row.remind_jamaat || row.remind_azan || row.remind_leave
      if (!daily && !row.remind_taraweeh) continue
      stats.withReminders += 1
      if (row.remind_jamaat) stats.jamaat += 1
      if (row.remind_azan) stats.azan += 1
      if (row.remind_leave) stats.leave += 1
      if (row.remind_taraweeh) stats.taraweeh += 1
      if (!daily) continue
      for (const name of String(row.remind_prayers || '').split(',')) {
        if (name in prayers) prayers[name] += 1
      }
    }
    res.json(stats)
  } catch (err) {
    console.error('Mosque stats failed:', err)
    res.status(500).json({ error: err.message || 'Failed to load stats' })
  } finally {
    client.release()
  }
})

// Refresh the broadcaster token for the current live session (tokens expire).
router.get(
  '/manager/mosques/:id/azan/broadcast-token',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, 'azan')
      if (refused) return res.status(403).json({ error: refused })

      const session = await getLiveSessionForMosque(client, dbId)
      if (!session) return res.status(404).json({ error: 'No live session' })
      if (session.started_by && String(session.started_by) !== String(req.user.sub)) {
        return res.status(409).json({ error: 'Someone else is live' })
      }
      res.json({ agora: buildAgoraCredentials(session.channel, 'publisher', 0, sessionSecondsLeft(session)) })
    } finally {
      client.release()
    }
  },
)

// --- My mosque: what waits for an answer ---

router.get('/manager/mosques/:id/waiting', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
    const access = await accessAt(client, req.user, dbId)
    if (!access) return res.status(403).json({ error: 'Not assigned to this mosque' })
    res.json(await managerWaiting(client, dbId, req.user.sub, access.permissions))
  } catch (err) {
    console.error('waiting counts failed', err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  } finally {
    client.release()
  }
})

// --- Corrections reported by followers ---

router.get(
  '/manager/mosques/:id/corrections',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const refused = await denied(client, req.user, dbId, ['times', 'board'])
      if (refused) return res.status(403).json({ error: refused })
      const { permissions } = await accessAt(client, req.user, dbId)
      const corrections = (await listCorrectionsForMosque(client, dbId, String(req.query.status || 'pending'))).filter((c) =>
        permissions.includes(correctionPermission(c.topic)),
      )
      res.json({ corrections })
    } catch (err) {
      console.error('correction list failed', err)
      res.status(500).json({ error: err.message || 'Failed to load corrections' })
    } finally {
      client.release()
    }
  },
)

router.get('/admin/corrections', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const corrections = await listCorrectionsForOwner(client, {
      status: String(req.query.status || 'pending'),
      unmanaged: req.query.scope !== 'all',
    })
    res.json({ corrections })
  } catch (err) {
    console.error('owner correction list failed', err)
    res.status(500).json({ error: err.message || 'Failed to load corrections' })
  } finally {
    client.release()
  }
})

router.patch(
  '/manager/corrections/:id',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  async (req, res) => {
    const status = String(req.body?.status || '')
    if (status !== 'fixed' && status !== 'dismissed') {
      return res.status(400).json({ error: 'Status must be fixed or dismissed' })
    }
    const client = await pool.connect()
    try {
      await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
      const existing = await fetchCorrectionById(client, req.params.id)
      if (!existing) return res.status(404).json({ error: 'Correction not found' })
      const refused = await denied(client, req.user, existing.mosque_db_id, correctionPermission(existing.topic))
      if (refused) return res.status(403).json({ error: refused })
      // Other reports are fixed by hand, but approving a school or group saves it on the mosque.
      if (status === 'fixed' && existing.status === 'pending' && existing.topic === 'maslak' && MOSQUE_SCHOOLS.includes(existing.suggestion)) {
        await client.query(`UPDATE mosques SET sect = $2, updated_at = NOW() WHERE id = $1`, [
          existing.mosque_db_id,
          existing.suggestion,
        ])
      }
      await client.query(
        `UPDATE mosque_corrections SET status = $2, resolved_by = $3, resolved_at = NOW() WHERE id = $1`,
        [existing.id, status, req.user.sub],
      )
      const row = await fetchCorrectionById(client, existing.id)
      if (status === 'fixed' && existing.status !== 'fixed') {
        try {
          await notifyUsers(client, [existing.user_id], existing.mosque_db_id, {
            type: 'correction',
            title: `${existing.mosque_name} updated`.slice(0, 255),
            body: `Thank you. Your correction (${correctionSummary(existing)}) is now live.`.slice(0, 500),
          })
        } catch (err) {
          console.warn('[notify] correction thank-you failed', err instanceof Error ? err.message : err)
        }
      }
      res.json({ correction: correctionFromRow(row) })
    } catch (err) {
      console.error('correction resolve failed', err)
      res.status(500).json({ error: err.message || 'Failed to update the correction' })
    } finally {
      client.release()
    }
  },
)

// --- Review queue for user-submitted mosque requests ---

router.get('/admin/mosque-requests', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const status = String(req.query.status || 'pending')
    const requests = await listRequestsForAdmin(client, status)
    res.json({ requests })
  } catch (err) {
    console.error('mosque request review list failed', err)
    res.status(500).json({ error: err.message || 'Failed to load requests' })
  } finally {
    client.release()
  }
})

/**
 * Approving creates the real mosque from the request and carries its photos over
 * by URL, so the uploaded bytes are reused rather than copied a second time.
 */
/** Tells the person who sent a mosque request what the app admin decided. Never blocks the decision. */
async function tellSender(client, request, approved, reviewNote) {
  try {
    const note = String(reviewNote || '').trim()
    await notifyUsers(client, [request.submitted_by], null, {
      type: 'request',
      title: (approved ? `Approved: ${request.name}` : `Not approved: ${request.name}`).slice(0, 255),
      body: (
        (approved
          ? 'Thank you! Your mosque request was approved and the mosque is being added to PrayNow.'
          : 'Your mosque request was not approved.') + (note ? ` Note from the team: ${note}` : '')
      ).slice(0, 500),
    })
  } catch (err) {
    console.warn('[notify] request decision alert failed', err instanceof Error ? err.message : err)
  }
}

// Sends a request back to its sender with a list of what is missing.
router.post('/admin/mosque-requests/:id/ask', authMiddleware, requireRole('admin'), async (req, res) => {
  const ask = infoRequestFromBody(req.body)
  if (ask.error) return res.status(400).json({ error: ask.error })
  try {
    const result = await withClient(async (client) => {
      const request = await fetchRequestById(client, req.params.id)
      if (!request) return { status: 404, error: 'Request not found' }
      if (!OPEN_STATUSES.includes(request.status)) return { status: 409, error: `Request was already ${request.status}` }
      await askForDetails(client, request.id, ask, req.user.sub)
      try {
        const words = { timings: 'prayer times', photos: 'photos', location: 'exact location', people: 'imam and committee', other: 'other details' }
        const list = ask.topics.map((t) => words[t]).join(', ')
        await notifyUsers(client, [request.submitted_by], null, {
          type: 'request',
          title: `More details needed: ${request.name}`.slice(0, 255),
          body: [list ? `Please add: ${list}.` : '', ask.note].filter(Boolean).join(' ').slice(0, 500),
        })
      } catch (err) {
        console.warn('[notify] ask for details alert failed', err instanceof Error ? err.message : err)
      }
      return { ok: true, status: 'needs_info' }
    })
    if (result.error) return res.status(result.status).json({ error: result.error })
    res.json(result)
  } catch (err) {
    console.error('mosque request ask failed', err)
    res.status(500).json({ error: err.message || 'Failed to send the question' })
  }
})

router.post('/admin/mosque-requests/:id/approve', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const request = await fetchRequestById(client, req.params.id)
    if (!request) return res.status(404).json({ error: 'Request not found' })
    if (!OPEN_STATUSES.includes(request.status)) {
      return res.status(409).json({ error: `Request was already ${request.status}` })
    }

    // The app admin can keep only some photos; the rest are deleted so the server stays light.
    // Without a list (older app, owner desk) every photo is kept.
    const keepList = Array.isArray(req.body?.keepPhotoIds) ? req.body.keepPhotoIds.map(String) : null
    const photoIds = keepList ? await prunePhotos(client, request.id, keepList) : await requestPhotoIds(client, request.id)
    const f = mosqueFieldsFromBody({
      name: request.name,
      // The mosque list has no PIN column, so keep the PIN inside the address.
      address: request.pin_code && !String(request.address).includes(request.pin_code)
        ? `${request.address}, ${request.pin_code}`
        : request.address,
      area: request.area || request.city || '',
      city: request.city || null,
      // The mosque's phone is public, so the sender's own number never goes there.
      phone: request.contact_role === 'self' ? null : request.owner_mobile,
      lat: request.lat,
      lng: request.lng,
      photos: photoIds.map(photoUrl),
      facilities: toTextArray(request.facilities),
      imams: parseJsonList(request.imams),
      moazzins: parseJsonList(request.moazzins),
      // Nothing given keeps the mosque's Juma empty, as before.
      jumaTimings: parseJsonList(request.juma_sessions).length ? { sessions: parseJsonList(request.juma_sessions) } : undefined,
      capacity: 0,
    })
    const mosqueId = randomUUID()
    await client.query(
      `INSERT INTO mosques (id, name, address, area, city, phone, lat, lng, sect, imam, imam_mobile, imam_photo,
         moazzin_name, moazzin_mobile, moazzin_photo, imams, moazzins, juma_khutba, juma_namaz, juma_sessions,
         sermon_language, facilities, events, photos, capacity, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
      [
        mosqueId, f.name, f.address, f.area, f.city || 'Kanpur', f.phone, f.lat ?? 0, f.lng ?? 0, f.sect,
        f.imam, f.imam_mobile, f.imam_photo, f.moazzin_name, f.moazzin_mobile, f.moazzin_photo,
        f.imams, f.moazzins, f.juma_khutba, f.juma_namaz, f.juma_sessions, f.sermon_language,
        f.facilities, f.events, f.photos, f.capacity,
        // Shown at once, also without times, like other mosques. Without a map location it cannot be placed, so it waits.
        Boolean(f.lat && f.lng),
      ],
    )

    await savePeople(client, mosqueId, { committee: parseJsonList(request.committee) })
    const schedule = scheduleFromRequest(request)
    if (schedule.timings) {
      await upsertMosqueTimings(client, mosqueId, schedule.timings)
      await markTimesChecked(client, mosqueId)
    }
    if (schedule.night) await upsertNightTimings(client, mosqueId, schedule.night)
    await saveMaghribOffset(client, mosqueId, schedule.maghribOffsetMinutes)

    await markRequestReviewed(client, request.id, {
      status: 'approved',
      reviewNote: String(req.body?.reviewNote || '').slice(0, 2000),
      reviewerId: req.user.sub,
      mosqueId,
    })
    const mosque = await fetchMosqueById(client, mosqueId)
    await tellSender(client, request, true, req.body?.reviewNote)
    res.json({ ok: true, mosque })
  } catch (err) {
    console.error('mosque request approve failed', err)
    res.status(500).json({ error: err.message || 'Failed to approve request' })
  } finally {
    client.release()
  }
})

router.post('/admin/mosque-requests/:id/reject', authMiddleware, requireRole('admin'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const request = await fetchRequestById(client, req.params.id)
    if (!request) return res.status(404).json({ error: 'Request not found' })
    if (!OPEN_STATUSES.includes(request.status)) {
      return res.status(409).json({ error: `Request was already ${request.status}` })
    }
    await markRequestReviewed(client, request.id, {
      status: 'rejected',
      reviewNote: String(req.body?.reviewNote || '').slice(0, 2000),
      reviewerId: req.user.sub,
    })
    // Nobody else can see a rejected request's photos, so they go at once.
    await prunePhotos(client, request.id, [])
    await tellSender(client, request, false, req.body?.reviewNote)
    res.json({ ok: true })
  } catch (err) {
    console.error('mosque request reject failed', err)
    res.status(500).json({ error: err.message || 'Failed to reject request' })
  } finally {
    client.release()
  }
})

export default router
