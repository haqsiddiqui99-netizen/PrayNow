import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { router, usePathname } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Keyboard, Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors } from '@/src/constants/theme'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useReachMode } from '@/src/hooks/useJamaats'
import { useLocation } from '@/src/hooks/useLocation'
import { readCachedMosques } from '@/src/hooks/useMosques'
import { useRoadDistances } from '@/src/hooks/useRoadDistances'
import { useSharedNow } from '@/src/hooks/useSharedNow'
import { openedByNotification } from '@/src/services/pushNotifications'
import type { Mosque } from '@/src/types'
import { applyUserDistances } from '@/src/utils/geo'
import { openingJamaats, type OpeningRow } from '@/src/utils/jamaats'
import { openGoogleMaps } from '@/src/utils/maps'
import { getLivePrayerInfo } from '@/src/utils/prayerSchedule'

/** Lets the page come up first, and the phone say whether a notification opened the app. */
const SETTLE_MS = 1500
/** Without a place by then, only the prayer is shown: distances would be from the middle of the city. */
const PLACE_WAIT_MS = 5000
/** Home saves a fresh list while this waits or shows, so it is read again. */
const READ_AT_MS = [0, 2500, 5000, 8000]
/** "Leave in 5 hours" helps nobody. */
const LEAVE_SOON_MIN = 90

/** When the app opens: which prayer it is, and every mosque nearby with its jamaat and the way there. */
export function OpeningWindow({ onUp, onClose }: { onUp: () => void; onClose: () => void }) {
  const styles = useStyles()
  const { mode: theme } = useTheme()
  const paper = paperColors(theme)
  const insets = useSafeAreaInsets()
  const { t, prayerName, formatClock } = useLanguage()
  const { config } = useCityPrayer()
  const { location } = useLocation()
  const mode = useReachMode()
  const now = useSharedNow()
  const roads = useRoadDistances(location.lat, location.lng)
  const [saved, setSaved] = useState<Mosque[]>([])
  const [stage, setStage] = useState<'wait' | 'ready' | 'late'>('wait')
  const [up, setUp] = useState(false)
  const act = useRef({ onUp, onClose })
  act.current = { onUp, onClose }

  useEffect(() => {
    let stopped = false
    const timers = READ_AT_MS.map((ms) => setTimeout(() => void readCachedMosques().then((list) => !stopped && list.length && setSaved(list)), ms))
    timers.push(
      setTimeout(() => {
        // Someone who tapped a notification came for that.
        if (openedByNotification()) act.current.onClose()
        else setStage('ready')
      }, SETTLE_MS),
      setTimeout(() => setStage('late'), PLACE_WAIT_MS),
    )
    return () => {
      stopped = true
      timers.forEach(clearTimeout)
    }
  }, [])

  const mosques = useMemo(
    () => (location.isLive ? applyUserDistances(saved, location.lat, location.lng, roads) : []),
    [saved, location.isLive, location.lat, location.lng, roads],
  )
  const info = getLivePrayerInfo(now, config)
  const found = useMemo(() => openingJamaats(mosques, mode, now, getLivePrayerInfo(now, config)), [mosques, mode, now, config])

  const pathname = usePathname()
  const startedOn = useRef(pathname)
  const ready = stage === 'late' || (stage === 'ready' && mosques.length > 0)
  useEffect(() => {
    if (up) return
    // Never in the way of someone who is already doing something.
    if (pathname !== startedOn.current) act.current.onClose()
    else if (ready) {
      if (Keyboard.isVisible()) return act.current.onClose()
      setUp(true)
      act.current.onUp()
    }
  }, [up, ready, pathname])
  if (!up) return null

  const name = (item: { prayer: Parameters<typeof prayerName>[0]; juma: boolean }) => prayerName(item.juma ? 'Juma' : item.prayer)
  const current = found.now
  const title = !current
    ? t('open.nextTitle', { prayer: name({ prayer: info.next.name, juma: info.next.name === 'Dhuhr' && now.getDay() === 5 }) })
    : found.over
      ? t(found.over === 'passed' ? 'open.passed' : 'reach.none', { prayer: name(current) })
      : t('open.now', { prayer: name(current) })
  const detail = !current || !info.current
    ? t('open.starts', { time: formatClock(info.next.start) })
    : found.over
      ? // Someone who missed Juma prays Dhuhr.
        t('open.canPray', { prayer: prayerName(current.prayer), time: formatClock(info.current.end) })
      : t('open.until', { time: formatClock(info.current.end) })
  const shown = found.shown

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={styles.window} accessibilityViewIsModal>
          <View style={styles.head}>
            <View style={styles.icon}>
              <MaterialCommunityIcons name="mosque" size={21} color={theme === 'dark' ? '#9FE0CB' : '#155E4D'} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              <Text style={styles.detail}>{detail}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close}>
              <Ionicons name="close" size={19} color={paper.ink} />
            </Pressable>
          </View>
          {shown ? (
            <>
              <Text style={styles.near}>{t(current && shown.prayer !== current.prayer ? 'open.next' : 'open.near', { prayer: name(shown) })}</Text>
              <FlatList
                data={shown.rows}
                keyExtractor={(row) => String(row.mosque.id)}
                style={styles.list}
                contentContainerStyle={styles.rows}
                initialNumToRender={10}
                renderItem={({ item }) => (
                  <MosqueLine
                    row={item}
                    azan={shown.juma ? '' : item.mosque.timings?.[shown.prayer]?.azan ?? ''}
                    onOpen={() => {
                      onClose()
                      router.push(`/mosque/${item.mosque.id}`)
                    }}
                    onDirections={() => void openGoogleMaps(item.mosque, mode === 'walking' ? 'walking' : 'driving').catch(() => {})}
                  />
                )}
              />
            </>
          ) : (
            <Text style={styles.empty}>{t(location.isLive ? 'open.none' : 'reach.needLocation')}</Text>
          )}
        </View>
      </View>
    </Modal>
  )
}

