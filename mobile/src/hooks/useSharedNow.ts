import { useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

/**
 * One app-wide clock for time-based UI (30 s resolution). Every mosque card used to run its
 * own setInterval; now they all share a single timer that stops while no card is mounted
 * and while the app is in the background.
 */
const TICK_MS = 30000

let current = new Date()
let timer: ReturnType<typeof setInterval> | null = null
let appStateSub: { remove: () => void } | null = null
const listeners = new Set<() => void>()

function tick() {
  current = new Date()
  listeners.forEach((cb) => cb())
}

function start() {
  if (!timer) timer = setInterval(tick, TICK_MS)
}

function stop() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  if (listeners.size === 1) {
    current = new Date()
    if (AppState.currentState === 'active') start()
    appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        tick()
        start()
      } else {
        stop()
      }
    })
  }
  return () => {
    listeners.delete(cb)
    if (listeners.size === 0) {
      stop()
      appStateSub?.remove()
      appStateSub = null
    }
  }
}

const getSnapshot = () => current

/** Current time, refreshed every 30 s by a single shared timer. */
export function useSharedNow(): Date {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
