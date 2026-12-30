import { useFocusEffect } from 'expo-router'
import { useCallback, useState, useSyncExternalStore } from 'react'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { useWeekdays } from '@/src/hooks/useRamadanBoards'
import { fetchClasses, fetchMyClassRequests, type ClassForm, type MosqueClass, type MyClassRequest } from '@/src/services/classes'

/** One list for the mosque page and the nearby page. */
let state: { classes: MosqueClass[] | null; failed: boolean } = { classes: null, failed: false }
const listeners = new Set<() => void>()
const publish = (next: typeof state) => {
  state = next
  listeners.forEach((fn) => fn())
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const read = () => state

export async function refreshClasses() {
  try {
    publish({ classes: await fetchClasses(), failed: false })
  } catch {
    publish({ ...state, failed: true })
  }
}

/** Classes at every mosque, and what this person asked for. Read again each time the page opens. */
export function useClasses() {
  const { user } = useAuth()
  const { classes, failed } = useSyncExternalStore(subscribe, read, read)
  const [mine, setMine] = useState<MyClassRequest[]>([])
  const signedIn = Boolean(user)
  useFocusEffect(
    useCallback(() => {
      let alive = true
      void refreshClasses()
      if (!signedIn) setMine([])
      else
        fetchMyClassRequests()
          .then((rows) => alive && setMine(rows))
          .catch(() => {})
      return () => {
        alive = false
      }
    }, [signedIn]),
  )
  return { classes, failed, mine, setMine, signedIn }
}

/** "Children, age 6 to 12" and "Mon, Tue · after Asr · Free" in the app language. */
export function useClassText() {
  const { t, prayerName, formatClock, digits } = useLanguage()
  const names = useWeekdays()
  return useCallback(
    (item: ClassForm) => {
      const age =
        item.ageFrom && item.ageTo
          ? t('class.ages', { from: item.ageFrom, to: item.ageTo })
          : item.ageFrom
            ? t('class.agesFrom', { from: item.ageFrom })
            : item.ageTo
              ? t('class.agesTo', { to: item.ageTo })
              : ''
      return {
        who: [t(`class.for.${item.audience}`), age].filter(Boolean).join(' · '),
        when: [
          item.days.length === 7 ? t('board.everyDay') : item.days.map((day) => names[day]).join(', '),
          item.afterPrayer ? t('class.after', { prayer: prayerName(item.afterPrayer) }) : formatClock(item.startTime),
        ].join(' · '),
        fee: item.fee ? t('class.perMonth', { amount: `₹${digits(item.fee.toLocaleString('en-IN'))}` }) : t('class.free'),
      }
    },
    [t, prayerName, formatClock, digits, names],
  )
}
