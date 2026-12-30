import { useCallback, useMemo } from 'react'
import { useLanguage } from '@/src/context/LanguageContext'
import { useEid } from '@/src/hooks/useEid'
import { localeOf } from '@/src/hooks/useMosqueEvents'
import type { MosqueBoard, RamadanBoard } from '@/src/services/ramadanBoard'
import { daysUntil } from '@/src/utils/hijriCalendar'
import { dayOf } from '@/src/utils/ramadanDates'

const NONE: MosqueBoard[] = []

/** What mosques offer this Ramadan. Empty outside the days around it. */
export function useRamadanBoards(): MosqueBoard[] {
  const { data } = useEid()
  // An answer kept on the phone from before stops showing by itself after Eid.
  return data?.boards && data.ramadan && daysUntil(dayOf(data.ramadan.eid)) >= 0 ? data.boards : NONE
}

/** "Sun, Fri" in the app language. */
export function useWeekdays() {
  const { language } = useLanguage()
  const names = useMemo(
    // 1 January 2023 was a Sunday.
    () => Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(localeOf(language), { weekday: 'short' })),
    [language],
  )
  return names
}

/** "Every day · All welcome" */
export function useIftarText() {
  const { t } = useLanguage()
  const names = useWeekdays()
  return useCallback(
    (board: RamadanBoard) => ({
      when: board.iftar === 'daily' ? t('board.everyDay') : board.iftarDays.map((day) => names[day]).join(', '),
      who: t(IFTAR_FOR[board.iftarFor]),
    }),
    [t, names],
  )
}

export const IFTAR_FOR = { all: 'board.forAll', travellers: 'board.forTravellers', needy: 'board.forNeedy' } as const
export const STAY = { ten: 'itikaf.ten', some: 'itikaf.some' } as const
