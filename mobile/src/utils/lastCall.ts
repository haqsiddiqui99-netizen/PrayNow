import type { CityPrayerConfig } from '@/src/config/cityPrayerConfig'
import { countDone, dateKey, isPrayed, TRACKED_PRAYERS, type TrackerStore } from '@/src/services/prayerTracker'
import type { PrayerName } from '@/src/types'
import { parseTime } from '@/src/utils/prayerSchedule'

/** "Did you pray Asr?", shortly before its time ends, for a prayer that is not marked as prayed. */

/** Minutes before the time ends. */
export const LEADS = [15, 30, 45]
/** Isha lasts until Fajr, and nobody should be woken for this. */
const ISHA_AT = 23 * 60
/** Where Isha begins late. */
const ISHA_AFTER = 60
export const AGAIN_MIN = 10
/** With less left than this, asking once more is no use. */
const AGAIN_LEAST = 4

export type LastCall = { id: string; prayer: PrayerName; juma: boolean; at: Date; end: string }
/** "Remind in 10 min", as it was asked for. */
export type Again = { id: string; at: number }

const onDay = (day: Date, minute: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minute)
const daysAfter = (day: Date, days: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + days)

const idOf = (prayer: PrayerName, day: Date) => `${dateKey(day)}.${prayer}`

/** The prayer and day of an alert; null when it is not one of these. */
export function readId(id: unknown): { prayer: PrayerName; day: Date } | null {
  const found = typeof id === 'string' ? /^(\d{4})-(\d\d)-(\d\d)\.(\w+)$/.exec(id) : null
  const prayer = TRACKED_PRAYERS.find((name) => name === found?.[4])
  return found && prayer ? { prayer, day: new Date(Number(found[1]), Number(found[2]) - 1, Number(found[3])) } : null
}

function windowOf(prayer: PrayerName, day: Date, config: CityPrayerConfig): { start: number; end: number; clock: string } | null {
  const slot = config.prayerSchedule.find(({ name }) => name === prayer)
  if (!slot) return null
  const clock = prayer === 'Fajr' ? config.fajrNamazEnd : slot.end
  const start = parseTime(slot.start)
  const end = parseTime(clock)
  return Number.isNaN(start + end) ? null : { start, end: end <= start ? end + 24 * 60 : end, clock }
}

/** The reminders for the next `days` days, soonest first. */
export function planLastCalls(
  now: Date,
  config: CityPrayerConfig,
  { store, pause, lead, again, days }: { store: TrackerStore; pause: Pause; lead: number; again: Again | null; days: number },
): LastCall[] {
  const calls: LastCall[] = []
  const add = (prayer: PrayerName, day: Date, at: Date, end: string) => {
    if (at <= now || isPrayed(store, prayer, day) || pausedOn(pause, dateKey(day))) return
    calls.push({ id: idOf(prayer, day), prayer, juma: prayer === 'Dhuhr' && day.getDay() === 5, at, end })
  }
  for (let offset = 0; offset < days; offset += 1) {
    const day = daysAfter(now, offset)
    for (const prayer of TRACKED_PRAYERS) {
      const time = windowOf(prayer, day, config)
      if (!time) continue
      const at = prayer === 'Isha' ? Math.max(ISHA_AT, time.start + ISHA_AFTER) : time.end - lead
      if (at > time.start && at < time.end) add(prayer, day, onDay(day, at), time.clock)
    }
  }
  const asked = again && readId(again.id)
  const time = asked && windowOf(asked.prayer, asked.day, config)
  if (again && asked && time) add(asked.prayer, asked.day, new Date(again.at), time.clock)
  return calls.sort((a, b) => a.at.getTime() - b.at.getTime())
}

/** When to ask once more; null when the time is over or nearly over. */
export function askAgainAt(id: string, now: Date, config: CityPrayerConfig): Date | null {
  const asked = readId(id)
  const time = asked && windowOf(asked.prayer, asked.day, config)
  if (!asked || !time) return null
  const left = (onDay(asked.day, time.end).getTime() - now.getTime()) / 60_000
  if (left < AGAIN_LEAST) return null
  return new Date(now.getTime() + Math.min(AGAIN_MIN, left - 2) * 60_000)
}

/** Days without namaz, e.g. a woman's period: no reminders, and nothing of them counts as missed. Dates are keys like 2027-01-02. */
export type Pause = {
  ranges: { from: string; to: string }[]
  /** Ended early: the last day still doesn't count as missed, but the reminders are back. */
  ended: boolean
}
export const NO_PAUSE: Pause = { ranges: [], ended: false }

const within = ({ from, to }: { from: string; to: string }, key: string) => key >= from && key <= to
export const excusedOn = (pause: Pause, key: string) => pause.ranges.some((range) => within(range, key))
export function pausedOn(pause: Pause, key: string) {
  const last = pause.ranges[pause.ranges.length - 1]
  return Boolean(last) && !pause.ended && within(last, key)
}

export function startPause(pause: Pause, now: Date, days: number): Pause {
  const from = dateKey(now)
  return { ranges: [...pause.ranges.filter((range) => range.from !== from), { from, to: dateKey(daysAfter(now, days - 1)) }], ended: false }
}

export function endPause(pause: Pause, now: Date): Pause {
  const today = dateKey(now)
  const last = pause.ranges[pause.ranges.length - 1]
  if (!last) return pause
  const before = pause.ranges.slice(0, -1)
  // Ended on the day it began: it was a mistake.
  if (last.from === today) return { ranges: before, ended: true }
  return { ranges: [...before, { from: last.from, to: last.to < today ? last.to : today }], ended: true }
}

/**
 * The day to ask about before its unmarked prayers count as missed: today once Isha is marked, else yesterday.
 * Null for a day without a single mark, which never counts, and for one that was asked about already.
 */
export function dayToCheck(
  store: TrackerStore,
  pause: Pause,
  checked: string,
  last: { prayer: PrayerName; day: Date },
): { day: Date; today: boolean } | null {
  const today = last.prayer === 'Isha'
  if (today && !isPrayed(store, 'Isha', last.day)) return null
  const day = today ? last.day : daysAfter(last.day, -1)
  const key = dateKey(day)
  const done = countDone(store[key])
  if (checked >= key || excusedOn(pause, key) || done === 0 || done === TRACKED_PRAYERS.length) return null
  return { day, today }
}
