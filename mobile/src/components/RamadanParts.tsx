import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { MoonTag } from '@/src/components/EidParts'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import { useEidDay } from '@/src/hooks/useEid'
import { useRamadan } from '@/src/hooks/useRamadan'
import { fastsToMakeUp, loadFasts, madeUpFast, markFast, type FastMark, type FastStore } from '@/src/services/fastTracker'
import { dateKey } from '@/src/services/prayerTracker'
import { daysUntil } from '@/src/utils/hijriCalendar'
import { plusDays } from '@/src/utils/ramadanDates'

/** On Home in the days before Ramadan. Once it starts, the strip under the prayers leads to the page. */
export function RamadanHomeCard() {
  const styles = useStyles()
  const router = useRouter()
  const { t } = useLanguage()
  const { span, left } = useRamadan()
  const eidDay = useEidDay()
  if (left < 1 || left > 10) return null
  return (
    <View style={[styles.card, styles.homeCard]}>
      <View style={styles.head}>
        <Text style={styles.title}>{t('hijri.9')}</Text>
        <MoonTag confirmed={span.confirmed} />
      </View>
      <Text style={styles.sub}>{span.confirmed ? eidDay(span.start) : t('eid.moon', { day: eidDay(span.start) })}</Text>
      <Pressable onPress={() => router.push('/ramadan')} accessibilityRole="button" style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
        <Text style={styles.mainText}>{t('ramadan.seeTable')}</Text>
      </Pressable>
    </View>
  )
}

/** Fasts kept and missed this Ramadan, and those still to make up. Kept on this phone only. */
export function MyFasts() {
  const styles = useStyles()
  const { t, digits } = useLanguage()
  const { span, today, day } = useRamadan()
  const [store, setStore] = useState<FastStore>({ days: {}, madeUp: 0 })
  useFocusEffect(
    useCallback(() => {
      void loadFasts().then(setStore)
    }, []),
  )
  const owed = fastsToMakeUp(store)
  const count = daysUntil(span.last, span.start) + 1
  const dates = Array.from({ length: count }, (_, i) => plusDays(span.start, i))
  const kept = dates.filter((date) => store.days[dateKey(date)] === 'kept').length
  const mark = async (date: Date, value: FastMark | null) => setStore(await markFast(date, value))
  const now = store.days[dateKey(today)]
  if (!day && !owed) return null
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('fasts.title')}</Text>
      <Text style={styles.sub}>{day ? t('fasts.count', { kept, owed }) : t('fasts.owed', { owed })}</Text>
      {day ? (
        <>
          <Text style={styles.label}>{t('fasts.today')}</Text>
          <View style={styles.pair}>
            {(['kept', 'missed'] as const).map((value) => (
              <Pressable
                key={value}
                onPress={() => void mark(today, now === value ? null : value)}
                accessibilityRole="button"
                aria-pressed={now === value}
                style={[styles.choice, now === value && (value === 'kept' ? styles.kept : styles.missed)]}>
                <Text style={[styles.choiceText, now === value && (value === 'kept' ? styles.keptText : styles.missedText)]}>
                  {t(value === 'kept' ? 'fasts.yes' : 'fasts.no')}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.hint}>{t('fasts.hint')}</Text>
          <View style={styles.grid}>
            {dates.map((date, i) => {
              const value = store.days[dateKey(date)]
              const ahead = i + 1 > day
              return (
                <Pressable
                  key={i}
                  disabled={ahead}
                  // Kept, then missed, then empty again.
                  onPress={() => void mark(date, value === 'kept' ? 'missed' : value === 'missed' ? null : 'kept')}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('ramadan.dayNo', { day: i + 1 })}${value ? `, ${t(value === 'kept' ? 'fasts.kept' : 'fasts.missed')}` : ''}`}
                  style={styles.cell}>
                  <View style={[styles.dot, value === 'kept' && styles.kept, value === 'missed' && styles.missed, i + 1 === day && styles.dotToday, ahead && styles.ahead]}>
                    <Text style={[styles.dotText, value === 'kept' && styles.keptText, value === 'missed' && styles.missedText]}>{digits(i + 1)}</Text>
                  </View>
                </Pressable>
              )
            })}
          </View>
        </>
      ) : null}
      {owed ? (
        <Pressable onPress={() => void madeUpFast().then(setStore)} accessibilityRole="button" style={({ pressed }) => [styles.soft, pressed && styles.pressed]}>
          <Text style={styles.softText}>{t('fasts.madeUp')}</Text>
        </Pressable>
      ) : null}
      <Text style={styles.hint}>{t('fasts.private')}</Text>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    homeCard: { marginHorizontal: 14, marginTop: 12, marginBottom: 4 },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, color: paper.ink, flexShrink: 1 },
    sub: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 2 },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { ...bold, fontSize: 14.5, color: paper.onInk },
    pressed: { opacity: 0.8 },
    label: { ...bold, fontSize: 14.5, color: paper.ink, marginTop: 14 },
    pair: { flexDirection: 'row', gap: 8, marginTop: 8 },
    choice: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: paper.chip },
    choiceText: { ...bold, fontSize: 14, color: paper.ink },
    kept: { backgroundColor: '#1B5E52' },
    keptText: { color: '#FFFFFF' },
    missed: { backgroundColor: dark ? '#4A2420' : '#FBE3DC' },
    missedText: { color: dark ? '#FFB4AA' : '#8C1D18' },
    hint: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 12 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, marginHorizontal: -3 },
    cell: { width: `${100 / 7}%`, padding: 3 },
    dot: { minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: paper.chip },
    dotToday: { borderColor: paper.ink },
    ahead: { opacity: 0.45 },
    dotText: { ...bold, fontSize: 13, color: paper.ink },
    soft: { alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 999, backgroundColor: paper.chip, marginTop: 12 },
    softText: { ...bold, fontSize: 14, color: paper.ink },
  }
})
