import { AppState } from 'react-native'
import { fetchLiveAzanList, type EndedAzan, type LiveAzanSession } from '@/src/services/api'

/**
 * Which mosques are live now. While a screen needs it, one request is kept waiting at the server,
 * which answers the moment an azan starts or ends. It stops when no screen needs it, or when the
 * app is in the background.
 */

/** Wait between requests when the server is an older one that answers at once. */
const OLD_SERVER_GAP_MS = 5000
const GAP_MS = 300
const RETRY_MS = 3000
/** After this many failures in a row, a live azan can no longer be trusted to be live. */
const FAILURES_TO_CLEAR = 4

let sessions: LiveAzanSession[] = []
let byMosqueId: Map<string, LiveAzanSession> = new Map()
let endedByMosqueId: Map<string, EndedAzan> = new Map()
let key = ''
/** Each watch has its own number; an older one stops when it sees a newer number. */
let watchRun = 0
let watching = false
let appStateSub: { remove: () => void } | null = null
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()
/** Told about changes, without keeping the list up to date by themselves. */
const onlookers = new Set<() => void>()

function notify() {
  listeners.forEach((cb) => cb())
  onlookers.forEach((cb) => cb())
}

function apply(next: { sessions: LiveAzanSession[]; key: string; ended?: EndedAzan[] }) {
  sessions = next.sessions
  key = next.key
  byMosqueId = new Map(next.sessions.map((s) => [String(s.mosqueId), s]))
  if (next.ended) {
    // The same object while nothing changed, so cards don't draw again for nothing.
    endedByMosqueId = new Map(
      next.ended.map((e) => {
        const old = endedByMosqueId.get(String(e.mosqueId))
        return [String(e.mosqueId), old?.endedAt === e.endedAt && old.prayer === e.prayer ? old : e]
      }),
    )
  }
  notify()
}

/** Callers arriving during a load wait for that load, so they never act on the old list. */
function poll(): Promise<void> {
  if (inFlight) return inFlight
  inFlight = (async () => {
    try {
      const next = await fetchLiveAzanList()
      if (next) apply(next)
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

async function watch(run: number) {
  // The first request answers at once, so a screen never opens on an old list.
  let known = ''
  let failures = 0
  while (run === watchRun) {
    const next = await fetchLiveAzanList(known)
    if (run !== watchRun) return
    if (next) {
      failures = 0
      apply(next)
    } else {
      failures += 1
      if (failures === FAILURES_TO_CLEAR && sessions.length) apply({ sessions: [], key: '' })
    }
    const gap = !next ? RETRY_MS : next.key ? GAP_MS : OLD_SERVER_GAP_MS
    await new Promise((resolve) => setTimeout(resolve, gap))
    known = key
  }
}

function startWatch() {
  if (watching) return
  watching = true
  void watch(++watchRun)
}

function stopWatch() {
  watching = false
  watchRun += 1
}

function ensurePolling() {
  if (appStateSub) return
  appStateSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') startWatch()
    else if (state === 'background') stopWatch()
  })
  if (AppState.currentState !== 'background') startWatch()
}

function maybeStopPolling() {
  if (listeners.size > 0) return
  appStateSub?.remove()
  appStateSub = null
  stopWatch()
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

/** Hears about changes only while a screen keeps the list up to date. Returns an unsubscribe fn. */
export function observeLiveSessions(cb: () => void): () => void {
  onlookers.add(cb)
  return () => {
    onlookers.delete(cb)
  }
}

/** Force an immediate refresh (e.g. on pull-to-refresh). */
export function refreshLiveSessions() {
  return poll()
}

export function getLiveSession(mosqueId: string): LiveAzanSession | null {
  return byMosqueId.get(String(mosqueId)) ?? null
}

/** The last azan this mosque gave live in the past hours, or null. */
export function getEndedAzan(mosqueId: string): EndedAzan | null {
  return endedByMosqueId.get(String(mosqueId)) ?? null
}

export function isMosqueLive(mosqueId: string): boolean {
  return byMosqueId.has(String(mosqueId))
}

/** Live with the azan itself, not with an announcement after it. */
export function isAzanOnAir(mosqueId: string): boolean {
  const session = getLiveSession(mosqueId)
  return session !== null && session.kind !== 'announcement'
}

export function getAllLiveSessions(): LiveAzanSession[] {
  return sessions
}
