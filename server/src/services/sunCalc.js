/**
 * Offline sun times (NOAA solar equations). Used when the Aladhan lookup is unreachable.
 * Maghrib is sunset. Fajr uses the 18 degree twilight angle, the same as Karachi (Aladhan method 1).
 * Accurate to about a minute or two for the latitudes the app serves.
 */

const RAD = Math.PI / 180
const FAJR_ANGLE = 18
const ISHA_ANGLE = 18
/** Hanafi / Karachi (Aladhan method 1): shadow length = 2. */
const ASR_SHADOW = 2
const SUNSET_ZENITH = 90.833

function dayOfYear(year, month, day) {
  const start = Date.UTC(year, 0, 0)
  const now = Date.UTC(year, month - 1, day)
  return Math.round((now - start) / 86400000)
}

function solarTerms(year, month, day) {
  const n = dayOfYear(year, month, day)
  const g = ((2 * Math.PI) / 365) * (n - 1)
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g))
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g)
  return { eqTime, decl }
}

/** Hour angle in degrees for a given solar zenith, or null when the sun never reaches it. */
function hourAngle(latDeg, decl, zenithDeg) {
  const lat = latDeg * RAD
  const cosH = (Math.cos(zenithDeg * RAD) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl))
  if (cosH < -1 || cosH > 1) return null
  return Math.acos(cosH) / RAD
}

/** India runs on one clock. Elsewhere fall back to the longitude's nominal zone. */
export function guessUtcOffsetHours(lat, lng) {
  if (lat >= 6 && lat <= 36 && lng >= 68 && lng <= 98) return 5.5
  return Math.round(lng / 15)
}

/** Hour angle for Asr using the Hanafi shadow factor (Karachi / method 1). */
function asrHourAngle(latDeg, decl, shadowFactor) {
  const lat = latDeg * RAD
  const absDiff = Math.abs(lat - decl)
  const altitude = Math.atan(1 / (shadowFactor + Math.tan(absDiff)))
  const cosH =
    (Math.sin(altitude) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl))
  if (cosH < -1 || cosH > 1) return null
  return Math.acos(cosH) / RAD
}

/**
 * Minutes after local midnight for Fajr, sunrise, Dhuhr, Asr, Maghrib (sunset) and Isha.
 * Maghrib is astronomical sunset. Fajr / Isha use the 18° twilight angle (Karachi).
 */
export function sunMinutes({ lat, lng, ymd, utcOffsetHours }) {
  const [year, month, day] = ymd.split('-').map(Number)
  const { eqTime, decl } = solarTerms(year, month, day)
  const noonUtc = 720 - 4 * lng - eqTime
  const offset = (utcOffsetHours ?? guessUtcOffsetHours(lat, lng)) * 60
  const local = (minutes) => minutes + offset

  const rise = hourAngle(lat, decl, SUNSET_ZENITH)
  const fajr = hourAngle(lat, decl, 90 + FAJR_ANGLE)
  const isha = hourAngle(lat, decl, 90 + ISHA_ANGLE)
  const asr = asrHourAngle(lat, decl, ASR_SHADOW)
  if (rise == null || fajr == null || isha == null || asr == null) return null
  return {
    fajr: local(noonUtc - 4 * fajr),
    sunrise: local(noonUtc - 4 * rise),
    dhuhr: local(noonUtc),
    asr: local(noonUtc + 4 * asr),
    maghrib: local(noonUtc + 4 * rise),
    isha: local(noonUtc + 4 * isha),
  }
}
