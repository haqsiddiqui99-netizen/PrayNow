import { useEffect, useState } from 'react'
import { fetchActiveJanaza, type MosqueJanaza } from '@/src/services/api'

const MAX_AGE_MS = 2 * 60 * 1000
/** It stays this long after its time, as the namaz can start late. The server uses the same limit. */
const SHOW_AFTER_MS = 30 * 60 * 1000

const endsAt = (janaza: MosqueJanaza) => new Date(janaza.prayerAt).getTime() + SHOW_AFTER_MS

let cache: { at: number; list: MosqueJanaza[] } = { at: 0, list: [] }
let inflight: Promise<void> | null = null
const listeners = new Set<(list: MosqueJanaza[]) => void>()

/** Reloads the shared list of upcoming janaza prayers; `force` skips the short cache. */
export function refreshJanaza(force = false): Promise<void> {
  if (!force && Date.now() - cache.at < MAX_AGE_MS) return Promise.resolve()
  if (inflight) return inflight
  inflight = fetchActiveJanaza()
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

/** Upcoming janaza prayers, for one mosque when `mosqueId` is given. */
export function useJanaza(mosqueId?: string): MosqueJanaza[] {
  const [list, setList] = useState(cache.list)
  useEffect(() => {
    listeners.add(setList)
    void refreshJanaza()
    return () => {
      listeners.delete(setList)
    }
  }, [])
  const [, redraw] = useState(0)
  const now = Date.now()
  const shown = list.filter((j) => endsAt(j) > now && (!mosqueId || j.mosqueId === mosqueId))
  const nextEnd = shown.length ? Math.min(...shown.map(endsAt)) : null
  // Takes it off a screen that is still open when the namaz is over.
  useEffect(() => {
    if (nextEnd === null) return
    const timer = setTimeout(() => redraw((n) => n + 1), Math.max(0, nextEnd - Date.now()) + 500)
    return () => clearTimeout(timer)
  }, [nextEnd])
  return shown
}
