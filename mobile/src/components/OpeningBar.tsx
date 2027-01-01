import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { router } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { PopupFrame } from '@/src/components/PopupFrame'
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
import { jamaatsNow, openingJamaats, type OpeningRow } from '@/src/utils/jamaats'
import { openGoogleMaps } from '@/src/utils/maps'
import { getLivePrayerInfo } from '@/src/utils/prayerSchedule'

/** Lets the page come up first, and the phone say whether a notification opened the app. */
const SETTLE_MS = 1500
/** Without a place by then, only the prayer is shown: distances would be from the middle of the city. */
const PLACE_WAIT_MS = 8000
/** Home saves a fresh list while this waits or shows, so it is read again. */
const READ_AT_MS = [0, 2500, 5000, 8000]
/** "Leave in 5 hours" helps nobody. */
const LEAVE_SOON_MIN = 90

/** When the app opens: which prayer it is, and the nearest jamaats with the way there. */
export function OpeningBar({ onClose }: { onClose: () => void }) {
  const styles = useStyles()
  const { mode: theme } = useTheme()
  const { t, prayerName, formatClock } = useLanguage()
  const { config } = useCityPrayer()
  const { location } = useLocation()
  const mode = useReachMode()
  const now = useSharedNow()
  const roads = useRoadDistances(location.lat, location.lng)
  const [saved, setSaved] = useState<Mosque[]>([])
  const [stage, setStage] = useState<'wait' | 'ready' | 'late'>('wait')
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    let stopped = false
    const timers = READ_AT_MS.map((ms) => setTimeout(() => void readCachedMosques().then((list) => !stopped && list.length && setSaved(list)), ms))
    timers.push(
      setTimeout(() => {
        // Someone who tapped a notification came for that.
        if (openedByNotification()) closeRef.current()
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
  // Once on screen it stays, whatever changes underneath.
  const began = useRef(false)
  if (stage === 'late' || (stage === 'ready' && mosques.length > 0)) began.current = true
  if (!began.current) return null

  const name = (item: { prayer: Parameters<typeof prayerName>[0]; juma: boolean }) => prayerName(item.juma ? 'Juma' : item.prayer)
  const juma = (prayer: string) => prayer === 'Dhuhr' && now.getDay() === 5
  const current = found.now
  const title = !current
    ? t('open.nextTitle', { prayer: name({ prayer: info.next.name, juma: juma(info.next.name) }) })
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
  const go = (path: Parameters<typeof router.push>[0]) => {
    onClose()
    router.push(path)
  }

  return (
    <PopupFrame onClose={onClose}>
      <View style={styles.row}>
        <View style={styles.icon}>
          <MaterialCommunityIcons name="mosque" size={20} color={theme === 'dark' ? '#9FE0CB' : '#155E4D'} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.detail}>{detail}</Text>
        </View>
        <Pressable
          // That page has only today's jamaats; late in the evening Home has the mosques.
          onPress={() => (!location.isLive || jamaatsNow(mosques, mode, now, true) ? go('/jamaats') : (onClose(), router.navigate('/(tabs)')))}
          hitSlop={6}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
          <Text style={styles.buttonText}>{t('open.all')}</Text>
        </Pressable>
      </View>
      {shown ? (
        <View style={styles.more}>
          {current && shown.prayer !== current.prayer ? <Text style={[styles.detail, styles.next]}>{t('open.next', { prayer: name(shown) })}</Text> : null}
          {shown.rows.map((row) => (
            <MosqueLine
              key={row.mosque.id}
              row={row}
              onOpen={() => go(`/mosque/${row.mosque.id}`)}
              onDirections={() => {
                onClose()
                void openGoogleMaps(row.mosque, mode === 'walking' ? 'walking' : 'driving').catch(() => {})
              }}
            />
          ))}
        </View>
      ) : null}
    </PopupFrame>
  )
}

function MosqueLine({ row, onOpen, onDirections }: { row: OpeningRow; onOpen: () => void; onDirections: () => void }) {
  const styles = useStyles()
  const { t, mosqueName, formatClock, formatDistance, formatDuration } = useLanguage()
  const passed = row.gone !== null
  const word = passed
    ? row.gone === 0
      ? t('open.began')
      : t('open.ago', { duration: formatDuration(row.gone ?? 0) })
    : row.state === 'missed'
      ? t('open.far')
      : row.state === 'now'
        ? t('reach.leaveNow')
        : row.left <= LEAVE_SOON_MIN
          ? t('reach.leaveIn', { duration: formatDuration(row.left) })
          : ''
  return (
    <View style={styles.line}>
      <Pressable onPress={onOpen} accessibilityRole="button" style={({ pressed }) => [styles.lineMain, pressed && styles.pressed]}>
        <View style={styles.copy}>
          <Text style={[styles.title, passed && styles.dim]} numberOfLines={1}>
            {mosqueName(row.mosque)}
          </Text>
          <Text style={styles.detail} numberOfLines={2}>
            {formatDistance(row.mosque.distance)}
            {word ? <Text style={row.state === 'missed' ? styles.bad : styles.good}>{` · ${word}`}</Text> : null}
          </Text>
        </View>
        <Text style={[styles.time, passed && styles.struck]}>{formatClock(row.time)}</Text>
      </Pressable>
      <Pressable
        onPress={onDirections}
        accessibilityRole="button"
        accessibilityLabel={`${t('mosque.directionsBtn')}, ${mosqueName(row.mosque)}`}
        style={({ pressed }) => [styles.way, pressed && styles.pressed]}>
        <Ionicons name="navigate-outline" size={18} color={styles.good.color} />
      </Pressable>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  return {
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    pressed: { opacity: 0.75 },
    icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#1C3A35' : '#E3F2EC' },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 18, color: paper.ink },
    detail: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    button: { paddingHorizontal: 15, paddingVertical: 9, borderRadius: 999, backgroundColor: paper.accent },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.onAccent },
    more: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 8, marginLeft: 8, paddingTop: 4 },
    next: { paddingTop: 4 },
    line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    lineMain: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
    time: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 18, color: paper.ink },
    dim: { color: paper.muted },
    struck: { color: paper.muted, textDecorationLine: 'line-through' },
    good: { fontFamily: 'Figtree_700Bold', color: dark ? '#9FE0CB' : '#155E4D' },
    bad: { fontFamily: 'Figtree_700Bold', color: dark ? '#FF9A8F' : '#8C1D18' },
    way: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
  }
})
