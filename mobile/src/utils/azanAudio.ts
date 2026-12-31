import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { fetchAzanListenToken, joinLiveAzan, leaveLiveAzan } from '@/src/services/api'
import { AzanListener, isAgoraNativeAvailable } from '@/src/services/agoraClient'
import { getLiveSession, isMosqueLive, refreshLiveSessions, subscribeLiveSessions } from '@/src/store/liveAzanSessions'

// CC0 adhan (Wikimedia Commons, "Beautiful adhan"). Used when no live broadcast is on air.
const ADHAN_RECORDING = require('../../assets/audio/adhan.mp3')

let listener: AzanListener | null = null
let recording: AudioPlayer | null = null
let lastPlayer: AudioPlayer | null = null
let lastUrl: string | null = null
let countedMosqueId: string | null = null
let countedListenId: string | null = null
let currentMosqueId: string | null = null
let currentSessionKey: string | null = null
let playing = false
const stateListeners = new Set<() => void>()

/** After an azan ends, its listeners hear an announcement from the same mosque without tapping again. */
const FOLLOW_MS = 30 * 60_000
/** Joining this late still counts as having heard an announcement. */
const HEARD_FROM_S = 15
/** The live list can drop a mosque for a moment, so check again before ending. */
const ENDED_CHECK_MS = 1500

export type HeardAnnouncement = { sessionId: string; mosqueId: string; mosqueName: string }
/** A live azan that ended while it was heard. The listen id lets this phone say JazakAllah. */
export type HeardAzan = { listenId: string; mosqueName: string; prayer: string | null; endedAt: number }

/** The broadcast being heard now. */
let onAir: (HeardAnnouncement & { announcement: boolean; prayer: string | null; startedAt: number; heard: boolean }) | null = null
let follow: { mosqueId: string; until: number; triedSession: string | null } | null = null
let stopWatching: (() => void) | null = null
let endedTimer: ReturnType<typeof setTimeout> | null = null
const heardListeners = new Set<(heard: HeardAnnouncement) => void>()
const azanListeners = new Set<(azan: HeardAzan) => void>()

/** Calls back when a live azan ends by itself while it was heard. Returns an unsubscribe fn. */
export function listenForHeardAzans(cb: (azan: HeardAzan) => void): () => void {
  azanListeners.add(cb)
  return () => {
    azanListeners.delete(cb)
  }
}

/** Calls back when an announcement that was heard live ends. Returns an unsubscribe fn. */
export function listenForHeardAnnouncements(cb: (heard: HeardAnnouncement) => void): () => void {
  heardListeners.add(cb)
  return () => {
    heardListeners.delete(cb)
  }
}

function finishOnAir() {
  const ended = onAir
  onAir = null
  if (ended && !ended.announcement && countedListenId && countedMosqueId === ended.mosqueId) {
    const azan = { listenId: countedListenId, mosqueName: ended.mosqueName, prayer: ended.prayer, endedAt: Date.now() }
    azanListeners.forEach((cb) => cb(azan))
  }
  if (!ended?.announcement || !ended.heard) return
  const { sessionId, mosqueId, mosqueName } = ended
  heardListeners.forEach((cb) => cb({ sessionId, mosqueId, mosqueName }))
}

/** The live list is kept up to date only while something is heard or followed. */
function watchIfNeeded() {
  const needed = listener !== null || follow !== null
  if (needed && !stopWatching) stopWatching = subscribeLiveSessions(onLiveList)
  else if (!needed && stopWatching) {
    stopWatching()
    stopWatching = null
  }
}

/** The mosque stopped by itself, not the listener. */
async function endedByMosque(mosqueId: string) {
  // The list may still show the one that just ended.
  const ended = onAir?.sessionId ?? null
  finishOnAir()
  await stopNow()
  follow = { mosqueId, until: Date.now() + FOLLOW_MS, triedSession: ended }
  watchIfNeeded()
  onLiveList()
}

function clearEndedTimer() {
  if (endedTimer) clearTimeout(endedTimer)
  endedTimer = null
}

