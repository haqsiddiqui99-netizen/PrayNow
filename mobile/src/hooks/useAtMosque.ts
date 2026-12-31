import AsyncStorage from '@react-native-async-storage/async-storage'
import type { LocationObject } from 'expo-location'
import { useCallback, useEffect, useRef, useState } from 'react'
import { readCachedMosques } from '@/src/hooks/useMosques'
import { readGate } from '@/src/services/mosquePins'
import { listenForPositions } from '@/src/store/positionFeed'
import type { Mosque } from '@/src/types'
import { placeAtMosque, type Fix } from '@/src/utils/atMosque'
import { needsBoardTimes } from '@/src/utils/boardTimes'
import { getLivePrayerInfo } from '@/src/utils/prayerSchedule'

const KEY = 'praynow.here.v1'
const HIDE_MS = 30 * 24 * 60 * 60_000
/** An older position could be from before the walk home. */
const FRESH_MS = 60_000
const BETTER_FIX_EVERY_MS = 5 * 60_000
/** The first start may have no list of mosques yet. */
const LIST_WAIT_MS = 5000

/** `shown` holds the namaz a mosque was last shown for, `hidden` until when it stays away, `asked` those whose times it asked for. */
type Memory = { shown: Record<string, string>; hidden: Record<string, number>; asked: Record<string, boolean> }
let memory: Promise<Memory> | null = null
const recall = (): Promise<Memory> =>
  (memory ??= AsyncStorage.getItem(KEY)
    .then((raw): Memory => ({ shown: {}, hidden: {}, asked: {}, ...(raw ? (JSON.parse(raw) as Partial<Memory>) : {}) }))
    .catch((): Memory => ({ shown: {}, hidden: {}, asked: {} })))
const keep = (next: Memory) => {
  memory = Promise.resolve(next)
  void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {})
}

/** Once for each namaz of each day. */
function namazNow(now = new Date()) {
  const { current, next } = getLivePrayerInfo(now)
  return `${now.toDateString()} ${current?.name ?? next.name}`
}

/**
 * The mosque the person is at while the app is open, or two or three when they are side by side.
 * Worked out on the phone; the position is not sent anywhere for this.
 */
export function useAtMosque() {
  const [here, setHere] = useState<Mosque[]>([])
  /** Its times are missing or old, and this person was not asked for them before. */
  const [ask, setAsk] = useState(false)
  const betterAt = useRef(0)
  const latest = useRef(0)

  useEffect(() => {
    let stopped = false
    const check = async (fix: Fix) => {
      const run = ++latest.current
      let mosques = await readCachedMosques()
      if (!mosques.length) {
        await new Promise((resolve) => setTimeout(resolve, LIST_WAIT_MS))
        mosques = await readCachedMosques()
      }
      const saved = await recall()
      if (stopped || run !== latest.current) return
      const place = placeAtMosque(fix, mosques)
      if (place.weak) {
        if (Date.now() - betterAt.current < BETTER_FIX_EVERY_MS) return
        betterAt.current = Date.now()
        const better = await readGate().catch(() => 'weak' as const)
        if (typeof better === 'object' && !stopped && run === latest.current) void check({ ...better, speed: null })
        return
      }
      const namaz = namazNow()
      const wanted = place.mosques.filter(({ id }) => !(saved.hidden[id] > Date.now()))
      setAsk(wanted.length === 1 && needsBoardTimes(wanted[0]) && !saved.asked[wanted[0].id])
      // Positions keep coming while it is on screen; the same mosque must not take it away or change it.
      setHere((now) => (now.some((mosque) => wanted.some(({ id }) => id === mosque.id)) ? now : wanted.every(({ id }) => saved.shown[id] !== namaz) ? wanted : []))
    }
    const stop = listenForPositions(({ coords, timestamp }: LocationObject) => {
      if (Date.now() - timestamp > FRESH_MS) return
      void check({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, speed: coords.speed })
    })
    return () => {
      stopped = true
      stop()
    }
  }, [])

  const close = useCallback(() => setHere([]), [])
  /** Called once it is really on screen. */
  const markShown = useCallback((mosques: Mosque[], asked: boolean) => {
    const namaz = namazNow()
    void recall().then((saved) =>
      keep({
        ...saved,
        shown: { ...saved.shown, ...Object.fromEntries(mosques.map(({ id }) => [id, namaz])) },
        asked: asked ? { ...saved.asked, [mosques[0].id]: true } : saved.asked,
      }),
    )
  }, [])
  /** For someone who lives or works next to it. */
  const hide = useCallback((mosques: Mosque[]) => {
    setHere([])
    void recall().then((saved) => keep({ ...saved, hidden: { ...saved.hidden, ...Object.fromEntries(mosques.map(({ id }) => [id, Date.now() + HIDE_MS])) } }))
  }, [])

  return { here, ask, close, markShown, hide }
}
