import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

const KEY = 'praynow.opening.v1'
/** Coming back sooner than this, e.g. from a chat, is not opening the app again. */
const AWAY_MS = 15 * 60_000
/** Another message goes first. One that is still waiting after this is no longer about opening the app. */
const GIVE_UP_MS = 60_000

let on = true
let restored: Promise<void> | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((fn) => fn())

const restore = () =>
  (restored ??= AsyncStorage.getItem(KEY)
    .then((raw) => {
      if (raw !== 'off') return
      on = false
      tell()
    })
    .catch(() => {}))

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  void restore()
  return () => void listeners.delete(fn)
}
const snapshot = () => on

function setOn(value: boolean) {
  on = value
  tell()
  void AsyncStorage.setItem(KEY, value ? 'on' : 'off').catch(() => {})
}

/** The switch in Settings. */
export function useOpeningSwitch() {
  return [useSyncExternalStore(subscribe, snapshot, snapshot), setOn] as const
}

/** Which opening of the app still has its namaz message to show; null when there is none. */
export function useOpening() {
  const [turn, setTurn] = useState<number | null>(null)
  const close = useCallback(() => setTurn(null), [])

  useEffect(() => {
    let stopped = false
    const begin = () => void restore().then(() => !stopped && on && setTurn(Date.now()))
    begin()
    let leftAt: number | null = null
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt = Date.now()
      if (state !== 'active') return
      if (leftAt !== null && Date.now() - leftAt >= AWAY_MS) begin()
      leftAt = null
    })
    return () => {
      stopped = true
      sub.remove()
    }
  }, [])

  useEffect(() => {
    if (turn === null) return
    const timer = setTimeout(close, GIVE_UP_MS)
    return () => clearTimeout(timer)
  }, [turn, close])

  return { turn, close }
}
