import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { TimesCheckedTag } from '@/src/components/TimesCheck'
import { paperColors } from '@/src/constants/theme'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useJamaats } from '@/src/hooks/useJamaats'
import type { TranslationKey } from '@/src/i18n/translations'
import type { Mosque } from '@/src/types'
import { reachable, REACH_MODES, type Jamaat, type JamaatList, type ReachMode } from '@/src/utils/jamaats'
import { openGoogleMaps } from '@/src/utils/maps'

const MODE_LABEL = { walking: 'reach.walk', bike: 'reach.bike', driving: 'reach.car' } as const satisfies Record<ReachMode, TranslationKey>
const MODE_ICON = { walking: 'walk', bike: 'motorbike', driving: 'car' } as const

const directions = (mosque: Mosque, mode: ReachMode) => void openGoogleMaps(mosque, mode === 'walking' ? 'walking' : 'driving').catch(() => {})

/** "Leave in 9 min", "Leave now" or "Missed". */
export function LeaveTag({ row }: { row: Jamaat }) {
  const styles = useStyles()
  const { t, formatDuration } = useLanguage()
  const box = { soon: styles.tagSoon, now: styles.tagNow, missed: styles.tagMissed }[row.state]
  const text = { soon: styles.tagSoonText, now: styles.tagNowText, missed: styles.tagMissedText }[row.state]
  return (
    <View style={[styles.tag, box]}>
      <Text style={[styles.tagText, text]}>
        {row.state === 'soon' ? t('reach.leaveIn', { duration: formatDuration(row.left) }) : t(row.state === 'now' ? 'reach.leaveNow' : 'reach.missed')}
      </Text>
    </View>
  )
}

/** Shown when no jamaat nearby can be reached any more: until when the prayer itself can be prayed. */
export function PrayerEnds({ jamaats }: { jamaats: JamaatList }) {
  const styles = useStyles()
  const { t, prayerName, formatClock } = useLanguage()
  const { config } = useCityPrayer()
  const end = jamaats.prayer === 'Fajr' ? config.fajrNamazEnd : config.prayerSchedule.find((p) => p.name === jamaats.prayer)?.end
  if (!end) return null
  // Someone who missed Juma prays Dhuhr.
  return <Text style={styles.sub}>{t('reach.ends', { prayer: prayerName(jamaats.prayer), time: formatClock(end) })}</Text>
}

/** On Home around each jamaat: the nearest mosque someone can still reach. */
export function JamaatHomeCard({ mosques }: { mosques: Mosque[] }) {
  const styles = useStyles()
  const { mode: theme } = useTheme()
  const paper = paperColors(theme)
  const router = useRouter()
  const { t, prayerName, mosqueName, formatClock, digits } = useLanguage()
  const { jamaats, mode } = useJamaats(mosques)
  // The mosque shown after "Next option", kept by id because the order changes as time passes.
  const [picked, setPicked] = useState<string | null>(null)
  if (!jamaats) return null
  const options = reachable(jamaats)
  const index = Math.max(0, options.findIndex((row) => row.mosque.id === picked))
  const row = options[index]
  const prayer = prayerName(jamaats.juma ? 'Juma' : jamaats.prayer)
  const all = (
    <Pressable onPress={() => router.push('/jamaats')} accessibilityRole="button" style={styles.all}>
      <Text style={styles.allText}>{digits(t('reach.seeAll', { count: jamaats.list.length }))}</Text>
      <Ionicons name="chevron-forward" size={15} color={paper.muted} />
    </Pressable>
  )
  if (!row) {
    return (
      <View style={[styles.card, styles.homeCard]}>
        <Text style={styles.title}>{t('reach.none', { prayer })}</Text>
        <PrayerEnds jamaats={jamaats} />
        {all}
      </View>
    )
  }
  return (
    <View style={[styles.card, styles.homeCard]}>
      <View style={styles.head}>
        <Text style={styles.title}>{t('reach.title', { prayer })}</Text>
        <LeaveTag row={row} />
      </View>
      <Pressable onPress={() => router.push(`/mosque/${row.mosque.id}`)} accessibilityRole="button" style={styles.mosque}>
        <Text style={styles.name}>{mosqueName(row.mosque)}</Text>
        <View style={styles.meta}>
          <Text style={styles.sub}>{t('home.jamat', { time: formatClock(row.time) })}</Text>
          <Text style={styles.sub}>·</Text>
          <MaterialCommunityIcons name={MODE_ICON[mode]} size={16} color={paper.muted} accessibilityLabel={t(MODE_LABEL[mode])} />
          <Text style={styles.sub}>{digits(`${row.travel} ${t('units.min')}`)}</Text>
        </View>
        <TimesCheckedTag mosque={row.mosque} oldOnly />
      </Pressable>
      <View style={styles.pair}>
        <Pressable onPress={() => directions(row.mosque, mode)} accessibilityRole="button" style={[styles.btn, styles.main]}>
          <Text style={[styles.btnText, styles.mainText]}>{t('mosque.directionsBtn')}</Text>
        </Pressable>
        {options.length > 1 ? (
          <Pressable onPress={() => setPicked(options[(index + 1) % options.length].mosque.id)} accessibilityRole="button" style={styles.btn}>
            <Text style={styles.btnText}>{t('reach.next')}</Text>
          </Pressable>
        ) : null}
      </View>
      {all}
    </View>
  )
}

