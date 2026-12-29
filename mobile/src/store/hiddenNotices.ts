import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSyncExternalStore } from 'react'

/** Janaza and help-need notices this person hid on their Home cards. Kept on this phone only. */
const KEY = 'praynow.hiddenNotices'
/** Notices end by themselves, so only the newest hidden ones can still matter. */
const KEEP = 300

let ids: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

function change(next: Iterable<string>, save = true) {
  ids = new Set([...next].slice(-KEEP))
  listeners.forEach((fn) => fn())
  // Changes made before the saved list is read are saved together with it.
  if (save) void loaded.then(() => AsyncStorage.setItem(KEY, JSON.stringify([...ids]))).catch(() => {})
}

const shownAgain = new Set<string>()
const loaded: Promise<void> = AsyncStorage.getItem(KEY)
  .then((raw) => {
    const saved: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(saved) || !saved.length) return
    change([...saved.map(String).filter((id) => !shownAgain.has(id)), ...ids], false)
  })
  .catch(() => {})

export function hideNotice(id: string) {
  shownAgain.delete(id)
  change([...ids, id])
}

export function showNotices(which: string[]) {
  which.forEach((id) => shownAgain.add(id))
  change([...ids].filter((id) => !which.includes(id)))
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
const read = () => ids

export function useHiddenNotices(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, read, read)
}
