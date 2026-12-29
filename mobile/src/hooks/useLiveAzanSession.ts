import { useEffect, useState } from 'react'
import {
  getEndedAzan,
  getLiveSession,
  isMosqueLive,
  subscribeLiveSessions,
} from '@/src/store/liveAzanSessions'
import type { EndedAzan, LiveAzanSession } from '@/src/services/api'

/** True while the given mosque is broadcasting azan live (backed by polling store). */
export function useMosqueLive(mosqueId: string): boolean {
  const [live, setLive] = useState(() => isMosqueLive(mosqueId))
  useEffect(() => {
    const update = () => setLive(isMosqueLive(mosqueId))
    update()
    return subscribeLiveSessions(update)
  }, [mosqueId])
  return live
}

/** The live session for a mosque, or null. */
export function useLiveSession(mosqueId: string): LiveAzanSession | null {
  const [session, setSession] = useState(() => getLiveSession(mosqueId))
  useEffect(() => {
    const update = () => setSession(getLiveSession(mosqueId))
    update()
    return subscribeLiveSessions(update)
  }, [mosqueId])
  return session
}

/** The last azan this mosque gave live in the past hours, or null. */
export function useEndedAzan(mosqueId: string): EndedAzan | null {
  const [ended, setEnded] = useState(() => getEndedAzan(mosqueId))
  useEffect(() => {
    const update = () => setEnded(getEndedAzan(mosqueId))
    update()
    return subscribeLiveSessions(update)
  }, [mosqueId])
  return ended
}
