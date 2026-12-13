/**
 * Create one shared login per mosque, so a mosque's admins can all sign in with the same ID and password.
 *
 * Login ID (10 digits, entered in the app's "mobile" field):
 *   5 + 6-digit PIN code + 3-digit serial within that PIN code
 *   e.g. the first mosque in Kanpur 208001 -> 5208001001
 *
 * The leading 5 keeps these IDs apart from real Indian mobile numbers (those start with 6-9).
 * The PIN code comes from the mosque's address, or from its latitude/longitude when the address has none.
 *
 * Usage (from the server folder):
 *   node scripts/create-mosque-logins.mjs                       preview only, writes nothing
 *   node scripts/create-mosque-logins.mjs --city Kanpur         preview one city
 *   node scripts/create-mosque-logins.mjs --city Kanpur --apply create the accounts and write the CSV
 *
 * Options:
 *   --city NAME         only mosques in this city (case-insensitive)
 *   --apply             actually create accounts (default is a preview)
 *   --geocode MODE      nominatim (default, free, 1 request a second), google, or none
 *   --out FILE          where to write the credentials CSV (default: server/private/mosque-logins-DATE.csv)
 *   --limit N           stop after N mosques
 *
 * Safe to run again: a mosque that already has a login is skipped, and its password is never shown again.
 * The CSV holds passwords. Keep it private and do not commit it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomInt, randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import dotenv from 'dotenv'
import { withClient, closePool, formatDbError } from '../src/db/pool.js'
import { ensureDatabaseReady } from '../src/db/ensureReady.js'

dotenv.config()

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CACHE_FILE = path.join(__dirname, '../data/pincode-cache.json')
const LOGIN_PREFIX = '5'
const MAX_SERIAL = 999
// No look-alikes (0/O, 1/l/I) so a password read out over the phone is not misheard.
const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
const NEAREST_MAX_KM = 3

function parseArgs(argv) {
  const args = { apply: false, geocode: 'nominatim', city: '', out: '', limit: Infinity }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--apply') args.apply = true
    else if (a === '--city') args.city = (argv[(i += 1)] || '').trim()
    else if (a === '--geocode') args.geocode = (argv[(i += 1)] || '').trim().toLowerCase()
    else if (a === '--out') args.out = (argv[(i += 1)] || '').trim()
    else if (a === '--limit') args.limit = Number(argv[(i += 1)]) || Infinity
    else throw new Error(`Unknown option: ${a}`)
  }
  if (!['nominatim', 'google', 'none'].includes(args.geocode)) {
    throw new Error('--geocode must be nominatim, google or none')
  }
  return args
}

/** Indian PIN codes are 6 digits and never start with 0 or 9 (9 is the army postal service). */
function validPin(value) {
  return /^[1-8]\d{5}$/.test(value)
}

function pinFromText(text) {
  const matches = String(text || '').match(/(?<!\d)[1-8]\d{2}\s?\d{3}(?!\d)/g)
  if (!matches) return ''
  const pin = matches[matches.length - 1].replace(/\s/g, '')
  return validPin(pin) ? pin : ''
}

function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

function loadCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'))
  } catch {
    return {}
  }
}

function saveCache(cache) {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true })
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1))
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let lastNominatim = 0