function MosqueLine({ row: { mosque, jamaat }, azan, onOpen, onDirections }: { row: OpeningRow; azan: string; onOpen: () => void; onDirections: () => void }) {
  const styles = useStyles()
  const { t, mosqueName, placeName, formatClock, formatDistance, formatDuration } = useLanguage()
  const passed = jamaat !== null && jamaat.gone !== null
  const word = !jamaat
    ? t('open.noTime')
    : passed
      ? jamaat.gone
        ? t('open.ago', { duration: formatDuration(jamaat.gone) })
        : t('open.began')
      : jamaat.state === 'missed'
        ? t('open.far')
        : jamaat.state === 'now'
          ? t('reach.leaveNow')
          : jamaat.left <= LEAVE_SOON_MIN
            ? t('reach.leaveIn', { duration: formatDuration(jamaat.left) })
            : ''
  return (
    <View style={styles.line}>
      <Pressable onPress={onOpen} accessibilityRole="button" style={({ pressed }) => [styles.lineMain, pressed && styles.pressed]}>
        <View style={styles.copy}>
          <Text style={[styles.name, passed && styles.dim]} numberOfLines={2}>
            {mosqueName(mosque)}
          </Text>
          <Text style={styles.detail} numberOfLines={1}>
            {[formatDistance(mosque.distance), mosque.area && placeName(mosque.area)].filter(Boolean).join(' · ')}
          </Text>
          {word ? <Text style={[styles.detail, jamaat && (jamaat.state === 'missed' ? styles.bad : styles.good)]}>{word}</Text> : null}
        </View>
        <View style={styles.times}>
          <Text style={[styles.time, passed && styles.struck]}>{jamaat ? formatClock(jamaat.time) : '–'}</Text>
          {azan ? <Text style={styles.azan}>{t('open.azan', { time: formatClock(azan) })}</Text> : null}
        </View>
      </Pressable>
      <Pressable
        onPress={onDirections}
        accessibilityRole="button"
        accessibilityLabel={`${t('mosque.directionsBtn')}, ${mosqueName(mosque)}`}
        style={({ pressed }) => [styles.way, pressed && styles.pressed]}>
        <Ionicons name="navigate-outline" size={18} color={styles.good.color} />
      </Pressable>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, backgroundColor: 'rgba(6,14,20,0.5)' },
    dismiss: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    window: { width: '100%', maxWidth: 420, maxHeight: '82%', flexShrink: 1, borderRadius: 24, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, overflow: 'hidden' },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 },
    icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#1C3A35' : '#E3F2EC' },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 27, color: paper.ink },
    detail: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    near: { ...bold, fontSize: 13, lineHeight: 18, color: paper.muted, paddingHorizontal: 18, paddingBottom: 8 },
    list: { flexGrow: 0, flexShrink: 1, borderTopWidth: 1, borderTopColor: paper.line },
    rows: { paddingHorizontal: 18, paddingBottom: 8 },
    empty: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, paddingHorizontal: 18, paddingBottom: 20 },
    line: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: paper.line },
    lineMain: { flex: 1, minWidth: 0, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
    pressed: { opacity: 0.75 },
    name: { ...bold, fontSize: 15, lineHeight: 20, color: paper.ink },
    times: { alignItems: 'flex-end' },
    time: { ...bold, fontSize: 15, lineHeight: 20, color: paper.ink },
    azan: { ...med, fontSize: 12, lineHeight: 17, color: paper.muted },
    dim: { color: paper.muted },
    struck: { color: paper.muted, textDecorationLine: 'line-through' },
    good: { ...bold, color: dark ? '#9FE0CB' : '#155E4D' },
    bad: { ...bold, color: dark ? '#FF9A8F' : '#8C1D18' },
    way: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
  }
})
