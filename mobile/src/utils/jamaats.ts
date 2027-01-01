import type { Mosque, PrayerName, TravelMode } from '@/src/types'
import { getJumaSessions } from '@/src/utils/jumaTimings'
import { parseTime, type LivePrayerInfo } from '@/src/utils/prayerSchedule'

export type ReachMode = Extract<TravelMode, 'walking' | 'driving'> | 'bike'
export const REACH_MODES: ReachMode[] = ['walking', 'bike', 'driving']

/** A car needs time to park. Slow on purpose: arriving early is fine. */
const PACE: Record<ReachMode, { kmh: number; extra: number }> = {
  walking: { kmh: 4.8, extra: 0 },
  bike: { kmh: 22, extra: 1 },
  driving: { kmh: 22, extra: 3 },
}
/** Minutes to park, make wudu and settle. The same as in the mosque reminders. */
const SETTLE_MIN = 5
/** A mosque counts as near when it takes no longer than this. */
const NEAR_MIN = 30
/** Shown from this long before the first jamaat nearby. */
const SHOW_BEFORE_MIN = 45

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

export function travelMinutes(km: number, mode: ReachMode): number {
  const { kmh, extra } = PACE[mode]
  return Math.max(1, Math.ceil((km / kmh) * 60) + extra)
}

