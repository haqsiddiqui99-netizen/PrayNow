import { AppState } from 'react-native'
import { fetchLiveAzanSessions, type LiveAzanSession } from '@/src/services/api'

/**
 * Lightweight polling store for live azan broadcast sessions.
 * Polling starts when the first subscriber attaches and stops when the last
 * one detaches, so it costs nothing when the mosque list isn't on screen.
 */

const POLL_INTERVAL_MS = 10000

let sessions: LiveAzanSession[] = []
let byMosqueId: Map<string, LiveAzanSession> = new Map()
let timer: ReturnType<typeof setInterval> | null = null
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((cb) => cb())
}

/** Callers arriving during a load wait for that load, so they never act on the old list. */
function poll(): Promise<void> {
  if (inFlight) return inFlight
  inFlight = (async () => {
    try {
      const next = await fetchLiveAzanSessions()
      sessions = next
      byMosqueId = new Map(next.map((s) => [String(s.mosqueId), s]))
      notify()
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

function ensurePolling() {
  if (timer) return
  void poll()
  timer = setInterval(() => {
    // Skip network calls while the app is in the background.
    if (AppState.currentState === 'active') void poll()
  }, POLL_INTERVAL_MS)
}

function maybeStopPolling() {
  if (listeners.size === 0 && timer) {
    clearInterval(timer)
    timer = null
  }
}

/** Subscribe to session changes. Returns an unsubscribe fn. */
export function subscribeLiveSessions(cb: () => void): () => void {
  listeners.add(cb)
  ensurePolling()
  return () => {
    listeners.delete(cb)
    maybeStopPolling()
  }
}

/** Force an immediate refresh (e.g. on pull-to-refresh). */
export function refreshLiveSessions() {
  return poll()
}

export function getLiveSession(mosqueId: string): LiveAzanSession | null {
  return byMosqueId.get(String(mosqueId)) ?? null
}

export function isMosqueLive(mosqueId: string): boolean {
  return byMosqueId.has(String(mosqueId))
}

export function getAllLiveSessions(): LiveAzanSession[] {
  return sessions
}
