import { useFocusEffect } from 'expo-router'
import { useCallback, useSyncExternalStore } from 'react'
import { fetchDailyCards, loadSaved, loadSeen, loadSet, storeSaved, storeSeen, storeSet, type DailyCard, type DailySet } from '@/src/services/dailyCards'

/** One state for the Home card and the page. `seen` counts the cards read today. */
type State = { set: DailySet | null; seen: number; saved: DailyCard[]; failed: boolean }
let state: State = { set: null, seen: 0, saved: [], failed: false }
const listeners = new Set<() => void>()
const publish = (next: Partial<State>) => {
  state = { ...state, ...next }
  listeners.forEach((fn) => fn())
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const read = () => state

let restored: Promise<void> | null = null
let askedAt = 0

/** The saved copy shows at once and also works without internet. */
function restore() {
  restored ??= (async () => {
    const [set, seen, saved] = await Promise.all([loadSet(), loadSeen(), loadSaved()])
    publish({ set, saved, seen: set && seen.day === set.day ? seen.count : 0 })
  })()
  return restored
}

export async function refreshDailyCards(force = false) {
  await restore()
  if (!force && Date.now() - askedAt < 10 * 60_000) return
  askedAt = Date.now()
  try {
    const set = await fetchDailyCards()
    publish({ set, seen: state.set?.day === set.day ? state.seen : 0, failed: false })
    void storeSet(set)
  } catch {
    askedAt = 0
    publish({ failed: true })
  }
}

export function markSeen(count: number) {
  if (!state.set || count <= state.seen) return
  publish({ seen: count })
  void storeSeen(state.set.day, count)
}

export async function toggleSaved(card: DailyCard) {
  await restore()
  const has = state.saved.some((item) => item.id === card.id)
  const saved = has ? state.saved.filter((item) => item.id !== card.id) : [card, ...state.saved]
  publish({ saved })
  void storeSaved(saved)
  return !has
}

export function useDailyCards() {
  useFocusEffect(
    useCallback(() => {
      void refreshDailyCards()
    }, []),
  )
  return useSyncExternalStore(subscribe, read, read)
}
