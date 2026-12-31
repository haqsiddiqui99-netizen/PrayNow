import { Ionicons } from '@expo/vector-icons'
import { useCallback, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { CompactTime } from '@/src/components/PrayerTimeFields'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useEidDay } from '@/src/hooks/useEid'
import { localeOf } from '@/src/hooks/useMosqueEvents'
import { useWeekdays } from '@/src/hooks/useRamadanBoards'
import type { NikahPrayer, NikahWhen } from '@/src/services/nikah'
import { dayOf } from '@/src/utils/ramadanDates'

const MONTHS_AHEAD = 12
export const EMPTY_WHEN: NikahWhen = { day: '', afterPrayer: 'asr', startTime: '11:00 AM' }

const two = (n: number) => String(n).padStart(2, '0')
export const ymdOf = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
const isFriday = (day: string) => Boolean(day) && dayOf(day).getDay() === 5

/** "Sun, 14 February · after Asr" in the app language. */
export function useNikahWhen() {
  const { t, prayerName, formatClock } = useLanguage()
  const eidDay = useEidDay()
  return useCallback(
    ({ day, afterPrayer, startTime }: NikahWhen) =>
      `${eidDay(day)} · ${afterPrayer ? t('class.after', { prayer: prayerName(afterPrayer) }) : formatClock(startTime)}`,
    [t, prayerName, formatClock, eidDay],
  )
}

/** A month at a time, from tomorrow up to a year ahead. `off` days are crossed out, and can be tapped only when `offTaps` is set. */
export function DayPicker({ value, off, taken = [], offTaps = false, onPick }: { value: string; off: string[]; taken?: string[]; offTaps?: boolean; onPick: (day: string) => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, language, digits } = useLanguage()
  const eidDay = useEidDay()
  const weekdays = useWeekdays()
  const [now] = useState(() => new Date())
  const start = value ? dayOf(value) : now
  const [month, setMonth] = useState((start.getFullYear() - now.getFullYear()) * 12 + start.getMonth() - now.getMonth())
  const first = new Date(now.getFullYear(), now.getMonth() + month, 1)
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const from = ymdOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  const until = ymdOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 364))
  const cells = [...Array<null>(first.getDay()).fill(null), ...Array.from({ length: count }, (_, i) => ymdOf(new Date(first.getFullYear(), first.getMonth(), i + 1)))]
  const arrow = (by: number, icon: 'chevron-back' | 'chevron-forward', label: string) => {
    const stop = by < 0 ? month <= 0 : month >= MONTHS_AHEAD
    return (
      <Pressable onPress={() => setMonth(month + by)} disabled={stop} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={[styles.arrow, stop && styles.dim]}>
        <Ionicons name={icon} size={18} color={paper.ink} />
      </Pressable>
    )
  }
  return (
    <View style={styles.calendar}>
      <View style={styles.between}>
        {arrow(-1, 'chevron-back', t('nikah.prevMonth'))}
        <Text style={styles.month}>{digits(first.toLocaleDateString(localeOf(language), { month: 'long', year: 'numeric' }))}</Text>
        {arrow(1, 'chevron-forward', t('nikah.nextMonth'))}
      </View>
      <View style={styles.grid}>
        {weekdays.map((name) => (
          <View key={name} style={styles.cell}>
            <Text style={styles.weekday} numberOfLines={1}>
              {name}
            </Text>
          </View>
        ))}
        {cells.map((day, i) => {
          if (!day) return <View key={`empty-${i}`} style={styles.cell} />
          const crossed = off.includes(day) || taken.includes(day)
          const past = day < from || day > until
          const stop = past || (offTaps ? taken.includes(day) : crossed)
          const on = day === value
          return (
            <View key={day} style={styles.cell}>
              <Pressable
                onPress={() => onPick(day)}
                disabled={stop}
                accessibilityRole="button"
                aria-selected={on}
                aria-disabled={stop}
                accessibilityLabel={`${eidDay(day)}${crossed ? `, ${t('nikah.notFree')}` : ''}`}
                style={[styles.day, !past && !crossed && styles.free, on && styles.on]}>
                <Text style={[styles.dayText, past && styles.past, crossed && styles.crossed, on && styles.onText]}>{digits(Number(day.slice(8)))}</Text>
              </Pressable>
            </View>
          )
        })}
      </View>
    </View>
  )
}

/** The day, and the namaz or the time it follows. */
export function WhenFields({ value, busy, onChange }: { value: NikahWhen; busy: string[]; onChange: (next: NikahWhen) => void }) {
  const styles = useStyles()
  const { t, prayerName } = useLanguage()
  const noon: NikahPrayer = isFriday(value.day) ? 'juma' : 'dhuhr'
  const pick = (day: string) => {
    // On Friday Juma takes the place of Dhuhr.
    const swap = value.afterPrayer === 'dhuhr' || value.afterPrayer === 'juma'
    onChange({ ...value, day, afterPrayer: swap ? (isFriday(day) ? 'juma' : 'dhuhr') : value.afterPrayer })
  }
  const times: [NikahWhen['afterPrayer'], string][] = [
    ...(['fajr', noon, 'asr', 'maghrib', 'isha'] as const).map((id): [NikahPrayer, string] => [id, t('class.after', { prayer: prayerName(id) })]),
    ['', t('class.otherTime')],
  ]
  return (
    <>
      <DayPicker value={value.day} off={busy} onPick={pick} />
      <Text style={styles.hint}>{t('nikah.crossed')}</Text>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {times.map(([id, label]) => {
          const on = value.afterPrayer === id
          return (
            <Pressable key={id || 'other'} onPress={() => onChange({ ...value, afterPrayer: id })} accessibilityRole="radio" aria-checked={on} style={[styles.chip, on && styles.on]}>
              <Text style={[styles.chipText, on && styles.onText]}>{label}</Text>
            </Pressable>
          )
        })}
      </View>
      {value.afterPrayer === '' ? (
        <View style={styles.row}>
          <Text style={styles.rowText}>{t('class.startsAt')}</Text>
          <CompactTime required periodHint="AM" label={t('class.startsAt')} value={value.startTime} onChange={(startTime) => onChange({ ...value, startTime })} />
        </View>
      ) : null}
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    calendar: { marginTop: 12 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    arrow: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    month: { ...bold, fontSize: 15, color: paper.ink },
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
    cell: { width: '14.28%', padding: 2, alignItems: 'center', justifyContent: 'center' },
    weekday: { ...med, fontSize: 11.5, color: paper.muted },
    day: { width: '100%', height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    free: { backgroundColor: dark ? '#17382F' : '#E3EFEA' },
    dayText: { ...bold, fontSize: 14, color: paper.ink },
    past: { color: paper.faint },
    crossed: { color: paper.muted, textDecorationLine: 'line-through' },
    on: { backgroundColor: paper.ink },
    onText: { color: paper.onInk },
    hint: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    chipText: { ...bold, fontSize: 13.5, color: paper.ink },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
    rowText: { ...med, flex: 1, fontSize: 14.5, color: paper.ink },
    dim: { opacity: 0.35 },
  }
})
