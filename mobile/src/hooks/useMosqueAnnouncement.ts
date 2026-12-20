import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { deleteAsync, EncodingType, readAsStringAsync } from 'expo-file-system/legacy'
import { useLanguage } from '@/src/context/LanguageContext'
import { BEAT_MS, ensureMicPermission, holdScreenAwake, releaseScreenAwake } from '@/src/hooks/useAzanBroadcast'
import { AzanBroadcaster, isAgoraNativeAvailable } from '@/src/services/agoraClient'
import {
  ANNOUNCEMENT_SECONDS,
  deleteAnnouncement,
  fetchAnnouncementState,
  startAnnouncement,
  uploadAnnouncement,
  type AnnouncementState,
} from '@/src/services/announcements'
import { beatMosqueAzan, stopMosqueAzan } from '@/src/services/api'
import { recordingToBase64 } from '@/src/services/islamicChat'
import { refreshLiveSessions } from '@/src/store/liveAzanSessions'

/** The recording starts just after the sound does. Waiting for it keeps the first words in the voice note. */
const RECORDER_READY_MS = 900
const UPLOAD_RETRY_MS = 2000

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function readRecording(uri: string): Promise<{ audioBase64: string; mime: string }> {
  if (Platform.OS === 'web') return recordingToBase64(uri)
  return { audioBase64: await readAsStringAsync(uri, { encoding: EncodingType.Base64 }), mime: 'audio/aac' }
}

async function forgetRecording(uri: string) {
  if (Platform.OS === 'web') URL.revokeObjectURL(uri)
  else await deleteAsync(uri, { idempotent: true }).catch(() => {})
}

/** One minute live after the azan, saved as a voice note for followers who missed it. */
export function useMosqueAnnouncement(mosqueId: string | undefined, azanLive: boolean) {
  const { t } = useLanguage()
  const [state, setState] = useState<AnnouncementState>({ openUntil: null, last: null })
  const [phase, setPhase] = useState<'idle' | 'starting' | 'live' | 'saving'>('idle')
  const [secondsLeft, setSecondsLeft] = useState(ANNOUNCEMENT_SECONDS)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const broadcasterRef = useRef<AzanBroadcaster | null>(null)
  /** Set from the start call until the stop, so only one of the timer, the button and the server ends it. */
  const sessionRef = useRef<string | null>(null)
  const closedRef = useRef(false)
  const mosqueRef = useRef(mosqueId)
  mosqueRef.current = mosqueId

  const reload = useCallback(async () => {
    if (!mosqueId) return
    try {
      setState(await fetchAnnouncementState(mosqueId))
    } catch {
      /* the button stays as it was */
    }
  }, [mosqueId])

  // The end of the azan is what opens the 30 minutes.
  useEffect(() => {
    if (!azanLive) void reload()
  }, [azanLive, reload])

  useEffect(() => {
    closedRef.current = false
    return () => {
      closedRef.current = true
      const wasLive = sessionRef.current !== null
      sessionRef.current = null
      void broadcasterRef.current?.stop()
      broadcasterRef.current = null
      if (!wasLive) return
      releaseScreenAwake()
      if (mosqueRef.current) void stopMosqueAzan(mosqueRef.current).catch(() => {})
    }
  }, [])

  const stop = useCallback(
    async (overElsewhere = false) => {
      const sessionId = sessionRef.current
      if (!mosqueId || !sessionId) return
      sessionRef.current = null
      setPhase('saving')
      const uri = (await broadcasterRef.current?.stop().catch(() => null)) ?? null
      broadcasterRef.current = null
      releaseScreenAwake()
      // Ended first, so nobody waits in silence while the recording uploads.
      if (!overElsewhere) await stopMosqueAzan(mosqueId).catch(() => {})
      void refreshLiveSessions()
      let saved = false
      if (uri) {
        try {
          const recording = await readRecording(uri)
          await uploadAnnouncement(mosqueId, sessionId, recording).catch(async () => {
            await pause(UPLOAD_RETRY_MS)
            await uploadAnnouncement(mosqueId, sessionId, recording)
          })
          saved = true
        } catch {
          saved = false
        }
        await forgetRecording(uri)
      }
      if (saved) setNote(t('ann.sent'))
      else setError(t('ann.saveFail'))
      await reload()
      setPhase('idle')
    },
    [mosqueId, reload, t],
  )
  const stopRef = useRef(stop)
  stopRef.current = stop

  const start = useCallback(async () => {
    if (!mosqueId || phase !== 'idle') return
    setPhase('starting')
    setError('')
    setNote('')
    setSecondsLeft(ANNOUNCEMENT_SECONDS)
    let begun = false
    try {
      if (!isAgoraNativeAvailable()) throw new Error(t('cast.devOnly'))
      if (!(await ensureMicPermission())) throw new Error(t('cast.micNeeded'))
      const { session, agora } = await startAnnouncement(mosqueId)
      begun = true
      if (!agora.configured || !agora.appId) throw new Error(t('cast.notConfigured'))
      const broadcaster = new AzanBroadcaster()
      broadcasterRef.current = broadcaster
      await broadcaster.start(agora, { record: true, onExpired: () => void stopRef.current() })
      await pause(RECORDER_READY_MS)
      // The screen was closed meanwhile.
      if (closedRef.current || broadcasterRef.current !== broadcaster) {
        broadcasterRef.current = null
        await broadcaster.stop().catch(() => {})
        await stopMosqueAzan(mosqueId).catch(() => {})
        return
      }
      sessionRef.current = session.id
      await holdScreenAwake()
      setPhase('live')
      void refreshLiveSessions()
    } catch (e) {
      await broadcasterRef.current?.stop().catch(() => {})
      broadcasterRef.current = null
      if (begun) await stopMosqueAzan(mosqueId).catch(() => {})
      setError(e instanceof Error && e.message ? e.message : t('ann.startFail'))
      setPhase('idle')
      void reload()
    }
  }, [mosqueId, phase, reload, t])

  useEffect(() => {
    if (phase !== 'live') return
    const endsAt = Date.now() + ANNOUNCEMENT_SECONDS * 1000
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) void stopRef.current()
    }, 250)
    return () => clearInterval(timer)
  }, [phase])

  // Tell the server this phone or computer is still speaking.
  useEffect(() => {
    if (phase === 'idle' || phase === 'saving' || !mosqueId) return
    const timer = setInterval(() => {
      const sessionId = sessionRef.current
      if (!sessionId) return
      beatMosqueAzan(mosqueId, sessionId)
        .then((stillLive) => {
          if (!stillLive && sessionRef.current === sessionId) void stopRef.current(true)
        })
        .catch(() => {})
    }, BEAT_MS)
    return () => clearInterval(timer)
  }, [phase, mosqueId])

  const removeLast = useCallback(async () => {
    const sessionId = state.last?.sessionId
    if (!mosqueId || !sessionId) return
    setError('')
    setNote('')
    try {
      await deleteAnnouncement(mosqueId, sessionId)
      setNote(t('ann.deleted'))
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('ann.fail'))
    }
    await reload()
  }, [mosqueId, reload, state.last, t])

  return { ...state, phase, secondsLeft, note, error, start, stop, removeLast, reload }
}

export type MosqueAnnouncementControl = ReturnType<typeof useMosqueAnnouncement>
