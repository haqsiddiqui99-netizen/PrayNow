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

/** The needs whose end time has not passed. Takes one off a screen that is still open when its time comes. */
export function useLiveNeeds(list: MosqueNeed[]): MosqueNeed[] {
  const [, redraw] = useState(0)
  const live = list.filter((need) => !needEnded(need))
  const ends = live.flatMap((need) => (need.endsAt ? [new Date(need.endsAt).getTime()] : []))
  const nextEnd = ends.length ? Math.min(...ends) : null
  useEffect(() => {
    if (nextEnd === null) return
    const timer = setTimeout(() => redraw((n) => n + 1), Math.min(MAX_TIMER_MS, Math.max(0, nextEnd - Date.now()) + 500))
    return () => clearTimeout(timer)
  }, [nextEnd])
  return live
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
    .then((list) => {
      cache = { at: Date.now(), list }
      listeners.forEach((fn) => fn(list))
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
