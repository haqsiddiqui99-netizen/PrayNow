/**
 * Make sure a city has real per-day prayer windows for the year.
 * Prefer Aladhan; if that is unreachable, build the year offline with sunCalc.
 * New catalog cities (or mosque cities with lat/lng) get calendars on first use.
 */
import { catalogEntry, listCatalogCities } from '../data/cityCatalog.js'
import { generateYearFromAladhan, resolveCityCoords } from './aladhanCityDays.js'
import {
  countCityDays,
  formatDateYmd,
  getCityDay,
  normalizeCityName,
  normalizeDayInput,
  upsertCityDays,
} from './cityPrayerDays.js'
import { getPool, withClient } from '../db/pool.js'
import { sunMinutes } from './sunCalc.js'

const MIN_YEAR_DAYS = 300
/** Seed / "defaults" calendars copy Maghrib 6:45 PM every day — treat those as missing. */
const STATIC_MAGHRIB = '6:45 PM'
const STATIC_SUNRISE = '5:45 AM'
/** In-flight ensures so concurrent home-screen hits do not double-fetch Aladhan. */
const inFlight = new Map()

function ymdOffset(ymd, deltaDays) {
  const [y, m, d] = ymd.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return next.toISOString().slice(0, 10)
}

function minutesToParts(total) {
  const m = ((Math.round(total) % (24 * 60)) + 24 * 60) % (24 * 60)
  return { h: Math.floor(m / 60), min: m % 60 }
}

function to12(total) {
  const { h, min } = minutesToParts(total)
  const period = h >= 12 ? 'PM' : 'AM'
  let hour = h % 12
  if (hour === 0) hour = 12
  return `${hour}:${String(min).padStart(2, '0')} ${period}`
}

function addMinutesParts(total, delta) {
  return to12(total + delta)
}

/** One calendar day from NOAA / Karachi angles — no network. */
export function buildDayFromSunCalc({ city, lat, lng, ymd }) {
  const today = sunMinutes({ lat, lng, ymd })
  const tomorrow = sunMinutes({ lat, lng, ymd: ymdOffset(ymd, 1) })
  if (!today || !tomorrow) {
    throw new Error(`Could not calculate sun times for ${city} on ${ymd}`)
  }
  return normalizeDayInput(
    {
      city,
      date: ymd,
      fajr_start: to12(today.fajr),
      fajr_end: to12(today.sunrise),
      dhuhr_start: to12(today.dhuhr),
      dhuhr_end: to12(today.asr),
      asr_start: to12(today.asr),
      asr_end: to12(today.maghrib),
      maghrib_start: to12(today.maghrib),
      maghrib_end: to12(today.isha),
      isha_start: to12(today.isha),
      isha_end: to12(tomorrow.fajr),
      sunrise: to12(today.sunrise),
      fajr_namaz_end: addMinutesParts(today.sunrise, -10),
      zawal_start: addMinutesParts(today.dhuhr, -25),
      zawal_end: addMinutesParts(today.dhuhr, -5),
      tahajjud_start: '12:30 AM',
      tahajjud_end: addMinutesParts(today.fajr, -20),
      sehri_start: addMinutesParts(today.fajr, -90),
      sehri_end: to12(today.fajr),
    },
    city,
  )
}

export async function generateYearFromSunCalc(client, year, cityOverride, coordsOverride, { keepManual = false } = {}) {
  const { rows: settingsRows } = await client.query(`SELECT * FROM city_settings WHERE id = 1`)
  const settings = settingsRows[0] || {}
  const requested = normalizeCityName(cityOverride || settings.city || 'Delhi')
  const coords =
    coordsOverride ||
    resolveCityCoords(requested, {
      city: settings.city,
      lat: settings.lat,
      lng: settings.lng,
    })
  const meta = catalogEntry(requested)
  const lat = Number(coordsOverride?.lat ?? meta?.lat ?? coords.lat)
  const lng = Number(coordsOverride?.lng ?? meta?.lng ?? coords.lng)
  const city = meta?.name || coords.city || requested
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new Error(`No coordinates for city "${city}"`)
  }

  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const total = leap ? 366 : 365
  const days = []
  for (let i = 0; i < total; i += 1) {
    const d = new Date(Date.UTC(year, 0, 1 + i))
    const ymd = d.toISOString().slice(0, 10)
    days.push(buildDayFromSunCalc({ city, lat, lng, ymd }))
  }
  const upserted = await upsertCityDays(client, days, { keepManual })
  return { city, year, upserted, source: 'calculated', lat, lng }
}

