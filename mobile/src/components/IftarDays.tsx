import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import { localeOf } from '@/src/hooks/useMosqueEvents'
import { plusDays } from '@/src/utils/ramadanDates'

export type IftarDay = 'free' | 'part' | 'taken' | 'past'

/** "Day 10 · Thu, 18 Feb" in the app language. */
export function useIftarDayText() {
  const { t, digits, language } = useLanguage()
  return (start: Date, day: number) =>
    `${t('ramadan.dayNo', { day: digits(day) })} · ${digits(
      plusDays(start, day - 1).toLocaleDateString(localeOf(language), { weekday: 'short', day: 'numeric', month: 'short' }),
    )}`
}

/** Every day of Ramadan as a small square. `canPick` says which ones can be tapped. */
export function IftarDays({
  start,
  days,
  stateOf,
  canPick,
  picked,
  onPick,
}: {
  start: Date
  days: number
  stateOf: (day: number) => IftarDay
  canPick: (state: IftarDay) => boolean
  picked: number
  onPick: (day: number) => void
}) {
  const styles = useStyles()
  const { t, digits } = useLanguage()
  const dayText = useIftarDayText()
  return (
    <>
      <View style={styles.grid}>
        {Array.from({ length: days }, (_, i) => i + 1).map((day) => {
          const state = stateOf(day)
          const on = picked === day
          const off = !canPick(state)
          return (
            <View key={day} style={styles.cell}>
              <Pressable
                onPress={() => onPick(day)}
                disabled={off}
                accessibilityRole="button"
                aria-selected={on}
                accessibilityLabel={`${dayText(start, day)}, ${t(state === 'free' ? 'give.free' : state === 'part' ? 'give.part' : 'give.taken')}`}
                style={({ pressed }) => [
                  styles.day,
                  state === 'part' && styles.part,
                  (state === 'taken' || state === 'past') && styles.taken,
                  state === 'past' && styles.past,
                  on && styles.on,
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.text, (state === 'taken' || state === 'past') && styles.takenText, on && styles.onText]}>{digits(day)}</Text>
              </Pressable>
            </View>
          )
        })}
      </View>
      <View style={styles.legend}>
        {(['free', 'part', 'taken'] as const).map((state) => (
          <View key={state} style={styles.key}>
            <View style={[styles.swatch, state === 'part' && styles.part, state === 'taken' && styles.taken]} />
            <Text style={styles.keyText}>{t(`give.${state}`)}</Text>
          </View>
        ))}
      </View>
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  return {
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, marginHorizontal: -3 },
    cell: { width: '14.28%', padding: 3 },
    day: { minHeight: 42, borderRadius: 12, borderWidth: 1.5, borderColor: paper.faint, alignItems: 'center', justifyContent: 'center' },
    part: { backgroundColor: dark ? '#17382F' : '#E3EFEA', borderColor: dark ? '#9FE0C8' : '#1B5E52' },
    taken: { backgroundColor: paper.chip, borderColor: paper.chip },
    past: { opacity: 0.5 },
    on: { backgroundColor: paper.ink, borderColor: paper.ink },
    pressed: { opacity: 0.7 },
    text: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink },
    takenText: { color: paper.muted },
    onText: { color: paper.onInk },
    legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 8 },
    key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    swatch: { width: 14, height: 14, borderRadius: 5, borderWidth: 1.5, borderColor: paper.faint },
    keyText: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, color: paper.muted },
  }
})
