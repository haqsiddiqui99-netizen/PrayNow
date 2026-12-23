import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { DatePickerSheet } from '@/src/components/DatePickerSheet'
import { CompactTime } from '@/src/components/PrayerTimeFields'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { localeOf } from '@/src/hooks/useMosqueEvents'
import type { TranslationKey } from '@/src/i18n/translations'
import { parseClockTime } from '@/src/utils/clockTime'

type Choice = 'today' | 'tomorrow' | 'date' | 'none'

/** Until when a need shows. `choice` is empty until the mosque admin picks one. */
export type NeedUntil = { choice: Choice | ''; day: Date; time: string }

const END_OF_DAY = '11:59 PM'

function dayFromNow(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  date.setHours(0, 0, 0, 0)
  return date
}

export const emptyUntil = (): NeedUntil => ({ choice: '', day: dayFromNow(0), time: END_OF_DAY })

/** The form filled with a saved end time. A time that has passed starts again from today. */
export function untilFrom(endsAt: string | null | undefined): NeedUntil {
  if (!endsAt) return emptyUntil()
  const at = new Date(endsAt)
  const hours = at.getHours()
  const time = `${hours % 12 || 12}:${String(at.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
  const day = new Date(at)
  day.setHours(0, 0, 0, 0)
  if (at.getTime() <= Date.now()) return emptyUntil()
  const choice = day.getTime() === dayFromNow(0).getTime() ? 'today' : day.getTime() === dayFromNow(1).getTime() ? 'tomorrow' : 'date'
  return { choice, day, time }
}

/** The end time to save, null for no end, or what is wrong with it. */
export function readUntil(until: NeedUntil): { endsAt: string | null } | { error: TranslationKey } {
  if (!until.choice) return { error: 'needs.untilChoose' }
  if (until.choice === 'none') return { endsAt: null }
  const at = until.choice === 'today' ? dayFromNow(0) : until.choice === 'tomorrow' ? dayFromNow(1) : new Date(until.day)
  const clock = parseClockTime(until.time)
  at.setHours((clock.hour % 12) + (clock.period === 'PM' ? 12 : 0), clock.minute, 0, 0)
  return at.getTime() > Date.now() ? { endsAt: at.toISOString() } : { error: 'needs.untilPast' }
}

/** "Show until": today, tomorrow, another date or no end, with the time. */
export function NeedUntilField({
  value,
  onChange,
}: {
  value: NeedUntil
  /** Given a function, so a time saved while a chip is tapped is not lost. */
  onChange: (update: (prev: NeedUntil) => NeedUntil) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, language, digits } = useLanguage()
  const [calendarOpen, setCalendarOpen] = useState(false)
  const dark = mode === 'dark'
  const onInk = dark ? '#0F1F2E' : '#FFFFFF'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'

  const pick = (choice: Choice) => (choice === 'date' ? setCalendarOpen(true) : onChange((prev) => ({ ...prev, choice })))
  const dateLabel =
    value.choice === 'date'
      ? digits(value.day.toLocaleDateString(localeOf(language), { weekday: 'short', day: 'numeric', month: 'short' }))
      : t('mevent.pickDate')
  const options: { id: Choice; label: string }[] = [
    { id: 'today', label: t('cal.today') },
    { id: 'tomorrow', label: t('cal.tomorrow') },
    { id: 'date', label: dateLabel },
    { id: 'none', label: t('needs.untilNone') },
  ]

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('needs.until')}</Text>
      <Text style={styles.hint}>{t(value.choice === 'none' ? 'needs.untilNoneHint' : 'needs.untilHint')}</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('needs.until')}>
        {options.map((option) => {
          const on = value.choice === option.id
          return (
            <Pressable
              key={option.id}
              onPress={() => pick(option.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[styles.chip, on && styles.chipOn]}>
              {option.id === 'date' ? <Ionicons name="calendar-outline" size={14} color={on ? onInk : ink} /> : null}
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{option.label}</Text>
            </Pressable>
          )
        })}
      </View>
      {value.choice && value.choice !== 'none' ? (
        <View style={styles.timeRow}>
          <Text style={styles.timeLabel}>{t('needs.untilTime')}</Text>
          <CompactTime
            value={value.time}
            periodHint="PM"
            label={t('needs.untilTime')}
            required
            onChange={(time) => onChange((prev) => ({ ...prev, time }))}
          />
        </View>
      ) : null}
      <DatePickerSheet
        visible={calendarOpen}
        value={value.day}
        title={t('needs.until')}
        minDate={dayFromNow(0)}
        maxDate={dayFromNow(365)}
        onPick={(day) => {
          onChange((prev) => ({ ...prev, choice: 'date', day }))
          setCalendarOpen(false)
        }}
        onClose={() => setCalendarOpen(false)}
      />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  return {
    wrap: { marginTop: 14 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: ink, marginHorizontal: 4 },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: muted, marginHorizontal: 4, marginTop: 2 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: chip },
    chipOn: { backgroundColor: ink },
    chipText: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, color: ink },
    chipTextOn: { color: dark ? '#0F1F2E' : '#FFFFFF' },
    timeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, marginHorizontal: 4 },
    timeLabel: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, color: ink },
  }
})
