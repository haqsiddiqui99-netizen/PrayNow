import { useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import { fetchOpenNeeds, type MosqueNeed } from '@/src/services/api'

const MAX_AGE_MS = 2 * 60 * 1000

let cache: { at: number; list: MosqueNeed[] } = { at: 0, list: [] }
let inflight: Promise<void> | null = null
const listeners = new Set<(list: MosqueNeed[]) => void>()

/** A timer can't be set further ahead than this. */
const MAX_TIMER_MS = 2 ** 31 - 1

export const needEnded = (need: MosqueNeed) => Boolean(need.endsAt) && new Date(need.endsAt as string).getTime() <= Date.now()

/** Its start time has not come, so only the mosque's admins see it. */
export const needWaiting = (need: MosqueNeed) => Boolean(need.startsAt) && new Date(need.startsAt as string).getTime() > Date.now()

/** The needs that show now. Puts one on, or takes it off, a screen that is still open when its time comes. */
export function useLiveNeeds(list: MosqueNeed[]): MosqueNeed[] {
  const [, redraw] = useState(0)
  const live = list.filter((need) => !needEnded(need) && !needWaiting(need))
  const changes = list
    .flatMap((need) => [need.startsAt, need.endsAt])
    .flatMap((at) => (at ? [new Date(at).getTime()] : []))
    .filter((at) => at > Date.now())
  const nextChange = changes.length ? Math.min(...changes) : null
  useEffect(() => {
    if (nextChange === null) return
    const timer = setTimeout(() => redraw((n) => n + 1), Math.min(MAX_TIMER_MS, Math.max(0, nextChange - Date.now()) + 500))
    return () => clearTimeout(timer)
  }, [nextChange])
  return live
}

let startTimer: ReturnType<typeof setTimeout> | null = null

/** Loads the list again when the next need starts, for apps that are open then. */
function reloadAtStart(nextStartsAt: string | null) {
  if (startTimer) clearTimeout(startTimer)
  startTimer = null
  if (!nextStartsAt || !listeners.size) return
  // Spread over some seconds, so that every open app does not ask at the same moment.
  const wait = Math.max(0, new Date(nextStartsAt).getTime() - Date.now()) + 1000 + Math.random() * 15000
  if (wait <= MAX_TIMER_MS) startTimer = setTimeout(() => void refreshOpenNeeds(true), wait)
}

/** Reloads the shared list of open needs; `force` skips the short cache. */
export async function refreshOpenNeeds(force = false): Promise<void> {
  if (!force && Date.now() - cache.at < MAX_AGE_MS) return
  if (inflight) {
    await inflight
    // That load may have started before the change that asked for this one.
    if (!force) return
  }
  inflight = fetchOpenNeeds()
    .then(({ needs: list, nextStartsAt }) => {
      cache = { at: Date.now(), list }
      listeners.forEach((fn) => fn(list))
      reloadAtStart(nextStartsAt)
    })
    .catch(() => {})
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** One mosque's open needs, newest first. One request serves every card. */
export function useOpenNeeds(mosqueId: string): MosqueNeed[] {
  const [list, setList] = useState(cache.list)
  useEffect(() => {
    listeners.add(setList)
    setList(cache.list)
    void refreshOpenNeeds()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshOpenNeeds()
    })
    return () => {
      listeners.delete(setList)
      sub.remove()
    }
  }, [])
  return useLiveNeeds(useMemo(() => list.filter((need) => need.mosqueId === String(mosqueId)), [list, mosqueId]))
}
