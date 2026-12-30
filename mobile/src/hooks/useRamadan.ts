import { useEffect, useMemo, useState } from 'react'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { jamatMinutes, useRamadanStamp } from '@/src/hooks/useEid'
import { useSharedNow } from '@/src/hooks/useSharedNow'
import { fetchCityDays } from '@/src/services/api'
import { dateKey } from '@/src/services/prayerTracker'
import { sunShift } from '@/src/utils/haramainTimes'
import { daysUntil, startOfDay } from '@/src/utils/hijriCalendar'
import { plusDays, ramadanDayOf, ramadanFrom } from '@/src/utils/ramadanDates'

/** Minutes from midnight. */
export type RamadanRow = { day: number; date: Date; sehri: number; iftar: number }

/** The Ramadan running or coming, and which day today is (0 before it starts). */
export function useRamadan() {
  const stamp = useRamadanStamp()
  const now = useSharedNow()
  const today = startOfDay(now).getTime()
  return useMemo(() => {
    const date = new Date(today)
    const span = ramadanFrom(date)
    return { span, today: date, day: ramadanDayOf(date), tonight: ramadanDayOf(plusDays(date, 1)), left: daysUntil(span.start, date) }
    // The stamp stands for the dates `ramadanFrom` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, stamp])
}

/** Sehri and iftar for every day. The city's calendar where it has the day, otherwise worked out from today's times and the sun. */
export function useRamadanTable(): RamadanRow[] {
  const { config } = useCityPrayer()
  const { span, today } = useRamadan()
  const from = span.start.getTime()
  const count = daysUntil(span.last, span.start) + 1
  const [saved, setSaved] = useState<{ city: string; days: Map<string, { sehri: number; iftar: number }> }>({ city: '', days: new Map() })

  useEffect(() => {
    let alive = true
    const start = new Date(from)
    fetchCityDays(config.city, dateKey(start), dateKey(plusDays(start, count - 1)))
      .then((rows) => {
        if (!alive) return
        const days = new Map<string, { sehri: number; iftar: number }>()
        for (const row of rows) {
          const sehri = jamatMinutes(row.sehriEnd)
          const iftar = jamatMinutes(row.schedule.find((slot) => slot.name === 'Maghrib')?.start ?? '')
          if (sehri && iftar) days.set(row.date, { sehri, iftar })
        }
        setSaved({ city: config.city, days })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [config.city, from, count])

  return useMemo(() => {
    const now = {
      sehri: jamatMinutes(config.nightTimings.sehri.end),
      iftar: jamatMinutes(config.prayerSchedule.find((slot) => slot.name === 'Maghrib')?.start ?? ''),
    }
    const place = { lat: config.lat, lng: config.lng }
    const start = new Date(from)
    return Array.from({ length: count }, (_, i) => {
      const date = plusDays(start, i)
      const away = daysUntil(date, today)
      // Today reads the same as on Home.
      const row = away === 0 ? now : saved.city === config.city ? saved.days.get(dateKey(date)) : undefined
      const moved = (moment: 'fajr' | 'sunset') => Math.round(sunShift(place, today, away, moment) / 60_000) - away * 1440
      return {
        day: i + 1,
        date,
        sehri: row?.sehri ?? now.sehri + moved('fajr'),
        iftar: row?.iftar ?? now.iftar + moved('sunset'),
      }
    })
  }, [config, saved, from, count, today])
}

/** The next moment of the fast, or null when none is near. `row` is the day whose times to show. */
export function useNextFastMoment(table: RamadanRow[]) {
  const now = useSharedNow()
  const { day, tonight } = useRamadan()
  const minute = now.getHours() * 60 + now.getMinutes()
  const row = day ? table[day - 1] : undefined
  if (row && minute < row.sehri) return { which: 'sehri' as const, left: row.sehri - minute, row }
  if (row && minute < row.iftar) return { which: 'iftar' as const, left: row.iftar - minute, row }
  const next = tonight ? table[tonight - 1] : undefined
  // The evening before the first fast counts too.
  if (next && (row || minute >= next.iftar)) return { which: 'sehri' as const, left: next.sehri + 1440 - minute, row: next }
  return null
}