/** Minutes from midnight for "4:30 PM"; null when the mosque has not set a time. */
export function minutesOf(clock: string | undefined): number | null {
  const m = String(clock ?? '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  return m ? (Number(m[1]) % 12) * 60 + Number(m[2]) + (m[3].toUpperCase() === 'PM' ? 720 : 0) : null
}

export type Jamaat = {
  mosque: Mosque
  /** The clock shown to people, and the same in minutes from midnight. */
  time: string
  at: number
  travel: number
  /** When to set off. For Juma that is in time for the khutba, when the mosque gives one. */
  leaveAt: number
  /** `soon`: there is time. `now`: leave at once. `missed`: the jamaat starts before one could get there. */
  state: 'soon' | 'now' | 'missed'
  /** Minutes until `leaveAt`, 0 when it is time. */
  left: number
}

export type JamaatList = { prayer: PrayerName; juma: boolean; list: Jamaat[] }

/** The clocks of one prayer at a mosque: one, or each sitting on a Friday. */
function clocksOf(mosque: Mosque, prayer: PrayerName, friday: boolean) {
  const venue = mosque.venueType
  if (venue === 'taraweeh_only' || (venue === 'juma_only' && !(friday && prayer === 'Dhuhr'))) return []
  const found: { time: string; at: number; from: number }[] = []
  const add = (time: string | undefined, khutba?: string) => {
    const at = minutesOf(time)
    if (at === null || !time) return
    const talk = minutesOf(khutba)
    found.push({ time, at, from: talk !== null && talk < at && at - talk <= 60 ? talk : at })
  }
  if (friday && prayer === 'Dhuhr') for (const session of getJumaSessions(mosque.jumaTimings)) add(session.namaz, session.khutba)
  else add(mosque.timings?.[prayer]?.jamat)
  return found.sort((a, b) => a.at - b.at)
}

const reachMinutes = (mosque: Mosque, mode: ReachMode) => travelMinutes((mode === 'walking' ? mosque.walkKm : mosque.driveKm) ?? mosque.distance, mode)

function jamaatAt(mosque: Mosque, prayer: PrayerName, mode: ReachMode, minute: number, friday: boolean, limit = NEAR_MIN): Jamaat | null {
  const travel = reachMinutes(mosque, mode)
  if (travel > limit) return null
  const clocks = clocksOf(mosque, prayer, friday)
  if (!clocks.length) return null
  // The next sitting that can still be reached, else the last one.
  const clock = clocks.find(({ at }) => minute + travel <= at) ?? clocks[clocks.length - 1]
  const leaveAt = clock.from - travel - SETTLE_MIN
  const state = minute + travel > clock.at ? 'missed' : minute >= leaveAt ? 'now' : 'soon'
  return { mosque, time: clock.time, at: clock.at, travel, leaveAt, state, left: Math.max(0, leaveAt - minute) }
}

/**
 * The prayer whose jamaats people can go to now: from 45 minutes before the first one nearby until the last
 * one starts. `next` looks ahead to the first one still to come today, for the page itself. Null when there is none.
 */
export function jamaatsNow(mosques: Mosque[], mode: ReachMode, now: Date, next = false): JamaatList | null {
  const minute = now.getHours() * 60 + now.getMinutes()
  const friday = now.getDay() === 5
  let shown: JamaatList | null = null
  for (const prayer of PRAYERS) {
    const list = mosques.flatMap((mosque) => jamaatAt(mosque, prayer, mode, minute, friday) ?? [])
    if (!list.length) continue
    const first = Math.min(...list.map(({ mosque, at }) => clocksOf(mosque, prayer, friday)[0]?.at ?? at))
    const last = Math.max(...list.map(({ at }) => at))
    if (minute >= last || (minute < first - SHOW_BEFORE_MIN && !(next && !shown))) continue
    const found = { prayer, juma: friday && prayer === 'Dhuhr', list }
    // Two prayers can overlap when one mosque is very late. The later one wins once the earlier can't be reached.
    if (!shown || !shown.list.some((row) => row.state !== 'missed')) shown = found
  }
  if (!shown) return null
  shown.list.sort(
    (a, b) =>
      Number(a.state === 'missed') - Number(b.state === 'missed') || a.at - b.at || a.mosque.distance - b.mosque.distance,
  )
  return shown
}

/** Those still in reach, nearest first, for the card on Home. */
export function reachable({ list }: JamaatList): Jamaat[] {
  return list.filter((row) => row.state !== 'missed').sort((a, b) => a.travel - b.travel || a.mosque.distance - b.mosque.distance || a.at - b.at)
}

/** Someone who comes a little late still hears which jamaat is on. */
const JUST_BEGAN_MIN = 10

/** The next jamaat at one mosque, or the one that has just begun: then `left` is below 0. After the last one, tomorrow's first. */
export function nextJamaat(mosque: Mosque, now: Date) {
  const minute = now.getHours() * 60 + now.getMinutes()
  const daily = (friday: boolean) =>
    PRAYERS.flatMap((prayer) => clocksOf(mosque, prayer, friday).map(({ time, at }) => ({ prayer, juma: friday && prayer === 'Dhuhr', time, at })))
  const today = daily(now.getDay() === 5).find(({ at }) => at >= minute - JUST_BEGAN_MIN)
  if (today) return { ...today, left: today.at - minute, tomorrow: false }
  const first = daily(now.getDay() === 4)[0]
  return first ? { ...first, left: first.at + 1440 - minute, tomorrow: true } : null
}

const DAY_MIN = 1440

/** `gone` is how many minutes ago the jamaat began; null when it has not. */
export type OpeningRow = { mosque: Mosque; jamaat: (Jamaat & { gone: number | null }) | null }
export type OpeningList = { prayer: PrayerName; juma: boolean; rows: OpeningRow[] }

/** Whether this prayer is held here at all, also when its time is not known. */
function holds({ venueType }: Mosque, prayer: PrayerName, friday: boolean) {
  return venueType !== 'taraweeh_only' && (venueType !== 'juma_only' || (friday && prayer === 'Dhuhr'))
}

/**
 * Every mosque nearby for the window when the app opens, nearest first; `jamaat` is null when its time is not known.
 * For the prayer of now while one can still be reached, else for the next one. `over` tells why the prayer of now is
 * left out: every jamaat nearby has begun, or the others are too far to reach in time.
 * For Juma people go farther, so the mosques `forJuma` picks are listed however far they are.
 */
export function openingJamaats(
  mosques: Mosque[],
  mode: ReachMode,
  now: Date,
  { current, next, inTuluAftab }: LivePrayerInfo,
  forJuma: (mosque: Mosque) => boolean = () => false,
): { now: { prayer: PrayerName; juma: boolean } | null; over: 'passed' | 'far' | null; shown: OpeningList | null } {
  const clock = now.getHours() * 60 + now.getMinutes()
  /** `minute` is counted from the midnight before that prayer's day, so it can be below 0 or above a day. */
  const nearest = (prayer: PrayerName, minute: number): OpeningList => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + Math.round((clock - minute) / DAY_MIN))
    const friday = day.getDay() === 5
    const juma = friday && prayer === 'Dhuhr'
    const rows = mosques
      .filter((mosque) => holds(mosque, prayer, friday) && (reachMinutes(mosque, mode) <= NEAR_MIN || (juma && forJuma(mosque))))
      .map((mosque): OpeningRow => {
        const row = jamaatAt(mosque, prayer, mode, minute, friday, Infinity)
        return { mosque, jamaat: row && { ...row, gone: row.at <= minute ? minute - row.at : null } }
      })
      .sort((a, b) => a.mosque.distance - b.mosque.distance)
    return { prayer, juma, rows }
  }

  let over: 'passed' | 'far' | null = null
  let prayerNow: { prayer: PrayerName; juma: boolean } | null = null
  // During sunrise Fajr is over, although it is still given as the prayer of now.
  if (current && !inTuluAftab) {
    // After midnight, Isha belongs to the evening before.
    const list = nearest(current.name, clock < parseTime(current.start) ? clock + DAY_MIN : clock)
    prayerNow = { prayer: list.prayer, juma: list.juma }
    const known = list.rows.flatMap(({ jamaat }) => jamaat ?? [])
    // With no time known at all, nobody can say that the jamaats are over.
    if (list.rows.length && (!known.length || known.some((row) => row.state !== 'missed'))) return { now: prayerNow, over, shown: list }
    if (known.length) over = known.every((row) => row.gone !== null) ? 'passed' : 'far'
  }
  const list = nearest(next.name, parseTime(next.start) < clock ? clock - DAY_MIN : clock)
  return { now: prayerNow, over, shown: list.rows.length ? list : null }
}

/** The namaz whose time began last, and its day: the one to mark as prayed, also just after its time is over. */
export function lastNamaz(now: Date, { current, next, inTuluAftab }: LivePrayerInfo): { prayer: PrayerName; day: Date; juma: boolean } {
  const clock = now.getHours() * 60 + now.getMinutes()
  const on = current && !inTuluAftab ? current : null
  const prayer = on ? on.name : PRAYERS[(PRAYERS.indexOf(next.name) + PRAYERS.length - 1) % PRAYERS.length]
  // After midnight, Isha belongs to the evening before.
  const before = on ? clock < parseTime(on.start) : next.name === 'Fajr' && clock < parseTime(next.start)
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (before ? 1 : 0))
  return { prayer, day, juma: prayer === 'Dhuhr' && day.getDay() === 5 }
}

/** Today at this many minutes from midnight. */
export function todayAt(minute: number, now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, minute)
}