async function resolveCoordsForCity(client, cityName) {
  const requested = normalizeCityName(cityName)
  const meta = catalogEntry(requested)
  if (meta?.lat != null && meta?.lng != null) {
    return { city: meta.name, lat: meta.lat, lng: meta.lng, source: 'catalog' }
  }

  const { rows: mosqueRows } = await client.query(
    `SELECT AVG(lat)::float AS lat, AVG(lng)::float AS lng
     FROM mosques
     WHERE is_active = TRUE AND lower(city) = lower($1)`,
    [requested],
  )
  const mLat = Number(mosqueRows[0]?.lat)
  const mLng = Number(mosqueRows[0]?.lng)
  if (Number.isFinite(mLat) && Number.isFinite(mLng)) {
    return { city: requested, lat: mLat, lng: mLng, source: 'mosques' }
  }

  const { rows: settingsRows } = await client.query(`SELECT * FROM city_settings WHERE id = 1`)
  const settings = settingsRows[0] || {}
  return resolveCityCoords(requested, {
    city: settings.city,
    lat: settings.lat,
    lng: settings.lng,
  })
}

/** True when the stored year is the flat seed (same Maghrib year-round) or still on 6:45 PM defaults. */
async function calendarNeedsRefresh(client, city, year) {
  const existing = await countCityDays(client, city, year)
  if (existing < MIN_YEAR_DAYS) return true
  const winter = await getCityDay(client, city, `${year}-12-15`)
  const summer = await getCityDay(client, city, `${year}-06-15`)
  if (!winter || !summer) return true
  // Days the owner entered are right as they are, however alike they look.
  if (winter.is_manual || summer.is_manual) return false
  if (winter.maghrib_start === STATIC_MAGHRIB && winter.sunrise === STATIC_SUNRISE) return true
  if (winter.maghrib_start === summer.maghrib_start) return true
  return false
}

/**
 * Fill the year when missing or still on flat seed defaults.
 * Tries Aladhan first, then offline sunCalc so office proxies cannot strand a city on 6:45 PM.
 */
export async function ensureCityYear(client, cityName, year = new Date().getFullYear()) {
  const city = normalizeCityName(cityName)
  const y = Number(year) || new Date().getFullYear()
  const key = `${city}:${y}`
  if (inFlight.has(key)) return inFlight.get(key)

  const run = (async () => {
    if (!(await calendarNeedsRefresh(client, city, y))) {
      return { city, year: y, upserted: 0, skipped: true, yearDaysLoaded: await countCityDays(client, city, y) }
    }

    const coords = await resolveCoordsForCity(client, city)
    try {
      const result = await generateYearFromAladhan(client, y, city, { keepManual: true })
      return { ...result, yearDaysLoaded: await countCityDays(client, city, y) }
    } catch (err) {
      console.warn(
        `Aladhan year for ${city} ${y} failed (${err instanceof Error ? err.message : err}); using offline sunCalc`,
      )
      const result = await generateYearFromSunCalc(client, y, city, coords, { keepManual: true })
      return { ...result, yearDaysLoaded: await countCityDays(client, city, y) }
    }
  })().finally(() => {
    inFlight.delete(key)
  })

  inFlight.set(key, run)
  return run
}

/**
 * Guarantee today's row exists (fast), then top up the rest of the year in the background.
 */
export async function ensureCityDay(client, cityName, dateYmd) {
  const city = normalizeCityName(cityName)
  const ymd = String(dateYmd || formatDateYmd(new Date())).slice(0, 10)
  const year = Number(ymd.slice(0, 4)) || new Date().getFullYear()

  let row = await getCityDay(client, city, ymd)
  if (row?.is_manual) {
    fillYear(city, year)
    return row
  }
  const rowLooksStatic = row && row.maghrib_start === STATIC_MAGHRIB && row.sunrise === STATIC_SUNRISE
  // Fast path: real day already stored and the year is not a flat seed calendar.
  if (row && !rowLooksStatic && !(await calendarNeedsRefresh(client, city, year))) {
    return row
  }

  const coords = await resolveCoordsForCity(client, city)
  const day = buildDayFromSunCalc({
    city: coords.city || city,
    lat: coords.lat,
    lng: coords.lng,
    ymd,
  })
  await upsertCityDays(client, [day], { keepManual: true })
  row = await getCityDay(client, city, ymd)
  fillYear(city, year)

  return row
}

/** Tops up the rest of the year without making the request wait. It has its own connection: the request's is soon given back. */
function fillYear(city, year) {
  void withClient((client) => ensureCityYear(client, city, year)).catch((err) => {
    console.warn(`Background prayer year for ${city} ${year} failed:`, err instanceof Error ? err.message : err)
  })
}

/** Warm calendars for every Tier-1 catalog city (and next year near December). */
export async function ensureAllCatalogCityYears(year = new Date().getFullYear()) {
  const pool = getPool()
  const cities = listCatalogCities()
  const years = [year]
  const month = new Date().getMonth()
  if (month >= 10) years.push(year + 1)

  const results = []
  for (const c of cities) {
    for (const y of years) {
      const client = await pool.connect()
      try {
        await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
        results.push(await ensureCityYear(client, c.name, y))
      } catch (err) {
        console.warn(`ensure ${c.name} ${y}:`, err instanceof Error ? err.message : err)
        results.push({ city: c.name, year: y, error: String(err) })
      } finally {
        client.release()
      }
    }
  }
  return results
}

