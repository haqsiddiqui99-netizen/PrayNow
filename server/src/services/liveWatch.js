import { withClient } from '../db/pool.js'
import { getLiveSessions } from './liveAzanSessions.js'
import { endedAzans } from './azanDone.js'

/**
 * Lets an open app hear about a starting or ending azan at once. The app says which list it has, and
 * the answer waits until the list is different, or until WAIT_MS has passed. One check a second
 * serves everyone waiting, and none runs while nobody waits.
 */
const WAIT_MS = 12_000
const CHECK_MS = 1000

const waiting = new Set()
let timer = null
let loading = null

/** Names the live azans. The listener count is left out, or each new listener would wake every phone. */
function keyOf(sessions) {
  return sessions.map((s) => s.sessionId).sort().join(',') || 'none'
}

async function readLive() {
  const sessions = await withClient(getLiveSessions)
  return { sessions, key: keyOf(sessions) }
}

/** An azan ends only when the live list changes, so one answer per list serves every phone. */
const ENDED_CACHE_MS = 20_000
let ended = { key: null, at: 0, list: null }

export function endedFor(key) {
  if (ended.key !== key || Date.now() - ended.at > ENDED_CACHE_MS) {
    const entry = { key, at: Date.now(), list: withClient(endedAzans) }
    // A failed read must not be kept.
    entry.list.catch(() => {
      if (ended === entry) ended = { key: null, at: 0, list: null }
    })
    ended = entry
  }
  return ended.list
}

function finish(entry, result) {
  if (!waiting.delete(entry)) return
  clearTimeout(entry.timer)
  if (!waiting.size && timer) {
    clearInterval(timer)
    timer = null
  }
  entry.resolve(result)
}

function check() {
  if (loading || !waiting.size) return loading
  loading = readLive()
    .then((now) => {
      for (const entry of [...waiting]) if (entry.known !== now.key) finish(entry, now)
    })
    .catch((err) => console.error('live azan check failed', err.message))
    .finally(() => {
      loading = null
    })
  return loading
}

/** Call after an azan starts or stops. */
export async function liveAzanChanged() {
  // A check already running may have read the list before the change.
  if (loading) await loading
  await check()
}

/** Resolves with the live list. `onGone` receives a function to call if the app stops waiting. */
export async function waitForLiveChange(known, onGone) {
  const now = await readLive()
  if (!known || known !== now.key) return now
  const changed = await new Promise((resolve) => {
    const entry = { known, resolve, timer: null }
    entry.timer = setTimeout(() => finish(entry, null), WAIT_MS)
    waiting.add(entry)
    if (!timer) timer = setInterval(check, CHECK_MS)
    onGone(() => finish(entry, now))
  })
  return changed ?? readLive()
}