async function geocodePin(lat, lng, mode) {
  if (mode === 'none') return ''
  if (mode === 'google') {
    const key = process.env.GOOGLE_GEOCODING_API_KEY || process.env.GOOGLE_PLACES_API_KEY
    if (!key) throw new Error('--geocode google needs GOOGLE_GEOCODING_API_KEY or GOOGLE_PLACES_API_KEY in server/.env')
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&result_type=postal_code&key=${encodeURIComponent(key)}`
    const res = await fetch(url)
    const body = await res.json()
    for (const result of body.results || []) {
      const part = (result.address_components || []).find((c) => c.types?.includes('postal_code'))
      const pin = String(part?.long_name || '').replace(/\s/g, '')
      if (validPin(pin)) return pin
    }
    if (body.status && !['OK', 'ZERO_RESULTS'].includes(body.status)) {
      throw new Error(`Google geocoding failed: ${body.status} ${body.error_message || ''}`.trim())
    }
    return ''
  }
  // Nominatim asks for at most one request a second and an identifying User-Agent.
  const wait = 1100 - (Date.now() - lastNominatim)
  if (wait > 0) await sleep(wait)
  lastNominatim = Date.now()
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`
  const res = await fetch(url, { headers: { 'User-Agent': 'praynow-mosque-login-script/1.0' } })
  if (!res.ok) throw new Error(`Nominatim returned ${res.status}`)
  const body = await res.json()
  const pin = String(body?.address?.postcode || '').replace(/\s/g, '')
  return validPin(pin) ? pin : ''
}

function newPassword() {
  const group = () => Array.from({ length: 4 }, () => PASSWORD_CHARS[randomInt(PASSWORD_CHARS.length)]).join('')
  return `${group()}-${group()}-${group()}`
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  await ensureDatabaseReady()

  const { mosques, takenLogins, mosquesWithLogin } = await withClient(async (client) => {
    const mosqueRows = await client.query(
      `SELECT id, legacy_id, name, address, area, city, lat, lng
       FROM mosques WHERE is_active = TRUE
       ORDER BY city, created_at, name`,
    )
    const logins = await client.query(`SELECT mobile FROM users WHERE mobile IS NOT NULL`)
    // A mosque already has a shared login when a mosque_manager with a 5xxxxxxxxx ID is assigned to it.
    const assigned = await client.query(
      `SELECT a.mosque_id, u.mobile FROM mosque_assignments a
       INNER JOIN users u ON u.id = a.user_id
       WHERE u.role = 'mosque_manager'`,
    )
    return {
      mosques: mosqueRows.rows,
      takenLogins: new Set(logins.rows.map((r) => r.mobile)),
      mosquesWithLogin: new Set(
        assigned.rows.filter((r) => /^5[1-8]\d{8}$/.test(String(r.mobile || ''))).map((r) => r.mosque_id),
      ),
    }
  })

  const wanted = mosques
    .filter((m) => !args.city || String(m.city).toLowerCase() === args.city.toLowerCase())
    .filter((m) => !mosquesWithLogin.has(m.id))
    .slice(0, args.limit)
  console.log(`${wanted.length} mosque(s) need a login${args.city ? ` in ${args.city}` : ''}.`)
  if (!wanted.length) return

  // 1. Work out each mosque's PIN code.
  const cache = loadCache()
  const resolved = []
  for (const mosque of wanted) {
    let pin = pinFromText(`${mosque.address} ${mosque.area}`)
    let source = pin ? 'address' : ''
    if (!pin) {
      const key = `${Number(mosque.lat).toFixed(5)},${Number(mosque.lng).toFixed(5)}`
      if (cache[key] === undefined) {
        try {
          cache[key] = await geocodePin(mosque.lat, mosque.lng, args.geocode)
          saveCache(cache)
        } catch (err) {
          console.warn(`  Could not look up ${mosque.name}: ${err.message}`)
          cache[key] = null
        }
      }
      if (cache[key]) {
        pin = cache[key]
        source = 'location'
      }
    }
    resolved.push({ mosque, pin, source })
  }

  // 2. A mosque with no PIN takes the PIN of the nearest mosque in the same city that has one.
  for (const item of resolved) {
    if (item.pin) continue
    let best = null
    for (const other of resolved) {
      if (!other.pin || other.source === 'nearest' || other.mosque.city !== item.mosque.city) continue
      const km = distanceKm(item.mosque, other.mosque)
      if (km <= NEAREST_MAX_KM && (!best || km < best.km)) best = { km, pin: other.pin }
    }
    if (best) {
      item.pin = best.pin
      item.source = `nearest mosque (${best.km.toFixed(1)} km)`
    }
  }

  const missing = resolved.filter((r) => !r.pin)
  const ready = resolved.filter((r) => r.pin)

  // 3. Hand out serials, starting after the highest serial already used in that PIN code.
  const nextSerial = new Map()
  const serialFor = (pin) => {
    if (!nextSerial.has(pin)) {
      let max = 0
      for (const login of takenLogins) {
        if (login.startsWith(`${LOGIN_PREFIX}${pin}`) && login.length === 10) max = Math.max(max, Number(login.slice(7)))
      }
      nextSerial.set(pin, max + 1)
    }
    const serial = nextSerial.get(pin)
    nextSerial.set(pin, serial + 1)
    return serial
  }

  const plan = []
  const tooMany = []
  for (const item of ready) {
    let serial = serialFor(item.pin)
    let id = `${LOGIN_PREFIX}${item.pin}${String(serial).padStart(3, '0')}`
    while (serial <= MAX_SERIAL && takenLogins.has(id)) {
      serial = serialFor(item.pin)
      id = `${LOGIN_PREFIX}${item.pin}${String(serial).padStart(3, '0')}`
    }
    if (serial > MAX_SERIAL) {
      tooMany.push(item)
      continue
    }
    takenLogins.add(id)
    plan.push({ ...item, loginId: id })
  }

  console.log('')
  for (const p of plan.slice(0, 15)) {
    console.log(`  ${p.loginId}  ${p.mosque.name}  [${p.pin}, from ${p.source}]`)
  }
  if (plan.length > 15) console.log(`  ... and ${plan.length - 15} more`)
  if (missing.length) {
    console.log(`\n${missing.length} mosque(s) skipped, no PIN code could be found:`)
    for (const r of missing) console.log(`  ${r.mosque.name} (${r.mosque.city}, ${r.mosque.lat}, ${r.mosque.lng})`)
  }
  if (tooMany.length) console.log(`\n${tooMany.length} mosque(s) skipped, more than ${MAX_SERIAL} mosques in one PIN code.`)

  if (!args.apply) {
    console.log(`\nPreview only. ${plan.length} login(s) would be created. Add --apply to create them.`)
    return
  }
  if (!plan.length) return

  // 4. Create the accounts and write the credentials file.
  const outFile =
    args.out ||
    path.join(__dirname, '../private', `mosque-logins-${new Date().toISOString().slice(0, 10)}.csv`)
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  const rows = [['city', 'mosque', 'area', 'login_id', 'password', 'pincode', 'pincode_source']]
  let created = 0

  for (const p of plan) {
    const password = newPassword()
    const hash = await bcrypt.hash(password, 10)
    try {
      await withClient(async (client) => {
        await client.query('BEGIN')
        try {
          const userId = randomUUID()
          await client.query(
            `INSERT INTO users (id, email, password_hash, full_name, mobile, role)
             VALUES ($1, $2, $3, $4, $5, 'mosque_manager')`,
            [userId, `mosque_${p.loginId}@app.praynow.local`, hash, `${p.mosque.name} (mosque login)`.slice(0, 255), p.loginId],
          )
          await client.query(`INSERT INTO mosque_assignments (user_id, mosque_id) VALUES ($1, $2)`, [userId, p.mosque.id])
          await client.query('COMMIT')
        } catch (err) {
          await client.query('ROLLBACK')
          throw err
        }
      })
      rows.push([p.mosque.city, p.mosque.name, p.mosque.area, p.loginId, password, p.pin, p.source])
      created += 1
    } catch (err) {
      console.warn(`  Failed for ${p.mosque.name}: ${formatDbError ? formatDbError(err) : err.message}`)
    }
  }

  fs.writeFileSync(outFile, `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`)
  console.log(`\nCreated ${created} login(s). Credentials written to:\n  ${outFile}`)
  console.log('This file holds passwords. Keep it private and do not commit it.')
}

main()
  .catch((err) => {
    console.error(err.message || err)
    process.exitCode = 1
  })
  .finally(() => closePool())