function onLiveList() {
  if (listener && onAir) {
    const { mosqueId, sessionId } = onAir
    const session = getLiveSession(mosqueId)
    if (session?.sessionId === sessionId) clearEndedTimer()
    else if (session) {
      // The list can be older than what is being heard.
      if (new Date(session.startedAt).getTime() <= onAir.startedAt) return
      clearEndedTimer()
      finishOnAir()
      // The announcement began while still connected from the azan, so all of it is heard.
      onAir = {
        sessionId: session.sessionId,
        mosqueId,
        mosqueName: session.mosqueName,
        announcement: session.kind === 'announcement',
        prayer: session.prayerName,
        startedAt: new Date(session.startedAt).getTime(),
        heard: true,
      }
      void countIfLive(mosqueId)
    } else if (onAir.announcement && !endedTimer) {
      endedTimer = setTimeout(() => {
        endedTimer = null
        void inTurn(async () => {
          if (onAir?.sessionId === sessionId && !isMosqueLive(mosqueId)) await endedByMosque(mosqueId)
        })
      }, ENDED_CHECK_MS)
    }
    return
  }
  if (!follow) return
  if (Date.now() > follow.until) {
    follow = null
    watchIfNeeded()
    return
  }
  const session = getLiveSession(follow.mosqueId)
  if (session?.kind !== 'announcement' || session.sessionId === follow.triedSession) return
  follow.triedSession = session.sessionId
  const { mosqueId } = follow
  void inTurn(() => joinAnnouncement(mosqueId)).catch(() => {})
}

async function joinAnnouncement(mosqueId: string) {
  // Something else was started, or it was stopped, while this waited its turn.
  if (follow?.mosqueId !== mosqueId || listener || playing || !isMosqueLive(mosqueId)) return
  await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
  if (await connectLive(mosqueId)) nowLive(mosqueId, `${mosqueId}-live`)
}

function nowLive(mosqueId: string, sessionKey: string) {
  currentMosqueId = mosqueId
  currentSessionKey = sessionKey
  playing = true
  notify()
  void countIfLive(mosqueId)
}

let queue: Promise<unknown> = Promise.resolve()
/** One start or stop at a time: an old stop that is still finishing must never close a newer azan. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work)
  queue = run.catch(() => {})
  return run
}

function notify() {
  stateListeners.forEach((cb) => cb())
}

export type AzanState = {
  mosqueId: string | null
  id: string | null
  playing: boolean
  nativeAgora: boolean
}

/** Subscribe to azan playback changes. Returns an unsubscribe fn. */
export function subscribeAzan(cb: () => void): () => void {
  stateListeners.add(cb)
  return () => {
    stateListeners.delete(cb)
  }
}

/** Current azan playback state. */
export function getAzanState(): AzanState {
  return {
    mosqueId: currentMosqueId,
    id: currentSessionKey,
    playing,
    nativeAgora: isAgoraNativeAvailable(),
  }
}

function recordingPlayer() {
  if (!recording) recording = createAudioPlayer(ADHAN_RECORDING)
  return recording
}

async function leaveCounted() {
  const id = countedMosqueId
  const listenId = countedListenId
  countedMosqueId = null
  countedListenId = null
  if (!id) return
  try {
    await leaveLiveAzan(id, listenId)
  } catch {
    /* the session may already have ended */
  }
}

let countRun = 0

/** Runs beside the sound, so a slow network never delays stopping or starting. */
async function countIfLive(mosqueId: string) {
  if (!isMosqueLive(mosqueId)) return
  const run = ++countRun
  try {
    const listenId = await joinLiveAzan(mosqueId)
    if (run !== countRun) {
      // Stopped before the count came back.
      await leaveLiveAzan(mosqueId, listenId)
      return
    }
    countedListenId = listenId
    countedMosqueId = mosqueId
  } catch {
    /* only the count is lost */
  }
}

/** Stop any live azan listener or recording. */
export function stopAzan(): Promise<void> {
  return inTurn(stopNow)
}

async function stopNow() {
  countRun += 1
  onAir = null
  follow = null
  clearEndedTimer()
  void leaveCounted()
  const active = listener
  listener = null
  watchIfNeeded()
  if (active) {
    try {
      await active.stop()
    } catch {
      /* noop */
    }
  }
  if (recording) {
    try {
      recording.pause()
    } catch {
      /* noop */
    }
  }
  if (lastPlayer) {
    try {
      lastPlayer.pause()
    } catch {
      /* noop */
    }
  }
  if (currentMosqueId !== null || currentSessionKey !== null || playing) {
    currentMosqueId = null
    currentSessionKey = null
    playing = false
    notify()
  }
}

