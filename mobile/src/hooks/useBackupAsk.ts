import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { useAuth } from '@/src/context/AuthContext'
import { useStartBackup } from '@/src/hooks/useStartBackup'
import { findBackup, isWanted, loadBackup, offerShown, syncBackup, type Found } from '@/src/services/backup'
import { listenForTracker, loadTracker } from '@/src/services/prayerTracker'
import { markedDays } from '@/src/utils/records'

/** Worth keeping, and by then the app is used every day. */
const OFFER_DAYS = 7
const SETTLE_MS = 5000
/** Several changes in a row are saved together. */
const SAVE_AFTER_MS = 8000
/** Fasts, Quran and tasbih don't tell when they change. Nothing is sent when nothing did. */
const LOOK_EVERY_MS = 60_000

export type BackupAsk = { kind: 'restore'; found: Found } | { kind: 'offer'; days: number }

/** Keeps the backup up to date, and says when to ask about it: saved records after signing in, or once the offer to save them. */
export function useBackupAsk() {
  const { user, isReady } = useAuth()
  const userId = user?.id ?? null
  const start = useStartBackup()
  const [ask, setAsk] = useState<BackupAsk | null>(null)
  const close = useCallback(() => setAsk(null), [])
  const startRef = useRef(start)
  useEffect(() => {
    startRef.current = start
  }, [start])

  useEffect(() => {
    setAsk(null)
    if (!isReady) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const look = async () => {
      if (userId) {
        const found = await findBackup(userId)
        if (stopped) return
        if (found) return setAsk({ kind: 'restore', found })
      }
      const state = await loadBackup()
      if (stopped || (state.on && state.owner === userId)) return
      // A guest who signed in for this has already said yes.
      if (userId && isWanted(state)) {
        const result = await startRef.current(userId)
        if (result) showToast(result.text, result.ok ? 'checkmark-circle' : 'cloud-offline-outline')
        return
      }
      const days = state.offered ? 0 : markedDays(await loadTracker())
      if (!stopped && days >= OFFER_DAYS) setAsk((now) => now ?? { kind: 'offer', days })
    }
    const soon = () => {
      if (timer) clearTimeout(timer)
      // Without internet it is tried again the next time the app is opened.
      timer = setTimeout(() => void look().catch(() => {}), userId ? 1000 : SETTLE_MS)
    }
    soon()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') soon()
    })
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      sub.remove()
    }
  }, [userId, isReady])

  useEffect(() => {
    if (!userId) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const sync = (look: boolean) => void syncBackup(userId, look).catch(() => {})
    sync(true)
    const stop = listenForTracker(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => sync(false), SAVE_AFTER_MS)
    })
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync(true)
      else if (state === 'background') sync(false)
    })
    const every = setInterval(() => {
      if (AppState.currentState === 'active') sync(false)
    }, LOOK_EVERY_MS)
    return () => {
      stop()
      sub.remove()
      clearInterval(every)
      if (timer) clearTimeout(timer)
    }
  }, [userId])

  const shown = useCallback(() => void offerShown(), [])
  return { ask, close, shown }
}
