import AsyncStorage from '@react-native-async-storage/async-storage'
import { dateKey } from '@/src/services/prayerTracker'

const KEY = 'praynow.fasts.v1'

export type FastMark = 'kept' | 'missed'
/** `days` by date key. `madeUp` counts missed fasts kept later. */
export type FastStore = { days: Record<string, FastMark>; madeUp: number }

const EMPTY: FastStore = { days: {}, madeUp: 0 }

export async function loadFasts(): Promise<FastStore> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Partial<FastStore> | null
    return { days: saved?.days ?? {}, madeUp: Number(saved?.madeUp) || 0 }
  } catch {
    return EMPTY
  }
}

// One change after another, so two quick taps never lose one.
let queue: Promise<unknown> = Promise.resolve()

function change(edit: (store: FastStore) => FastStore): Promise<FastStore> {
  const run = queue.then(async () => {
    const next = edit(await loadFasts())
    await AsyncStorage.setItem(KEY, JSON.stringify(next))
    return next
  })
  queue = run.catch(() => {})
  return run
}

export const saveFasts = (store: FastStore) => change(() => store)

/** `null` clears the day. */
export const markFast = (date: Date, mark: FastMark | null) =>
  change((store) => {
    const days = { ...store.days }
    if (mark) days[dateKey(date)] = mark
    else delete days[dateKey(date)]
    const missed = Object.values(days).filter((value) => value === 'missed').length
    return { days, madeUp: Math.min(store.madeUp, missed) }
  })

export const fastsToMakeUp = (store: FastStore) =>
  Math.max(0, Object.values(store.days).filter((mark) => mark === 'missed').length - store.madeUp)

export const madeUpFast = () => change((store) => (fastsToMakeUp(store) ? { ...store, madeUp: store.madeUp + 1 } : store))
