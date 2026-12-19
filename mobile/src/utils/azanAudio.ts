import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { fetchAzanListenToken, joinLiveAzan, leaveLiveAzan } from '@/src/services/api'
import { AzanListener, isAgoraNativeAvailable } from '@/src/services/agoraClient'
import { isMosqueLive, refreshLiveSessions } from '@/src/store/liveAzanSessions'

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
  void leaveCounted()
  const active = listener
  listener = null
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
  const { agora } = await fetchAzanListenToken(mosqueId)
  if (!agora.configured || !agora.appId) return false
  const next = new AzanListener()
  await next.start(agora, () => {
    void inTurn(async () => {
      if (listener === next) await stopNow()
    })
  })
  listener = next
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
      currentMosqueId = mosqueId
      currentSessionKey = sessionKey
      playing = true
      notify()
      void countIfLive(mosqueId)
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
