import { Ionicons } from '@expo/vector-icons'
import { useEffect, useMemo, useState } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { localeOf } from '@/src/hooks/useMosqueEvents'

const F = {
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

function startOfDay(date: Date): Date {
  const day = new Date(date)
  day.setHours(0, 0, 0, 0)
  return day
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** Month calendar in a bottom sheet. Days before `minDate` or after `maxDate` can't be picked. */
export function DatePickerSheet({
  visible,
  value,
  title,
  minDate,
  maxDate,
  onPick,
  onClose,
}: {
  visible: boolean
  value: Date
  title: string
  minDate: Date
  maxDate: Date
  onPick: (date: Date) => void
  onClose: () => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { language, digits } = useLanguage()
  const locale = localeOf(language)
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'

  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1))
  useEffect(() => {
    if (visible) setMonth(new Date(value.getFullYear(), value.getMonth(), 1))
  }, [visible, value])

  const min = startOfDay(minDate)
  const max = startOfDay(maxDate)
  const today = startOfDay(new Date())
  const canPrev = new Date(month.getFullYear(), month.getMonth(), 0) >= min
  const canNext = new Date(month.getFullYear(), month.getMonth() + 1, 1) <= max

  const weekdays = useMemo(() => {
    // 4 Jan 1970 was a Sunday.
    return Array.from({ length: 7 }, (_, i) => new Date(1970, 0, 4 + i).toLocaleDateString(locale, { weekday: 'narrow' }))
  }, [locale])

  const cells = useMemo(() => {
    const lead = month.getDay()
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    const out: (Date | null)[] = Array.from({ length: lead }, () => null)
    for (let day = 1; day <= count; day++) out.push(new Date(month.getFullYear(), month.getMonth(), day))
    while (out.length % 7) out.push(null)
    return out
  }, [month])

  const shift = (by: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1))

  const insets = useSafeAreaInsets()

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <Text style={styles.title}>{title}</Text>
          <View style={styles.monthRow}>
            <Pressable
              hitSlop={10}
              disabled={!canPrev}
              onPress={() => shift(-1)}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              style={[styles.arrow, !canPrev && styles.off]}>
              <Ionicons name="chevron-back" size={18} color={ink} />
            </Pressable>
            <Text style={styles.month}>{digits(month.toLocaleDateString(locale, { month: 'long', year: 'numeric' }))}</Text>
            <Pressable
              hitSlop={10}
              disabled={!canNext}
              onPress={() => shift(1)}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              style={[styles.arrow, !canNext && styles.off]}>
              <Ionicons name="chevron-forward" size={18} color={ink} />
            </Pressable>
          </View>

          <View style={styles.grid}>
            {weekdays.map((name, i) => (
              <View key={`w${i}`} style={styles.cell}>
                <Text style={[styles.weekday, { color: muted }]}>{name}</Text>
              </View>
            ))}
            {cells.map((date, i) => {
              if (!date) return <View key={`e${i}`} style={styles.cell} />
              const disabled = date < min || date > max
              const selected = sameDay(date, value)
              const isToday = sameDay(date, today)
              return (
                <View key={date.toISOString()} style={styles.cell}>
                  <Pressable
                    disabled={disabled}
                    onPress={() => onPick(date)}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled }}
                    accessibilityLabel={date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
                    style={[styles.day, isToday && styles.dayToday, selected && styles.dayOn]}>
                    <Text style={[styles.dayText, disabled && styles.dayTextOff, selected && styles.dayTextOn]}>
                      {digits(String(date.getDate()))}
                    </Text>
                  </Pressable>
                </View>
              )
            })}
          </View>
        </View>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  return {
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.32)' },
    dismiss: { flex: 1 },
    sheet: {
      backgroundColor: dark ? '#121930' : '#FBFBFC',
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      paddingHorizontal: 18,
      paddingTop: 18,
    },
    title: { fontFamily: F.display, fontSize: 20, color: ink, letterSpacing: -0.3 },
    monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, marginBottom: 6 },
    arrow: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: dark ? '#1E2745' : '#EEF1F6',
    },
    off: { opacity: 0.3 },
    month: { fontFamily: F.bold, fontSize: 15, color: ink },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    cell: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
    weekday: { fontFamily: F.semi, fontSize: 12 },
    day: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
    dayToday: { borderWidth: 1.5, borderColor: ink },
    dayOn: { backgroundColor: ink, borderWidth: 0 },
    dayText: { fontFamily: F.semi, fontSize: 14, color: ink },
    dayTextOff: { color: muted, opacity: 0.45 },
    dayTextOn: { color: dark ? '#0F1F2E' : '#FFFFFF' },
  }
})
