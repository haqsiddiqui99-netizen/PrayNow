import { toHijri } from 'hijri-converter'

/**
 * Azan times for the two Haramain, worked out in the app by the Umm al-Qura rules that Saudi
 * Arabia follows. No server is needed, so alerts can be planned offline. Within a minute of the timetable.
 */

export type HaramainKey = 'makkah' | 'madinah'

export type HaramainPlace = {
  key: HaramainKey
  lat: number
  lng: number
  /** The Saudi broadcaster's official YouTube channel, live all day. */
  channelId: string
  url: string
}

export type HaramainAzan = {
  /** `Juma` on Fridays instead of Dhuhr. */
  prayer: 'Fajr' | 'Dhuhr' | 'Juma' | 'Asr' | 'Maghrib' | 'Isha'
  at: Date
}

export const HARAMAIN: readonly HaramainPlace[] = [
  {
    key: 'makkah',
    lat: 21.4225,
    lng: 39.8262,
    channelId: 'UCos52azQNBgW63_9uDJoPDA',
    url: 'https://www.youtube.com/@SaudiQuranTv/live',
  },
  {
    key: 'madinah',
    lat: 24.4672,
    lng: 39.6112,
    channelId: 'UCROKYPep-UuODNwyipe6JMw',
    url: 'https://www.youtube.com/@SaudiSunnahTv/live',
  },
]

/** How long a row says "now" after its azan begins. */
const AZAN_NOW_MS = 5 * 60_000

const DAY_MS = 86_400_000
/** Saudi Arabia is three hours ahead of UTC all year. */
const SAUDI_MS = 3 * 60 * 60_000

const RAD = Math.PI / 180
const sin = (deg: number) => Math.sin(deg * RAD)
const cos = (deg: number) => Math.cos(deg * RAD)

const FAJR_ANGLE = 18.5
const SUNSET_ANGLE = 0.833
const ISHA_AFTER_MAGHRIB = 90
const ISHA_AFTER_MAGHRIB_RAMADAN = 120

/** The sun's declination in degrees and the equation of time in minutes. */
function sunAt(ms: number) {
  const d = ms / DAY_MS + 2440587.5 - 2451545
  const g = 357.529 + 0.98560028 * d
  const q = 280.459 + 0.98564736 * d
  const l = q + 1.915 * sin(g) + 0.02 * sin(2 * g)
  const e = 23.439 - 0.00000036 * d
  const ascension = Math.atan2(cos(e) * sin(l), cos(l)) / RAD
  const drift = (((q - ascension + 180) % 360) + 360) % 360 - 180
  return { declination: Math.asin(sin(e) * sin(l)) / RAD, equation: drift * 4 }
}

/** When the sun is `altitude` degrees high on the day starting at `dayMs` (UTC). `side`: -1 morning, 0 noon, 1 afternoon. */
function sunMoment(place: { lat: number; lng: number }, dayMs: number, side: -1 | 0 | 1, altitudeFor: (declination: number) => number) {
  let ms = dayMs + DAY_MS / 2 - place.lng * 4 * 60_000
  // The sun moves a little through the day, so use its position at the time just found.
  for (let i = 0; i < 3; i++) {
    const { declination, equation } = sunAt(ms)
    const noon = dayMs + (720 - place.lng * 4 - equation) * 60_000
    if (side === 0) {
      ms = noon
      continue
    }
    const cosHour =
      (sin(altitudeFor(declination)) - sin(place.lat) * sin(declination)) / (cos(place.lat) * cos(declination))
    ms = noon + side * (Math.acos(cosHour) / RAD) * 4 * 60_000
  }
  return ms
}

const toMinute = (ms: number) => new Date(Math.round(ms / 60_000) * 60_000)

/** How many milliseconds later (or earlier) than exactly `days` × 24 hours that day's Fajr or sunset comes, plus those days. */
export function sunShift(place: { lat: number; lng: number }, from: Date, days: number, moment: 'fajr' | 'sunset'): number {
  const today = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())
  const side = moment === 'fajr' ? -1 : 1
  const altitude = () => (moment === 'fajr' ? -18 : -SUNSET_ANGLE)
  const shift = sunMoment(place, today + days * DAY_MS, side, altitude) - sunMoment(place, today, side, altitude)
  // Far north or south the sun may not reach that angle; keep the same clock time there.
  return Number.isFinite(shift) ? Math.round(shift / 60_000) * 60_000 : days * DAY_MS
}

/** The five azans of one Saudi day. `dayMs` is that date at 00:00 UTC. */
function azansOfDay(place: HaramainPlace, dayMs: number): HaramainAzan[] {
  const day = new Date(dayMs)
  const { hm } = toHijri(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate())
  const maghrib = sunMoment(place, dayMs, 1, () => -SUNSET_ANGLE)
  const asrAltitude = (declination: number) => Math.atan(1 / (1 + Math.tan(Math.abs(place.lat - declination) * RAD))) / RAD
  return [
    { prayer: 'Fajr', at: toMinute(sunMoment(place, dayMs, -1, () => -FAJR_ANGLE)) },
    { prayer: day.getUTCDay() === 5 ? 'Juma' : 'Dhuhr', at: toMinute(sunMoment(place, dayMs, 0, () => 0)) },
    { prayer: 'Asr', at: toMinute(sunMoment(place, dayMs, 1, asrAltitude)) },
    { prayer: 'Maghrib', at: toMinute(maghrib) },
    { prayer: 'Isha', at: toMinute(maghrib + (hm === 9 ? ISHA_AFTER_MAGHRIB_RAMADAN : ISHA_AFTER_MAGHRIB) * 60_000) },
  ]
}

/** Every azan of the Saudi day at `from` and the days after it. */
export function haramainAzans(place: HaramainPlace, from: Date, days: number): HaramainAzan[] {
  const today = Math.floor((from.getTime() + SAUDI_MS) / DAY_MS) * DAY_MS
  return Array.from({ length: days }, (_, i) => azansOfDay(place, today + i * DAY_MS)).flat()
}

/** The azan being called now, if any, and the next one. */
export function haramainStatus(place: HaramainPlace, now: Date): { current: HaramainAzan | null; next: HaramainAzan } {
  const azans = haramainAzans(place, now, 2)
  const since = (azan: HaramainAzan) => now.getTime() - azan.at.getTime()
  return {
    current: azans.find((azan) => since(azan) >= 0 && since(azan) < AZAN_NOW_MS) ?? null,
    next: azans.find((azan) => since(azan) < 0)!,
  }
}

/** Minutes from midnight on the clocks in Saudi Arabia. */
export function saudiMinutes(at: Date): number {
  return Math.floor((at.getTime() + SAUDI_MS) / 60_000) % 1440
}
