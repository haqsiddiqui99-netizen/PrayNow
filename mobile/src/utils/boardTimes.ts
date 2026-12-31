import type { Mosque, PrayerName } from '@/src/types'
import { minutesOf } from '@/src/utils/jamaats'
import { getJumaSessions } from '@/src/utils/jumaTimings'
import { hasDailyPrayers } from '@/src/utils/venue'

export type BoardName = PrayerName | 'Juma'
/** Jamaat clocks from a mosque's board. Maghrib can be 'sunset'. */
export type BoardTimes = Partial<Record<BoardName, string>>
export const SUNSET = 'sunset'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
/** When a jamaat can be, in minutes from midnight. The same as in server/src/services/boardTimes.js. */
const WINDOWS: Record<BoardName, [number, number]> = {
  Fajr: [180, 480],
  Dhuhr: [720, 930],
  Asr: [840, 1110],
  Maghrib: [990, 1230],
  Isha: [1080, 1410],
  Juma: [720, 930],
}
const OLD_DAYS = 45
const DAY_MS = 24 * 60 * 60 * 1000

/** What this kind of place can have on its board. Several Juma sittings are left to its admins. */
export function boardNames(mosque: Mosque): BoardName[] {
  if (mosque.venueType === 'taraweeh_only') return []
  const juma: BoardName[] = getJumaSessions(mosque.jumaTimings).length === 1 ? ['Juma'] : []
  return hasDailyPrayers(mosque) ? [...PRAYERS, ...juma] : juma
}

/** The jamaat shown now, or '' when there is none. */
export function shownTime(mosque: Mosque, name: BoardName): string {
  if (name === 'Juma') return getJumaSessions(mosque.jumaTimings)[0].namaz
  if (name === 'Maghrib' && mosque.maghribOffsetMinutes != null) return SUNSET
  return mosque.timings?.[name]?.jamat || ''
}

/** Whether to ask visitors for this mosque's times: some are missing, or nobody checked them for a long time. */
export function needsBoardTimes(mosque: Mosque, now = Date.now()): boolean {
  // An older server cannot take them.
  if (mosque.timesFromVisitor === undefined) return false
  const names = boardNames(mosque)
  if (!names.length) return false
  // A missing Juma alone may only mean there is no Juma here.
  const needed = names.length === 1 ? names : names.filter((name) => name !== 'Juma')
  if (needed.some((name) => !shownTime(mosque, name))) return true
  const since = mosque.timesCheckedAt ?? mosque.timesWatchedFrom
  return Boolean(since) && now - new Date(since as string).getTime() > OLD_DAYS * DAY_MS
}

/** The first time that cannot be right: outside its part of the day, or not after the namaz before it. */
export function wrongTime(times: BoardTimes): BoardName | null {
  for (const name of Object.keys(WINDOWS) as BoardName[]) {
    const value = times[name]
    if (!value || value === SUNSET) continue
    const at = minutesOf(value)
    if (at === null || at < WINDOWS[name][0] || at > WINDOWS[name][1]) return name
  }
  let last = 0
  for (const name of PRAYERS) {
    const at = minutesOf(times[name])
    if (at === null) continue
    if (at <= last) return name
    last = at
  }
  return null
}