/** Walk, bike or car. The phone remembers it. */
export function ReachModes({ value, onChange }: { value: ReachMode; onChange: (mode: ReachMode) => void }) {
  const styles = useStyles()
  const { mode: theme } = useTheme()
  const paper = paperColors(theme)
  const { t } = useLanguage()
  return (
    <View style={styles.modes} accessibilityRole="radiogroup">
      {REACH_MODES.map((mode) => {
        const on = mode === value
        return (
          <Pressable key={mode} onPress={() => onChange(mode)} accessibilityRole="radio" aria-checked={on} style={[styles.btn, styles.modeBtn, on && styles.main]}>
            <MaterialCommunityIcons name={MODE_ICON[mode]} size={18} color={on ? paper.onInk : paper.ink} />
            <Text style={[styles.btnText, on && styles.mainText]}>{t(MODE_LABEL[mode])}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** One mosque in the full list, with a bell while there is time before leaving. */
export function JamaatRow({ row, mode, reminded, onRemind }: { row: Jamaat; mode: ReachMode; reminded: boolean; onRemind: () => void }) {
  const styles = useStyles()
  const { mode: theme } = useTheme()
  const paper = paperColors(theme)
  const router = useRouter()
  const { t, mosqueName, formatClock, digits } = useLanguage()
  const missed = row.state === 'missed'
  return (
    <View style={styles.row}>
      <Pressable onPress={() => router.push(`/mosque/${row.mosque.id}`)} accessibilityRole="button" style={styles.rowText}>
        <Text style={[styles.name, missed && styles.dim]}>{mosqueName(row.mosque)}</Text>
        <Text style={styles.sub}>
          {missed ? formatClock(row.time) : digits(`${formatClock(row.time)} · ${row.travel} ${t('units.min')}`)}
        </Text>
        <TimesCheckedTag mosque={row.mosque} oldOnly />
      </Pressable>
      <View style={styles.rowSide}>
        <LeaveTag row={row} />
        {missed ? null : (
          <View style={styles.icons}>
            {row.state === 'soon' ? (
              <Pressable
                onPress={onRemind}
                accessibilityRole="switch"
                aria-checked={reminded}
                accessibilityLabel={t('reach.remind', { mosque: mosqueName(row.mosque) })}
                style={[styles.icon, reminded && styles.main]}>
                <Ionicons name={reminded ? 'notifications' : 'notifications-outline'} size={18} color={reminded ? paper.onInk : paper.ink} />
              </Pressable>
            ) : null}
            <Pressable onPress={() => directions(row.mosque, mode)} accessibilityRole="button" accessibilityLabel={t('mosque.directionsBtn')} style={styles.icon}>
              <Ionicons name="navigate-outline" size={18} color={paper.ink} />
            </Pressable>
          </View>
        )}
      </View>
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
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 10, rowGap: 6 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 27, color: paper.ink, flexShrink: 1 },
    sub: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted },
    mosque: { marginTop: 10, gap: 3 },
    name: { ...bold, fontSize: 16, lineHeight: 22, color: paper.ink },
    meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
    pair: { flexDirection: 'row', gap: 8, marginTop: 14 },
    btn: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 14, color: paper.ink, textAlign: 'center' },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    all: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 40, marginTop: 6, marginBottom: -8 },
    allText: { ...bold, fontSize: 13.5, color: paper.muted },
    tag: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
    tagText: { ...bold, fontSize: 12.5 },
    tagSoon: { backgroundColor: dark ? '#17382F' : '#E3EFEA' },
    tagSoonText: { color: dark ? '#9FE0C8' : '#1B5E52' },
    tagNow: { backgroundColor: dark ? '#3A2E12' : '#FBF0D9' },
    tagNowText: { color: dark ? '#F2C36B' : '#75500F' },
    tagMissed: { backgroundColor: paper.chip },
    tagMissedText: { color: paper.muted },
    modes: { flexDirection: 'row', gap: 8 },
    modeBtn: { flexDirection: 'row', gap: 6 },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 14, marginTop: 10 },
    rowText: { flex: 1, gap: 3 },
    rowSide: { alignItems: 'flex-end', gap: 8 },
    icons: { flexDirection: 'row', gap: 8 },
    icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    dim: { color: paper.muted },
  }
})
