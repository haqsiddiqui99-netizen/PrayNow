import { useSyncExternalStore } from 'react'
import { loadLastCall } from '@/src/services/lastCall'
import { loadQaza, loadTracker, qazaBalance } from '@/src/services/prayerTracker'
import { excusedOn } from '@/src/utils/lastCall'
import { nextQaza, perDay, planProgress } from '@/src/utils/qazaPlan'

/** Goes up with each question; null while there is none. */
let asking: number | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((fn) => fn())
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const snapshot = () => asking

export const useQazaAsk = () => useSyncExternalStore(subscribe, snapshot, snapshot)

export function closeQazaAsk() {
  asking = null
  tell()
}

/** What the qaza plan says now; null without a plan. */
export async function loadPlan(today = new Date()) {
  const [store, qaza, { pause }] = await Promise.all([loadTracker(), loadQaza(), loadLastCall()])
  if (!qaza.plan) return null
  const excused = (key: string) => excusedOn(pause, key)
  const balance = qazaBalance(store, qaza, today, excused)
  return { plan: qaza.plan, next: nextQaza(balance), progress: planProgress(qaza, qaza.plan, balance, today, excused) }
}

/** After a prayer was marked as done: asks for a qaza when there is a plan and today's are not all prayed. True when it asks. */
export async function askForQaza(): Promise<boolean> {
  const found = await loadPlan()
  if (!found?.next || found.progress.today >= perDay(found.plan)) return false
  asking = Date.now()
  tell()
  return true
}
