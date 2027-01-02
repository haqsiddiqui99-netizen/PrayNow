import type { IftarDay } from '@/src/components/IftarDays'
import type { IftarGive, ManagerIftar } from '@/src/services/ramadanBoard'

/** `today` is the day of Ramadan, 0 or less before it. Today itself is too late to plan food for. */
export function iftarDayState(give: IftarGive, day: number, today: number): IftarDay {
  if (day <= today) return 'past'
  if (give.taken.includes(day)) return 'taken'
  return give.part.includes(day) ? 'part' : 'free'
}

/** Days a family can still choose, whole or a part. */
export function freeDays(give: IftarGive, today: number): number {
  let free = 0
  for (let day = Math.max(1, today + 1); day <= give.days; day += 1) if (!give.taken.includes(day)) free += 1
  return free
}

export function managerDayState(iftar: ManagerIftar, day: number, today: number): IftarDay {
  if (day < today) return 'past'
  const accepted = iftar.offers.filter((offer) => offer.day === day && offer.status === 'accepted')
  if (iftar.closed.includes(day) || iftar.off.includes(day) || accepted.some((offer) => offer.what === 'whole')) return 'taken'
  return accepted.length ? 'part' : 'free'
}
