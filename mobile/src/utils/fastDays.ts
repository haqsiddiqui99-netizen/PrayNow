import { sunShift } from '@/src/utils/haramainTimes'
import { hijriOf, ramadanDayOf } from '@/src/utils/hijriCalendar'

export type FastAlert = 'sehri' | 'iftar'

/** The days someone fasts outside Ramadan. With nothing chosen, alerts ring in Ramadan only. */
export type FastDays = {
  every: boolean
  /** 0 is Sunday. */
  weekdays: number[]
}

export const RAMADAN_ONLY: FastDays = { every: false, weekdays: [] }

/** Both Eids and the three days after Eid al-Adha, when no one fasts. */
const isNoFastDay = (month: number, day: number) =>
  (month === 10 && day === 1) || (month === 12 && day >= 10 && day <= 13)

/** Every day of Ramadan is a fast, whatever was chosen. */
export function isFastDay(date: Date, days: FastDays): boolean {
  if (ramadanDayOf(date)) return true
  const { month, day } = hijriOf(date)
  if (isNoFastDay(month, day)) return false
  return days.every || days.weekdays.includes(date.getDay())
}

export type FastMoment = { which: FastAlert; at: Date; /** When sehri ends, or iftar. */ time: Date }

/**
 * The alerts to come on fasting days, soonest first. `today` holds today's sehri end and iftar in minutes
 * from midnight; later days move with the sun, so an alert stays right even if the app isn't opened for weeks.
 */
export function planFastAlerts({
  now,
  span,
  place,
  today,
  leads,
  on,
  days,
}: {
  now: Date
  span: number
  place: { lat: number; lng: number }
  today: Record<FastAlert, number>
  /** Minutes before, one alert for each. */
  leads: Record<FastAlert, readonly number[]>
  on: readonly FastAlert[]
  days: FastDays
}): FastMoment[] {
  const plan: FastMoment[] = []
  // Tomorrow's sehri alert can ring tonight, so the last day is one past the span.
  for (let i = 0; i <= span; i++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
    if (!isFastDay(date, days)) continue
    for (const which of on) {
      const first = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, today[which]).getTime()
      const time = first + sunShift(place, now, i, which === 'sehri' ? 'fajr' : 'sunset')
      for (const lead of leads[which]) {
        const at = time - lead * 60_000
        if (at > now.getTime()) plan.push({ which, at: new Date(at), time: new Date(time) })
      }
    }
  }
  return plan.sort((a, b) => a.at.getTime() - b.at.getTime())
}
