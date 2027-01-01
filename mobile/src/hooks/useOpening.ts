import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

const KEY = 'praynow.opening.v1'
/** Back after less than this, e.g. from a payment or choosing a photo, only the main pages show it again. */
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

/** Which opening of the app still has its namaz window to show; null when there is none. `up` once it is on screen. */
export function useOpening(onMainPage: boolean) {
  const [turn, setTurn] = useState<number | null>(null)
  const [up, setUp] = useState(false)
  const close = useCallback(() => {
    setTurn(null)
    setUp(false)
  }, [])
  const markUp = useCallback(() => setUp(true), [])
  const now = useRef({ up, onMainPage })
  now.current = { up, onMainPage }

  useEffect(() => {
    let stopped = false
    const begin = () => void restore().then(() => !stopped && on && setTurn(Date.now()))
    begin()
    let leftAt: number | null = null
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt = Date.now()
      if (state !== 'active') return
      const long = leftAt !== null && Date.now() - leftAt >= AWAY_MS
      // Still open from before, e.g. after looking at the way: it just stays.
      if (long || (leftAt !== null && now.current.onMainPage && !now.current.up)) {
        setUp(false)
        begin()
      }
      leftAt = null
    })
    return () => {
      stopped = true
      sub.remove()
    }
  }, [])

  useEffect(() => {
    // Once it is there, only the person closes it.
    if (turn === null || up) return
    const timer = setTimeout(close, GIVE_UP_MS)
    return () => clearTimeout(timer)
  }, [turn, up, close])

  return { turn, up, markUp, close }
}
