/**
 * Maghrib for mosques that set it as "minutes after sunset" instead of a clock time.
 * The time is worked out for today on each read, so it follows the sunset through the year.
 */
import { getCityDay, normalizeCityName } from './cityPrayerDays.js'
import { guessUtcOffsetHours, sunMinutes } from './sunCalc.js'

/** The flat seed calendar says 6:45 PM every day, so it is not a real sunset. */
const SEED_SUNSET = '6:45 PM'
const SEED_SUNRISE = '5:45 AM'
/** Minutes from Maghrib azan to jamat, when the mosque has not saved a jamat time. */
const JAMAT_AFTER_AZAN = 3

function toMinutes(clock) {
  const match = String(clock || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!match) return null
  return (Number(match[1]) % 12) * 60 + Number(match[2]) + (match[3].toUpperCase() === 'PM' ? 720 : 0)
}

function toClock(total) {
  const m = ((Math.round(total) % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

function place(mosque) {
  const lat = Number(mosque.lat)
  const lng = Number(mosque.lng)
  const known = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)
  return known ? { lat, lng } : null
}

/** Today's date where the mosque is. The server's own clock may be in another time zone. */
function localDate(spot, now) {
  const hours = spot ? guessUtcOffsetHours(spot.lat, spot.lng) : 5.5
  return new Date(now.getTime() + hours * 3600000).toISOString().slice(0, 10)
}

/** Sunset in minutes: the city calendar the app shows, or the sun's position when that is missing. */
async function sunsetFor(client, mosque, ymd, spot, seen) {
  const key = `${normalizeCityName(mosque.city)}|${ymd}`
  if (!seen.has(key)) {
    const day = await getCityDay(client, mosque.city, ymd)
    const seed = day?.maghrib_start === SEED_SUNSET && day?.sunrise === SEED_SUNRISE
    seen.set(key, day && !seed ? toMinutes(day.maghrib_start) : null)
  }
  const fromCity = seen.get(key)
  if (fromCity != null) return fromCity
  return spot ? sunMinutes({ ...spot, ymd })?.maghrib ?? null : null
}

/** Adds `maghribToday` {azan, jamat} to each mosque that follows sunset. Saved times stay as they are. */
export async function addMaghribToday(client, mosques, now = new Date()) {
  const seen = new Map()
  for (const mosque of mosques) {
    if (mosque?.maghribOffsetMinutes == null) continue
    const spot = place(mosque)
    const sunset = await sunsetFor(client, mosque, localDate(spot, now), spot, seen)
    if (sunset == null) continue
    const azan = Math.round(sunset) + mosque.maghribOffsetMinutes
    // A saved jamat time is used only while it is after the azan.
    const saved = toMinutes(mosque.timings?.Maghrib?.jamat)
    mosque.maghribToday = { azan: toClock(azan), jamat: toClock(saved != null && saved > azan ? saved : azan + JAMAT_AFTER_AZAN) }
  }
  return mosques
}

/** For people using the app: puts today's Maghrib into the prayer times. Not for edit forms. */
export function showMaghribToday(mosque) {
  if (!mosque?.maghribToday) return mosque
  const { azan, jamat } = mosque.maghribToday
  const timings = { ...mosque.timings, Maghrib: { ...mosque.timings.Maghrib, start: azan, azan, jamat } }
  return { ...mosque, timings }
}
