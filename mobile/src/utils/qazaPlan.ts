import type { CityPrayerConfig } from '@/src/config/cityPrayerConfig'
import { dateKey, QAZA_NAMES, type Excused, type QazaCounts, type QazaName, type QazaPlan, type QazaStore } from '@/src/services/prayerTracker'
import { parseTime } from '@/src/utils/prayerSchedule'

/** How many days of namaz were missed, as far as someone can say. `off` is a woman's days without namaz in a month. */
export function planDays({ years, months, off }: Pick<QazaPlan, 'years' | 'months' | 'off'>) {
  return Math.round(((years * 365 + months * 30.4) * (30 - off)) / 30)
}

const share = (plan: QazaPlan | null | undefined, name: QazaName) => (!plan || (name === 'Witr' && !plan.witr) ? 0 : planDays(plan))

/** Starts, changes or (with null) removes the plan, and with it the old prayers in the qaza list. What was prayed already stays prayed. */
export function withPlan(qaza: QazaStore, plan: QazaPlan | null): QazaStore {
  const added = { ...qaza.added }
  for (const name of QAZA_NAMES) {
    const now = added[name] ?? 0
    const change = share(plan, name) - share(qaza.plan, name)
    // Never more than what is left of them: the rest was made up, or comes from the tracker.
    added[name] = change >= 0 ? now + change : now - Math.min(-change, Math.max(0, now - (qaza.madeUp[name] ?? 0)))
  }
  return { ...qaza, added, plan }
}

export const perDay = (plan: Pick<QazaPlan, 'each' | 'witr'>) => plan.each * (plan.witr ? 6 : 5)

const total = (balance: QazaCounts) => QAZA_NAMES.reduce((sum, name) => sum + balance[name], 0)

/** The day the last one is prayed when the plan is kept from today on. */
export function finishDay(left: number, plan: Pick<QazaPlan, 'each' | 'witr'>, today: Date) {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + Math.ceil(left / perDay(plan)))
}

/** The one with the most left, so that they all end together; null when none is left. */
export function nextQaza(balance: QazaCounts): QazaName | null {
  const name = QAZA_NAMES.reduce((best, item) => (balance[item] > balance[best] ? item : best))
  return balance[name] > 0 ? name : null
}

export type PlanProgress = {
  left: number
  /** Since the plan began. */
  prayed: number
  today: number
  week: number
  /** Short of the plan over the last 7 days; today is not over, so it only helps. */
  behind: number
}

export function planProgress(qaza: QazaStore, plan: QazaPlan, balance: QazaCounts, today: Date, excused: Excused): PlanProgress {
  const log = qaza.log ?? {}
  let prayed = 0
  for (const [key, count] of Object.entries(log)) if (key >= plan.from) prayed += count
  let week = 0
  let due = 0
  for (let back = 0; back < 7; back += 1) {
    const key = dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - back))
    if (key < plan.from) break
    week += log[key] ?? 0
    if (back > 0 && !excused(key)) due += perDay(plan)
  }
  return { left: total(balance), prayed, today: log[dateKey(today)] ?? 0, week, behind: Math.max(0, due - week) }
}

/** While no qaza should be prayed (sunrise, zawal, sunset): the clock time it is over. Null at all other times. */
export function qazaWaitsUntil(config: CityPrayerConfig, now: Date): string | null {
  const minute = now.getHours() * 60 + now.getMinutes()
  const spans = [
    // Until the sun is well up, when Ishraq begins.
    { start: config.tuluAftab.start, end: config.ishraq.start },
    config.zawal,
    config.sunset,
  ]
  return spans.find(({ start, end }) => minute >= parseTime(start) && minute < parseTime(end))?.end ?? null
}