async function playRecording(mosqueId: string, sessionKey: string) {
  await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
  const player = recordingPlayer()
  await player.seekTo(0).catch(() => {})
  player.play()
  currentMosqueId = mosqueId
  currentSessionKey = sessionKey
  playing = true
  notify()
}

/**
 * Toggle live azan for a mosque:
 *  - same session → stop
 *  - different session → switch streams (one azan at a time)
 */
export function toggleLiveAzan(mosqueId: string, sessionKey: string): Promise<void> {
  return inTurn(() => toggleLiveNow(mosqueId, sessionKey))
}

async function connectLive(mosqueId: string): Promise<boolean> {
  const joined = await fetchAzanListenToken(mosqueId)
  const { agora } = joined
  if (!agora.configured || !agora.appId) return false
  const next = new AzanListener()
  await next.start(agora, () => {
    void inTurn(async () => {
      if (listener === next) await endedByMosque(mosqueId)
    })
  })
  listener = next
  onAir = {
    sessionId: joined.sessionId,
    mosqueId,
    mosqueName: getLiveSession(mosqueId)?.mosqueName ?? '',
    announcement: joined.kind === 'announcement',
    prayer: getLiveSession(mosqueId)?.prayerName ?? null,
    startedAt: joined.startedAt ? new Date(joined.startedAt).getTime() : Date.now(),
    heard: (joined.startedSecondsAgo ?? Infinity) <= HEARD_FROM_S,
  }
  watchIfNeeded()
  return true
}

async function toggleLiveNow(mosqueId: string, sessionKey: string) {
  if (currentMosqueId === mosqueId && currentSessionKey === sessionKey && playing) {
    await stopNow()
    return
  }

  await stopNow()
  // The list is up to 10 seconds old, so a mosque that just restarted may not be in it yet.
  if (!isMosqueLive(mosqueId)) await refreshLiveSessions()

  if (isAgoraNativeAvailable() && isMosqueLive(mosqueId)) {
    await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
    let connected = false
    try {
      connected = await connectLive(mosqueId)
    } catch {
      // Once more with a fresh connection. If that fails too, say so: playing a recording would pass for live.
      await new Promise((resolve) => setTimeout(resolve, 600))
      connected = await connectLive(mosqueId)
    }
    if (connected) {
      nowLive(mosqueId, sessionKey)
      return
    }
  }

  await playRecording(mosqueId, sessionKey)
  void countIfLive(mosqueId)
}

function lastAzanPlayer(url: string): AudioPlayer {
  if (lastPlayer && lastUrl === url) return lastPlayer
  try {
    lastPlayer?.remove()
  } catch {
    /* already released */
  }
  lastPlayer = createAudioPlayer(url)
  lastUrl = url
  lastPlayer.addListener('playbackStatusUpdate', (status) => {
    if (!status.didJustFinish || !playing || !currentSessionKey?.endsWith('-last')) return
    currentMosqueId = null
    currentSessionKey = null
    playing = false
    notify()
  })
  return lastPlayer
}

/** Play or pause the mosque's saved azan. Live broadcast uses toggleLiveAzan. */
export function toggleLastAzan(mosqueId: string, url: string): Promise<void> {
  return inTurn(() => toggleLastNow(mosqueId, url))
}

async function toggleLastNow(mosqueId: string, url: string) {
  const sessionKey = `${mosqueId}-last`
  if (currentMosqueId === mosqueId && currentSessionKey === sessionKey && playing) {
    await stopNow()
    return
  }
  await stopNow()
  await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
  const player = lastAzanPlayer(url)
  await player.seekTo(0).catch(() => {})
  player.play()
  currentMosqueId = mosqueId
  currentSessionKey = sessionKey
  playing = true
  notify()
}

/** @deprecated Use toggleLiveAzan(mosqueId, sessionKey). Kept for call-site compatibility. */
export async function toggleAzan(sessionKey: string, mosqueId?: string) {
  if (!mosqueId) {
    throw new Error('Mosque id is required for live azan.')
  }
  return toggleLiveAzan(mosqueId, sessionKey)
}
