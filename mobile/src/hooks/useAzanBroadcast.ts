import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, PermissionsAndroid, Platform } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { deleteAsync, EncodingType, readAsStringAsync } from 'expo-file-system/legacy'
import { showToast } from '@/src/components/AppToast'
import { useLanguage } from '@/src/context/LanguageContext'
import { AzanBroadcaster, isAgoraNativeAvailable } from '@/src/services/agoraClient'
import { AzanGivenError, beatMosqueAzan, fetchAzanDone, fetchOnAir, startMosqueAzan, stopMosqueAzan, uploadMosqueAzanRecording, type DoneAzan, type OnAir } from '@/src/services/api'
import { useLiveSession } from '@/src/hooks/useLiveAzanSession'
import { getLiveSession, isAzanOnAir, refreshLiveSessions } from '@/src/store/liveAzanSessions'
import type { BroadcastPrayer } from '@/src/types'
import { AzanEndDetector, SAMPLE_MS } from '@/src/utils/azanEndDetector'

/** The server ends the azan after 15 seconds without one of these. */
export const BEAT_MS = 4000

const KEEP_AWAKE_TAG = 'praynow-azan-broadcast'

let keepAwakeOn = false

export async function holdScreenAwake() {
  try {
    await activateKeepAwakeAsync(KEEP_AWAKE_TAG)
    keepAwakeOn = true
  } catch {
    keepAwakeOn = false
  }
}

/** Releasing a lock that never activated throws, so only release our own. */
export function releaseScreenAwake() {
  if (!keepAwakeOn) return
  keepAwakeOn = false
  try {
    void Promise.resolve(deactivateKeepAwake(KEEP_AWAKE_TAG)).catch(() => {})
  } catch {
    /* already released */
  }
}

export async function ensureMicPermission(): Promise<boolean> {
  if (Platform.OS === 'web') {
    // Asked before going live, so listeners never wait on a permission box. Only opens on https or localhost.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((track) => track.stop())
      return true
    } catch {
      return false
    }
  }
  if (Platform.OS !== 'android') return true
  const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
  return granted === PermissionsAndroid.RESULTS.GRANTED
}

