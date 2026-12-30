import type { RamadanDates } from '@/src/services/eid'
import { daysUntil, gregorianOf, hijriOf, monthLength, startOfDay, type HijriDate } from '@/src/utils/hijriCalendar'

/**
 * When Ramadan is, for the whole app: the strip on Home, the alerts and the Ramadan page.
 * The dates come from the server, where the app owner confirms them. Without them the app expects each month
 * a day after the Makkah calendar, as is usual in India.
 */
let known: RamadanDates | null = null

export function setRamadanDates(dates: RamadanDates | null) {
  known = dates
}

/** "2027-03-10" as that day on this phone. */
export function dayOf(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function plusDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/** `last` is the 30th day until Eid is confirmed, so that nobody's last fast is missed. */
export type RamadanSpan = { start: Date; last: Date; confirmed: boolean; endKnown: boolean }

function knownSpan(): RamadanSpan | null {
  if (!known) return null
  const start = dayOf(known.date)
  return {
    start,
    last: known.eidConfirmed ? plusDays(dayOf(known.eid), -1) : plusDays(start, 29),
    confirmed: known.confirmed,
    endKnown: known.eidConfirmed,
  }
}

function expectedSpan(year: number): RamadanSpan {
  const start = plusDays(gregorianOf({ year, month: 9, day: 1 }), 1)
  return { start, last: plusDays(start, 29), confirmed: false, endKnown: false }
}

/** The Ramadan running on this day, or the next one. */
export function ramadanFrom(date = new Date()): RamadanSpan {
  const saved = knownSpan()
  const day = startOfDay(date)
  if (saved && saved.last >= day && daysUntil(saved.start, day) < 340) return saved
  const { year } = hijriOf(day)
  // Right after the known one ends, the same year's expected days could still seem to be running.
  const next = [year - 1, year, year + 1, year + 2]
    .map(expectedSpan)
    .find((span) => span.last >= day && !(saved && Math.abs(daysUntil(span.start, saved.start)) < 40))
  return next ?? expectedSpan(year + 1)
}

/** Day of Ramadan (1-30) for the date, or 0 outside Ramadan. */
export function ramadanDayOf(date: Date): number {
  const span = ramadanFrom(date)
  const day = daysUntil(date, span.start) + 1
  return day >= 1 && date < plusDays(span.last, 1) ? day : 0
}

/** Eid al-Fitr, Eid al-Adha and the three days after it, when no one fasts. */
export function isNoFastDay(date: Date): boolean {
  if (!ramadanDayOf(date) && ramadanDayOf(plusDays(date, -1))) return true
  const { month, day } = hijriOf(plusDays(date, -1))
  return month === 12 && day >= 10 && day <= 13
}

/** The Hijri date for today's heading, kept in step with the days of Ramadan around it. */
export function localHijri(date: Date): HijriDate {
  const day = ramadanDayOf(date)
  const makkah = hijriOf(date)
  if (day) return { year: hijriOf(ramadanFrom(date).start).year, month: 9, day }
  // Makkah has begun Ramadan and India has not: still the last of Sha'ban.
  if (makkah.month === 9 && makkah.day <= 3) return { year: makkah.year, month: 8, day: Math.min(30, monthLength(makkah.year, 8) + makkah.day) }
  // The first days after Ramadan count from Eid.
  if (makkah.month === 10) {
    for (let back = 1; back <= 30; back++) {
      if (ramadanDayOf(plusDays(date, -back))) return { year: makkah.year, month: 10, day: back }
    }
  }
  return makkah
}