/** `mayStart`: this person may give the azan here, so may also see who gave it before. */
export function useAzanBroadcast(mosqueId: string | undefined, mayStart = true) {
  const { t } = useLanguage()
  const broadcasterRef = useRef<AzanBroadcaster | null>(null)
  /** Set only while this phone is the one broadcasting. */
  const detectorRef = useRef<AzanEndDetector | null>(null)
  const sessionIdRef = useRef<string | null>(null)
  const [stopsIn, setStopsIn] = useState<number | null>(null)
  const mosqueIdRef = useRef(mosqueId)
  mosqueIdRef.current = mosqueId
  const [live, setLive] = useState(false)
  /** Another admin who is live now. This phone cannot start until they finish. */
  const [other, setOther] = useState<OnAir | null>(null)
  const session = useLiveSession(mosqueId || '')
  const [done, setDone] = useState<{ mosqueId: string; given: DoneAzan[]; alerted: DoneAzan[] } | null>(null)
  /** Set while asking whether to give an azan a second time. */
  const [askAgain, setAskAgain] = useState<DoneAzan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [prayer, setPrayer] = useState<BroadcastPrayer | undefined>(undefined)
  const prayerRef = useRef(prayer)
  prayerRef.current = prayer

  useEffect(() => {
    return () => {
      const wasLive = detectorRef.current !== null
      detectorRef.current = null
      void broadcasterRef.current?.stop()
      broadcasterRef.current = null
      releaseScreenAwake()
      // Leaving the screen ends the sound, so the mosque must not stay marked as live.
      if (wasLive && mosqueIdRef.current) void stopMosqueAzan(mosqueIdRef.current).catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!live) {
      setElapsed(0)
      return
    }
    const started = Date.now()
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(t)
  }, [live])

  const checkOnAir = useCallback(async () => {
    if (!mosqueId) return
    const sending = () => broadcasterRef.current !== null || detectorRef.current !== null
    // Failing to read who is live leaves the button as it always was; the server still refuses a second azan.
    const onAir = !sending() && getLiveSession(mosqueId) ? await fetchOnAir(mosqueId).catch(() => null) : null
    const someoneElse = onAir && !onAir.mine && !sending() ? onAir : null
    setOther(someoneElse)
    // While this phone is sending, keep the stop button even if the server list can't be read.
    setLive(!someoneElse && (isAzanOnAir(mosqueId) || broadcasterRef.current !== null))
  }, [mosqueId])

  const syncLive = useCallback(async () => {
    await refreshLiveSessions()
    await checkOnAir()
  }, [checkOnAir])

  // Someone started or stopped, here or elsewhere.
  const sessionKey = session ? `${session.kind}-${session.startedAt}` : ''
  useEffect(() => {
    void checkOnAir()
  }, [checkOnAir, sessionKey])

  const loadDone = useCallback(async () => {
    if (!mosqueId || !mayStart) return
    // Without it the buttons stay as they always were; the server still asks before a second azan.
    const next = await fetchAzanDone(mosqueId).catch(() => null)
    if (next && mosqueIdRef.current === mosqueId) setDone({ mosqueId, ...next })
  }, [mosqueId, mayStart])

  // Now, when any azan here starts or ends, and now and then for an alert another admin sent.
  useFocusEffect(
    useCallback(() => {
      void loadDone()
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') void loadDone()
      }, 20000)
      return () => clearInterval(timer)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadDone, sessionKey]),
  )
  const doneFor = (list: DoneAzan[] | undefined, name?: BroadcastPrayer) =>
    (name && done?.mosqueId === mosqueId && list?.find((d) => d.prayer === name)) || null

  const onStart = useCallback(async (nextPrayer?: BroadcastPrayer, again = false) => {
    if (!mosqueId) return
    const chosen = nextPrayer ?? prayer
    if (nextPrayer) setPrayer(nextPrayer)
    setAskAgain(null)
    setBusy(true)
    setError('')
    setHint('')
    setStopsIn(null)
    let started = false
    try {
      // Nothing from an earlier azan may stay open.
      detectorRef.current = null
      await broadcasterRef.current?.stop().catch(() => {})
      broadcasterRef.current = null
      if (isAgoraNativeAvailable()) {
        const micOk = await ensureMicPermission()
        if (!micOk) throw new Error(t('cast.micNeeded'))
      }

      const result = await startMosqueAzan(mosqueId, chosen, again)
      started = true
      setOther(null)
      if (!result.agora?.configured || !result.agora.appId) {
        throw new Error(t('cast.notConfigured'))
      }
      sessionIdRef.current = result.session.id

      if (isAgoraNativeAvailable()) {
        const broadcaster = new AzanBroadcaster()
        const detector = new AzanEndDetector(Date.now())
        broadcasterRef.current = broadcaster
        await broadcaster.start(result.agora, {
          levelEveryMs: SAMPLE_MS,
          onLevel: (volume) => detector.push(volume, Date.now()),
          onExpired: () => void autoStopRef.current(),
        })
        detectorRef.current = detector
        await holdScreenAwake()
        setHint(t('cast.micLive'))
      } else {
        detectorRef.current = new AzanEndDetector(Date.now())
        setHint(t('cast.devOnly'))
      }

      await refreshLiveSessions()
      setLive(isAzanOnAir(mosqueId) || broadcasterRef.current !== null)
    } catch (e) {
      detectorRef.current = null
      await broadcasterRef.current?.stop().catch(() => {})
      broadcasterRef.current = null
      releaseScreenAwake()
      if (e instanceof AzanGivenError) {
        setAskAgain(e.given)
        void loadDone()
        return
      }
      if (started) await stopMosqueAzan(mosqueId).catch(() => {})
      // Someone else got there first: the notice says who, so no error is needed.
      const onAir = started ? null : await fetchOnAir(mosqueId).catch(() => null)
      if (onAir && !onAir.mine) setOther(onAir)
      else setError(e instanceof Error ? e.message : t('cast.startFail'))
    } finally {
      setBusy(false)
    }
  }, [loadDone, mosqueId, prayer, t])

  /** overElsewhere: the server already ended it, so a newer azan from another device must be left alone. */
  const stopBroadcast = useCallback(async (auto: boolean, overElsewhere = false) => {
    if (!mosqueId) return
    detectorRef.current = null
    setStopsIn(null)
    setBusy(true)
    setError('')
    try {
      const recordingUri = (await broadcasterRef.current?.stop()) ?? null
      broadcasterRef.current = null
      releaseScreenAwake()
      let saved = false
      if (recordingUri) {
        try {
          const audioBase64 = await readAsStringAsync(recordingUri, { encoding: EncodingType.Base64 })
          if (audioBase64.length >= 1000) {
            await uploadMosqueAzanRecording(mosqueId, {
              audioBase64,
              mime: 'audio/aac',
              prayerName: prayerRef.current,
            })
            saved = true
          }
        } catch {
          saved = false
        } finally {
          await deleteAsync(recordingUri, { idempotent: true }).catch(() => {})
        }
      }
      if (!overElsewhere) await stopMosqueAzan(mosqueId)
      await refreshLiveSessions()
      setLive(false)
      setHint(
        auto && !overElsewhere
          ? t('cast.autoStopped')
          : saved
            ? t('live.lastSaved')
            : recordingUri
              ? t('live.lastSaveFail')
              : t('cast.stopped'),
      )
      if (auto && !overElsewhere) showToast(t('cast.autoStopped'))
    } catch (e) {
      setError(e instanceof Error ? e.message : t('cast.stopFail'))
    } finally {
      setBusy(false)
    }
  }, [mosqueId, t])

  const onStop = useCallback(() => stopBroadcast(false), [stopBroadcast])

  /** App owner only: ends another person's broadcast. */
  const onStopOther = useCallback(async () => {
    if (!mosqueId) return
    setError('')
    try {
      await stopMosqueAzan(mosqueId, true)
      await syncLive()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('cast.stopFail'))
    }
  }, [mosqueId, syncLive, t])

  const autoStopRef = useRef<(overElsewhere?: boolean) => Promise<void>>(async () => {})
  autoStopRef.current = async (overElsewhere = false) => {
    // Already stopping, by hand or by itself.
    if (!detectorRef.current) return
    await stopBroadcast(true, overElsewhere)
  }

  // Once a second: end the broadcast when the azan is over, and count down before that.
  useEffect(() => {
    if (!live) return
    const timer = setInterval(() => {
      const detector = detectorRef.current
      if (!detector) return
      if (detector.ended(Date.now())) void autoStopRef.current()
      else setStopsIn(detector.stopsIn(Date.now()))
    }, 1000)
    return () => clearInterval(timer)
  }, [live])

  // Tell the server this phone or computer is still broadcasting.
  useEffect(() => {
    if (!live || !mosqueId) return
    let waiting = false
    const timer = setInterval(() => {
      const sessionId = sessionIdRef.current
      if (waiting || !detectorRef.current || !sessionId) return
      waiting = true
      beatMosqueAzan(mosqueId, sessionId)
        .then((stillLive) => {
          if (!stillLive && sessionIdRef.current === sessionId) void autoStopRef.current(true)
        })
        .catch(() => {})
        .finally(() => {
          waiting = false
        })
    }, BEAT_MS)
    return () => clearInterval(timer)
  }, [live, mosqueId])

  return {
    live,
    other,
    onStopOther,
    /** Who already gave this prayer's azan, or already alerted followers; null when nobody did. */
    givenFor: (name?: BroadcastPrayer) => doneFor(done?.given, name),
    alertedFor: (name?: BroadcastPrayer) => doneFor(done?.alerted, name),
    loadDone,
    askAgain,
    cancelAgain: () => setAskAgain(null),
    confirmAgain: () => {
      if (askAgain) void onStart(askAgain.prayer as BroadcastPrayer, true)
    },
    /** Seconds until a quiet broadcast stops by itself, or null. */
    stopsIn: live ? stopsIn : null,
    busy,
    error,
    setError,
    hint,
    elapsed,
    prayer,
    setPrayer,
    onStart,
    onStop,
    syncLive,
    nativeAgora: isAgoraNativeAvailable(),
  }
}
