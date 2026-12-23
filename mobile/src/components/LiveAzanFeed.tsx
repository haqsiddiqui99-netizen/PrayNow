import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native'
import Animated, {
  Easing,
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CityUnavailableBanner } from '@/src/components/CityUnavailableBanner'
import { ScriptText } from '@/src/components/ScriptText'
import { hasDailyPrayers } from '@/src/utils/venue'
import { GradientFill } from '@/src/components/GradientFill'
import { LIVE_PILL_BASE, LIVE_PILL_MOVES, LIVE_PILL_OVERFLOW, LivePillFill, livePillElevation } from '@/src/components/LivePillFill'
import { showToast } from '@/src/components/AppToast'
import { useHaramainAlertText } from '@/src/components/HaramainAlertSync'
import { HARAMAIN_PLAYS_HERE, HaramainPlayer } from '@/src/components/HaramainPlayer'
import { LoadFailed } from '@/src/components/LoadFailed'
import { LocationPill } from '@/src/components/AppHeader'
import { UserMenu } from '@/src/components/UserMenu'
import { MosqueRadiusChips } from '@/src/components/MosqueRadiusChips'
import { CITY_RADIUS_KM, DEFAULT_MOSQUE_RADIUS_KM, type MosqueRadiusKm } from '@/src/constants/mosqueRadius'
import { paperColors } from '@/src/constants/theme'
import { useMosqueNotify } from '@/src/context/MosqueNotifyContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { mosqueSearchText } from '@/src/utils/mosqueGroups'
import { searchWords } from '@/src/utils/mosqueSearch'
import { mosqueSchoolLabel } from '@/src/utils/mosqueSort'
import { scriptTextStyle } from '@/src/utils/scriptText'
import { getLiveSession, isMosqueLive, subscribeLiveSessions } from '@/src/store/liveAzanSessions'
import type { Mosque, PrayerName } from '@/src/types'
import { fetchLastAzans, type LastAzanRecording } from '@/src/services/api'
import { setHaramainAlert, useHaramainAlerts } from '@/src/services/haramainAlerts'
import { HARAMAIN, haramainStatus, saudiMinutes, type HaramainKey, type HaramainPlace } from '@/src/utils/haramainTimes'
import { getAzanState, stopAzan, subscribeAzan, toggleLastAzan, toggleLiveAzan } from '@/src/utils/azanAudio'
import {
  formatMinutesAsTime,
  getCurrentPrayerForMosques,
  isFriday,
  parseTime,
} from '@/src/utils/prayerSchedule'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
const RAINBOW = ['#FF4D3D', '#FFB020', '#FF5CAA', '#35C6E8', '#FF4D3D'] as const
/** Azan starts almost everywhere at once, so live cards and rows are shown a page at a time. */
const LIVE_PAGE = 5
const ROW_PAGE = 15
const WAVE = [8, 14, 22, 12, 18, 24, 10, 16, 7]

const F = {
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  heavy: 'Figtree_800ExtraBold',
  display: 'Newsreader_600SemiBold',
} as const

function formatCount(n: number): string {
  const s = String(Math.round(n))
  if (s.length <= 3) return s
  return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`
}

function clockText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function slotTimes(mosque: Mosque, name: PrayerName, now: Date) {
  const juma = name === 'Dhuhr' && isFriday(now)
  const slot = mosque.timings[name]
  return {
    azan: juma && mosque.jumaTimings?.khutba ? mosque.jumaTimings.khutba : slot?.azan || '',
    jamat: juma && mosque.jumaTimings?.namaz ? mosque.jumaTimings.namaz : slot?.jamat || '',
  }
}

function safeMinutes(value: string): number {
  if (!value?.trim()) return 0
  const minutes = parseTime(value)
  return Number.isFinite(minutes) ? minutes : 0
}

function nextAzan(mosque: Mosque, now: Date) {
  const nowMin = now.getHours() * 60 + now.getMinutes()
  for (const name of PRAYERS) {
    const azanMin = safeMinutes(slotTimes(mosque, name, now).azan)
    if (azanMin > nowMin) return { prayer: name, azanMin, wait: azanMin - nowMin }
  }
  // Nothing left today: the first azan tomorrow. azanMin stays 0 when the mosque has set no times.
  const first = PRAYERS.find((name) => safeMinutes(slotTimes(mosque, name, now).azan) > 0) ?? 'Fajr'
  const azanMin = safeMinutes(slotTimes(mosque, first, now).azan)
  return { prayer: first, azanMin, wait: 1440 - nowMin + azanMin }
}

function focusSlot(mosque: Mosque, now: Date) {
  const current = getCurrentPrayerForMosques(now)
  const upcoming = nextAzan(mosque, now)
  const name = current?.name ?? upcoming.prayer
  const times = slotTimes(mosque, name, now)
  return {
    name,
    azanMin: safeMinutes(times.azan),
    jamatMin: safeMinutes(times.jamat),
    azanLabel: times.azan,
    jamatLabel: times.jamat,
  }
}

/** On air only while the mosque's admin is broadcasting. */
function mosqueOnAir(mosque: Mosque, _now: Date) {
  return isMosqueLive(mosque.id)
}

const BlinkDot = memo(function BlinkDot({ color, size = 7 }: { color: string; size?: number }) {
  const reduce = useReducedMotion()
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (reduce) return
    opacity.value = withRepeat(
      withSequence(withTiming(0.25, { duration: 550 }), withTiming(1, { duration: 550 })),
      -1,
      false,
    )
    return () => cancelAnimation(opacity)
  }, [reduce, opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]} />
})

const Ripple = memo(function Ripple({ delay }: { delay: number }) {
  const reduce = useReducedMotion()
  const progress = useSharedValue(0)
  useEffect(() => {
    if (reduce) return
    progress.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 2200, easing: Easing.out(Easing.quad) }), -1, false),
    )
    return () => cancelAnimation(progress)
  }, [delay, reduce, progress])
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - progress.value),
    transform: [{ scale: 0.6 + 1.3 * progress.value }],
  }))
  return <Animated.View pointerEvents="none" style={[air.ripple, style]} />
})

const OnAir = memo(function OnAir({ active }: { active: boolean }) {
  return (
    <View style={air.wrap}>
      {active ? (
        <>
          <Ripple delay={0} />
          <Ripple delay={1100} />
        </>
      ) : null}
      <View style={air.badge}>
        <GradientFill colors={active ? ['#FF7A5C', '#FF4D3D'] : ['#B8C2CF', '#9AA5B3']} />
        <Ionicons name="radio" size={22} color="#FFFFFF" />
      </View>
    </View>
  )
})

type WaveBarProps = { base: number; index: number; active: boolean }

/** Moving bars change their height on every frame, which phones handle badly, so there they stay still. */
const WaveBar = memo(function WaveBar(props: WaveBarProps) {
  const btn = useButtonStyles()
  if (LIVE_PILL_MOVES) return <MovingWaveBar {...props} />
  return <View style={[btn.bar, { height: props.base }]} />
})

const MovingWaveBar = memo(function MovingWaveBar({ base, index, active }: WaveBarProps) {
  const btn = useButtonStyles()
  const height = useSharedValue(base)
  useEffect(() => {
    if (active) {
      const duration = 450 + ((index * 83) % 350)
      height.value = withDelay(
        (index * 57) % 400,
        withRepeat(
          withSequence(
            withTiming(24, { duration, easing: Easing.inOut(Easing.quad) }),
            withTiming(5, { duration, easing: Easing.inOut(Easing.quad) }),
          ),
          -1,
          false,
        ),
      )
    } else {
      cancelAnimation(height)
      height.value = withTiming(base, { duration: 200 })
    }
    return () => cancelAnimation(height)
  }, [active, base, index, height])
  const style = useAnimatedStyle(() => ({ height: height.value }))
  return <Animated.View style={[btn.bar, style]} />
})

const ListenButton = memo(function ListenButton({
  playing,
  listeners,
  elapsed,
  azanLabel,
  label,
  onPress,
}: {
  playing: boolean
  listeners: number
  elapsed: number
  azanLabel: string
  label: string
  onPress: () => void
}) {
  const btn = useButtonStyles()
  const { t, digits, formatClock } = useLanguage()
  const reduce = useReducedMotion() || !LIVE_PILL_MOVES
  const [box, setBox] = useState({ w: 0, h: 0 })
  const spin = useSharedValue(0)
  const sheen = useSharedValue(-120)
  const pulse = useSharedValue(1)
  const ring = useSharedValue(0)

  useEffect(() => {
    cancelAnimation(spin)
    spin.value = 0
    if (!reduce) spin.value = withRepeat(withTiming(360, { duration: playing ? 1600 : 3200, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(spin)
  }, [playing, reduce, spin])

  useEffect(() => {
    cancelAnimation(sheen)
    sheen.value = -120
    if (!reduce && box.w > 0) {
      sheen.value = withRepeat(
        withSequence(
          withTiming(-120, { duration: 0 }),
          withDelay(2200, withTiming(box.w + 120, { duration: 1400, easing: Easing.inOut(Easing.quad) })),
        ),
        -1,
        false,
      )
    }
    return () => cancelAnimation(sheen)
  }, [box.w, reduce, sheen])

  useEffect(() => {
    cancelAnimation(pulse)
    cancelAnimation(ring)
    pulse.value = 1
    ring.value = 0
    if (reduce) return
    if (playing) ring.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.out(Easing.quad) }), -1, false)
    else pulse.value = withRepeat(withSequence(withTiming(1.06, { duration: 1200 }), withTiming(1, { duration: 1200 })), -1, false)
    return () => {
      cancelAnimation(pulse)
      cancelAnimation(ring)
    }
  }, [playing, reduce, pulse, ring])

  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }))
  const sheenStyle = useAnimatedStyle(() => ({ transform: [{ translateX: sheen.value }, { skewX: '-20deg' }] }))
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }))
  const ringStyle = useAnimatedStyle(() => ({ opacity: 0.7 * (1 - ring.value), transform: [{ scale: 1 + 0.5 * ring.value }] }))
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout
    setBox((current) => (current.w === width && current.h === height ? current : { w: width, h: height }))
  }
  const knownListeners = listeners > 0

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: playing }}
      style={({ pressed }) => [btn.shadow, pressed && { transform: [{ scale: 0.985 }] }]}>
      <View style={btn.pill} onLayout={onLayout}>
        <LivePillFill box={box} spinStyle={spinStyle} sheenStyle={sheenStyle} sheenBox={btn.sheen} />
        <View style={btn.row}>
          <View style={btn.knobSlot}>
            {playing && LIVE_PILL_MOVES ? <Animated.View style={[btn.knobRing, ringStyle]} /> : null}
            <Animated.View style={[btn.knob, LIVE_PILL_MOVES && knobStyle]}>
              <Ionicons name={playing ? 'pause' : 'play'} size={22} color="#0C1D3B" style={playing ? undefined : { marginLeft: 2 }} />
            </Animated.View>
          </View>
          <View style={btn.textCol}>
            <Text numberOfLines={1} style={btn.title}>
              {playing ? t('live.listening') : t('live.listen')}
            </Text>
            <View style={btn.chip}>
              <Ionicons name={knownListeners || playing ? 'headset' : 'time-outline'} size={14} color="#7DF0C6" />
              {playing ? <Text style={btn.chipElapsed}>{digits(clockText(elapsed))}</Text> : null}
              {knownListeners ? (
                <>
                  <Text style={btn.chipCount}>{digits(formatCount(listeners))}</Text>
                  <Text style={btn.chipLabel}>{t('live.chip')}</Text>
                </>
              ) : (
                <Text style={btn.chipLabel}>
                  {playing
                    ? t('feed.chipLive')
                    : azanLabel
                      ? t('feed.azanAt', { time: formatClock(azanLabel) })
                      : t('mosque.liveTitle')}
                </Text>
              )}
            </View>
          </View>
          <View style={btn.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {WAVE.map((height, index) => (
              <WaveBar key={index} base={height} index={index} active={playing && !reduce} />
            ))}
          </View>
        </View>
      </View>
    </Pressable>
  )
})

/** Minutes until the next azan; a mosque without times sorts last. */
function waitFor(mosque: Mosque, now: Date) {
  const next = nextAzan(mosque, now)
  return next.azanMin > 0 ? next.wait : Number.MAX_SAFE_INTEGER
}

function useFeedData(nearby: Mosque[], catalog: Mosque[], now: Date, radiusKm: number, revision: number) {
  const { subscribedIds } = useMosqueNotify()
  return useMemo(() => {
    const byWait = (a: Mosque, b: Mosque) => waitFor(a, now) - waitFor(b, now) || a.distance - b.distance
    const byDistance = (a: Mosque, b: Mosque) => a.distance - b.distance
    const isMine = (mosque: Mosque) => subscribedIds.has(String(mosque.id))

    const mine = catalog.filter((mosque) => hasDailyPrayers(mosque) && isMine(mosque))
    const others = nearby.filter((mosque) => hasDailyPrayers(mosque) && !isMine(mosque))
    const onAir = (mosque: Mosque) => mosqueOnAir(mosque, now)
    const offAir = (mosque: Mosque) => !mosqueOnAir(mosque, now)
    const mineOff = mine.filter(offAir).sort(byWait)
    const othersOff = others.filter(offAir).sort(byWait)
    const first = [...mineOff, ...othersOff].sort(byWait)[0]
    return {
      // Your own mosques first, then the nearest ones in the city.
      live: [...mine.filter(onAir).sort(byDistance), ...others.filter(onAir).sort(byDistance)],
      mine,
      mineOff,
      near: othersOff.filter((mosque) => mosque.distance <= radiusKm),
      next: first && waitFor(first, now) < Number.MAX_SAFE_INTEGER ? nextAzan(first, now) : null,
    }
  }, [nearby, catalog, now, radiusKm, subscribedIds, revision])
}

export function LiveAzanFeed({
  nearby,
  catalog,
  city,
  bottomInset,
  loading,
  onPressLocation,
  onRefresh,
  refreshing,
  citySupported = true,
  detectedCity = '',
  failed = false,
}: {
  nearby: Mosque[]
  catalog: Mosque[]
  city: string
  bottomInset: number
  loading: boolean
  onPressLocation: () => void
  onRefresh: () => void
  refreshing: boolean
  citySupported?: boolean
  detectedCity?: string
  failed?: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const ink = paper.ink
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t, language, placeName, mosqueName, prayerName, formatDistance, formatRadius, formatDuration, formatClock, digits } =
    useLanguage()
  const { isSubscribed, toggle } = useMosqueNotify()
  const [query, setQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [liveShown, setLiveShown] = useState(LIVE_PAGE)
  const [rowsShown, setRowsShown] = useState(ROW_PAGE)
  const [radiusKm, setRadiusKm] = useState<MosqueRadiusKm>(DEFAULT_MOSQUE_RADIUS_KM)
  const titleScript = scriptTextStyle(26, language)
  const [now, setNow] = useState(() => new Date())
  const [sessionTick, setSessionTick] = useState(0)
  const [playingId, setPlayingId] = useState<string | null>(null)
  /** True while the player is on a mosque's saved (last) azan rather than a live one. */
  const [playingLast, setPlayingLast] = useState(false)
  const [lastAzans, setLastAzans] = useState<Record<string, LastAzanRecording>>({})
  const [playStart, setPlayStart] = useState(0)
  const [playSec, setPlaySec] = useState(0)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => subscribeLiveSessions(() => setSessionTick((tick) => tick + 1)), [])
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(
    () =>
      subscribeAzan(() => {
        const state = getAzanState()
        setPlayingId(state.playing ? state.mosqueId : null)
        setPlayingLast(Boolean(state.playing && state.id?.endsWith('-last')))
        if (state.playing) setPlayStart((start) => start || Date.now())
        else setPlayStart(0)
      }),
    [],
  )
  useEffect(() => {
    if (!playingId) return
    const timer = setInterval(() => setPlaySec(Math.max(0, Math.floor((Date.now() - playStart) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [playingId, playStart])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2200)
    return () => clearTimeout(timer)
  }, [toast])

  const lists = useFeedData(nearby, catalog, now, radiusKm, sessionTick)

  const onToggleSub = useCallback(
    async (mosque: Mosque) => {
      const wasOn = isSubscribed(mosque.id)
      const result = await toggle(mosque.id)
      if (result === 'need_login') {
        // Alert.alert is a no-op on web, so use the browser confirm there.
        if (Platform.OS === 'web') {
          if (typeof window !== 'undefined' && window.confirm(`${t('mosque.signInTitle')}\n\n${t('feed.signInBody')}`)) {
            router.push('/login')
          }
          return
        }
        Alert.alert(t('mosque.signInTitle'), t('feed.signInBody'), [
          { text: t('mosque.cancel'), style: 'cancel' },
          { text: t('mosque.logIn'), onPress: () => router.push('/login') },
        ])
        return
      }
      if (result === 'error') {
        if (Platform.OS === 'web') {
          if (typeof window !== 'undefined') window.alert(`${t('mosque.updateFailTitle')}\n\n${t('mosque.updateFailBody')}`)
          return
        }
        Alert.alert(t('mosque.updateFailTitle'), t('mosque.updateFailBody'))
        return
      }
      const name = mosqueName(mosque)
      setToast(wasOn ? t('mosque.unsubscribed', { name }) : t('feed.subscribedToast', { name }))
    },
    [isSubscribed, toggle, router, t, mosqueName],
  )

  const onPlay = useCallback((mosque: Mosque) => {
    const state = getAzanState()
    // The bottom bar's pause stops whatever is playing, live or saved.
    if (state.playing && state.mosqueId === mosque.id && state.id?.endsWith('-last')) {
      const saved = lastAzans[mosque.id]
      if (saved) void toggleLastAzan(mosque.id, saved.url)
      return
    }
    const starting = !(state.playing && state.mosqueId === mosque.id)
    if (starting) setPlayStart(Date.now())
    void toggleLiveAzan(mosque.id, `${mosque.id}-live`).catch((error) => {
      Alert.alert(t('mosque.liveTitle'), error instanceof Error ? error.message : t('mosque.liveFail'))
    })
  }, [t, lastAzans])

  const onPlayLast = useCallback(
    (mosque: Mosque) => {
      const saved = lastAzans[mosque.id]
      if (!saved) return
      const state = getAzanState()
      const starting = !(state.playing && state.id === `${mosque.id}-last`)
      if (starting) setPlayStart(Date.now())
      void toggleLastAzan(mosque.id, saved.url).catch((error) => {
        Alert.alert(t('mosque.liveTitle'), error instanceof Error ? error.message : t('mosque.liveFail'))
      })
    },
    [lastAzans, t],
  )

  const words = useMemo(() => searchWords(query), [query])
  const results = useMemo(() => {
    if (words.length === 0) return []
    const needle = words.join(' ')
    const starts = (mosque: Mosque) => Number(!mosqueName(mosque).toLowerCase().startsWith(needle))
    return catalog
      .filter((mosque) => {
        if (!hasDailyPrayers(mosque)) return false
        // The city is searched in the app's language too, so "कानपुर" works.
        const text = `${mosqueSearchText(mosque)} ${placeName(`${mosque.area} ${mosque.city}`)}`.toLowerCase()
        return words.every((word) => text.includes(word))
      })
      .sort((a, b) => starts(a) - starts(b) || a.distance - b.distance)
  }, [words, catalog, placeName, mosqueName])
  useEffect(() => setRowsShown(ROW_PAGE), [query, radiusKm, city])

  // Saved azans for the rows on screen, fetched together. A live azan that just ended saves a new one,
  // so the list is fetched again when the live sessions change.
  const shownIds = useMemo(
    () =>
      [...new Set([...lists.mine, ...lists.near.slice(0, rowsShown), ...results.slice(0, rowsShown)].map((m) => String(m.id)))]
        .sort()
        .join(','),
    [lists.mine, lists.near, results, rowsShown],
  )
  useEffect(() => {
    if (!shownIds) return
    let cancelled = false
    void fetchLastAzans(shownIds.split(',')).then((found) => {
      if (!cancelled) setLastAzans((prev) => ({ ...prev, ...found }))
    })
    return () => {
      cancelled = true
    }
  }, [shownIds, sessionTick])

  const searching = words.length > 0
  const rangeLabel =
    radiusKm >= CITY_RADIUS_KM ? t('mosques.inCity') : t('mosques.within', { radius: formatRadius(radiusKm) })
  const playing = playingId ? catalog.find((mosque) => mosque.id === playingId) ?? nearby.find((mosque) => mosque.id === playingId) : null
  const liveCount = lists.live.length
  const waiting = loading && nearby.length === 0

  const openMosque = useCallback((mosque: Mosque) => router.push(`/mosque/${mosque.id}`), [router])

  const renderRows = (mosques: Mosque[]) => (
    <View style={styles.list}>
      {mosques.map((mosque, index) => (
        <View key={mosque.id} style={index > 0 ? styles.rowBorder : undefined}>
          <MosqueRow
            mosque={mosque}
            now={now}
            live={searching && mosqueOnAir(mosque, now)}
            subscribed={isSubscribed(mosque.id)}
            onOpen={openMosque}
            onToggle={onToggleSub}
            lastAzan={searching && mosqueOnAir(mosque, now) ? undefined : lastAzans[mosque.id]}
            lastPlaying={playingLast && playingId === mosque.id}
            lastSeconds={playSec}
            onPlayLast={onPlayLast}
          />
        </View>
      ))}
    </View>
  )

  return (
    <View style={styles.screen}>
      <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
        <View>
          <Text style={styles.brand}>PRAYNOW</Text>
          <Text style={[styles.title, titleScript]}>{t('feed.title')}</Text>
        </View>
        <View style={styles.headSide}>
          <LocationPill text={placeName(city)} onPress={onPressLocation} />
          <UserMenu />
        </View>
      </View>

      <View style={[styles.search, searchFocused && styles.searchFocused]}>
        <Ionicons name="search" size={17} color={searchFocused ? ink : paper.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          placeholder={t('feed.searchPh')}
          placeholderTextColor={paper.faint}
          style={styles.searchInput}
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel={t('feed.searchA11y')}
        />
        {query.length > 0 ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.clearSearch')}>
            <Ionicons name="close-circle" size={18} color={paper.muted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: 24 + bottomInset + (playing ? 76 : 0) }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ink} colors={[ink]} progressBackgroundColor={paper.card} />
        }>
        {searching ? (
          <>
            <SectionTitle
              title={t('feed.mosques')}
              count={results.length === 1 ? t('feed.resultOne') : t('feed.results', { count: results.length })}
            />
            {results.length > 0 ? (
              renderRows(results.slice(0, rowsShown))
            ) : (
              <Text style={styles.note}>{t('feed.noMatch', { query: query.trim() })}</Text>
            )}
            {results.length > rowsShown ? <ShowMore onPress={() => setRowsShown((n) => n + ROW_PAGE)} /> : null}
          </>
        ) : waiting ? (
          <ActivityIndicator color={ink} style={styles.loader} />
        ) : failed && !loading ? (
          <LoadFailed message={t('mosques.loadFail')} onRetry={onRefresh} />
        ) : (
          <>
            {!citySupported ? <CityUnavailableBanner detectedCity={detectedCity} /> : null}

            {liveCount > 0 || lists.next ? (
              <View style={styles.air}>
                <OnAir active={liveCount > 0} />
                <View style={styles.airText}>
                  <Text style={[styles.airTitle, scriptTextStyle(17, language)]}>
                    {liveCount > 0 || !lists.next
                      ? t('feed.liveCount', { count: liveCount })
                      : t('feed.nextAt', {
                          name: prayerName(lists.next.prayer),
                          time: formatClock(formatMinutesAsTime(lists.next.azanMin)),
                        })}
                  </Text>
                  <Text style={[styles.airSub, scriptTextStyle(13, language)]}>
                    {liveCount > 0 || !lists.next
                      ? t('feed.liveHint')
                      : t('feed.quietUntil', { wait: formatDuration(lists.next.wait) })}
                  </Text>
                </View>
              </View>
            ) : null}

            {lists.live.slice(0, liveShown).map((mosque) => (
              <LiveCard
                key={mosque.id}
                mosque={mosque}
                now={now}
                playing={playingId === mosque.id}
                elapsed={playSec}
                subscribed={isSubscribed(mosque.id)}
                onPlay={onPlay}
                onToggle={onToggleSub}
                placeName={placeName}
                prayerName={prayerName}
                formatDistance={formatDistance}
                revision={sessionTick}
              />
            ))}
            {liveCount > liveShown ? <ShowMore onPress={() => setLiveShown((n) => n + LIVE_PAGE)} /> : null}

            <HaramainLive now={now} />

            {/* When every mosque you follow is live, they are all in the cards above. */}
            {lists.mine.length === 0 || lists.mineOff.length > 0 ? (
              <>
                <SectionTitle title={t('feed.myMosques')} count={lists.mine.length > 0 ? digits(lists.mineOff.length) : undefined} />
                {lists.mine.length > 0 ? (
                  renderRows(lists.mineOff)
                ) : (
                  <View style={styles.tip}>
                    <Ionicons name="notifications-outline" size={18} color={ink} />
                    <Text style={styles.tipText}>{t('feed.followTip')}</Text>
                  </View>
                )}
              </>
            ) : null}

            {citySupported ? (
              <>
                <SectionTitle
                  title={t('feed.nearby')}
                  count={digits(lists.near.length)}
                  countLabel={digits(`${lists.near.length} ${rangeLabel}`)}>
                  <MosqueRadiusChips variant="bar" value={radiusKm} onChange={setRadiusKm} compact />
                </SectionTitle>
                {lists.near.length > 0 ? renderRows(lists.near.slice(0, rowsShown)) : null}
                {lists.near.length === 0 && liveCount === 0 ? (
                  <Text style={styles.note}>{t('mosques.emptyHint', { city: placeName(city) })}</Text>
                ) : null}
                {lists.near.length > rowsShown ? <ShowMore onPress={() => setRowsShown((n) => n + ROW_PAGE)} /> : null}
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      {playing ? (
        <MiniPlayer
          mosque={playing}
          seconds={playSec}
          bottom={8 + bottomInset}
          onStop={() => onPlay(playing)}
          placeName={placeName}
          saved={playingLast ? lastAzans[playing.id] ?? null : null}
        />
      ) : null}

      {toast ? (
        <View style={[styles.toast, { bottom: 90 + bottomInset }]} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
    </View>
  )
}

const LiveCard = memo(function LiveCard({
  mosque,
  now,
  playing,
  elapsed,
  subscribed,
  onPlay,
  onToggle,
  placeName,
  prayerName,
  formatDistance,
  revision,
}: {
  mosque: Mosque
  now: Date
  playing: boolean
  elapsed: number
  subscribed: boolean
  onPlay: (mosque: Mosque) => void
  onToggle: (mosque: Mosque) => void
  placeName: (value: string) => string
  prayerName: (value: string) => string
  formatDistance: (km: number) => string
  revision: number
}) {
  void revision
  const styles = useStyles()
  const { t, formatDuration, formatClock, mosqueName, mosqueAddress } = useLanguage()
  const slot = focusSlot(mosque, now)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const ago = Math.max(1, nowMin - slot.azanMin)
  let left = slot.jamatMin - nowMin
  if (left < 0 && slot.jamatMin < slot.azanMin) left += 1440
  const session = getLiveSession(mosque.id)
  const status =
    session?.kind === 'announcement'
      ? t('ann.liveNow')
      : !slot.azanLabel || !slot.jamatLabel
        ? t('feed.prayerAzan', { name: prayerName(slot.name) })
        : left > 0 ? t('feed.began', { ago: formatDuration(ago), left: formatDuration(left) }) : t('feed.jamatTime')
  const listeners = session?.listeners ?? 0

  return (
    <Animated.View entering={FadeInDown.duration(280)} style={[styles.card, playing && styles.cardPlaying]}>
      <View style={styles.cardTop}>
        <View style={styles.cardTitle}>
          <ScriptText style={styles.name} numberOfLines={2}>
            {mosqueName(mosque)}
          </ScriptText>
          <View style={styles.subline}>
            <Ionicons name="location-sharp" size={14} color="#EA4335" />
            <ScriptText style={styles.sublineText} numberOfLines={1}>
              <Text style={styles.sublineBold}>{formatDistance(mosque.distance)}</Text>
              {` · ${mosque.area ? placeName(mosque.area) : mosqueAddress(mosque)}`}
            </ScriptText>
          </View>
        </View>
        <View style={styles.badge}>
          <BlinkDot color="#FFFFFF" />
          <Text style={styles.badgeText}>{t('mosque.liveBadge')}</Text>
        </View>
      </View>
      <View style={styles.times}>
        <View style={styles.timeTile}>
          <Text style={styles.timeLabel}>{t('feed.prayerAzan', { name: prayerName(slot.name) })}</Text>
          <Text style={styles.timeValue}>{slot.azanLabel ? formatClock(slot.azanLabel) : '—'}</Text>
        </View>
        <View style={styles.timeTile}>
          <Text style={styles.timeLabel}>{t('mosque.jamat')}</Text>
          <Text style={styles.timeValue}>{slot.jamatLabel ? formatClock(slot.jamatLabel) : '—'}</Text>
        </View>
      </View>
      <View style={styles.stat}>
        <View style={styles.status}>
          <View style={styles.statusDot} />
          <Text style={styles.statusText} numberOfLines={1}>
            {status}
          </Text>
        </View>
        <SubPill on={subscribed} name={mosque.name} onPress={() => onToggle(mosque)} />
      </View>
      <ListenButton
        playing={playing}
        listeners={listeners}
        elapsed={elapsed}
        azanLabel={slot.azanLabel}
        label={t(playing ? 'feed.pauseA11y' : 'feed.listenA11y', { name: mosqueName(mosque) })}
        onPress={() => onPlay(mosque)}
      />
    </Animated.View>
  )
})

const MosqueRow = memo(function MosqueRow({
  mosque,
  now,
  live,
  subscribed,
  onOpen,
  onToggle,
  lastAzan,
  lastPlaying = false,
  lastSeconds = 0,
  onPlayLast,
}: {
  mosque: Mosque
  now: Date
  /** Marks the row as on air; only search results mix live and waiting mosques. */
  live: boolean
  subscribed: boolean
  onOpen: (mosque: Mosque) => void
  onToggle: (mosque: Mosque) => void
  /** The mosque's last saved azan; without one the row shows no play button. */
  lastAzan?: LastAzanRecording
  lastPlaying?: boolean
  lastSeconds?: number
  onPlayLast?: (mosque: Mosque) => void
}) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t, formatClock, formatDistance, mosqueName, placeName, prayerName } = useLanguage()
  const next = nextAzan(mosque, now)
  const known = next.azanMin > 0
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onOpen(mosque)}
        accessibilityRole="button"
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
        <View style={styles.rowTime}>
          <Text style={styles.rowClock} numberOfLines={1}>
            {known ? formatClock(formatMinutesAsTime(next.azanMin)) : '—'}
          </Text>
          {live ? (
            <Text style={styles.liveNote} numberOfLines={1}>{t('feed.liveNow')}</Text>
          ) : known ? (
            <ScriptText style={styles.rowSub} numberOfLines={1}>{prayerName(next.prayer)}</ScriptText>
          ) : null}
        </View>
        <View style={styles.cardTitle}>
          <ScriptText style={styles.rowName} numberOfLines={2}>
            {mosqueName(mosque)}
          </ScriptText>
          <ScriptText style={styles.rowSub} numberOfLines={2}>
            {[placeName(mosque.area || mosque.city), formatDistance(mosque.distance), mosqueSchoolLabel(mosque.sect, t)].filter(Boolean).join(' · ')}
          </ScriptText>
        </View>
      </Pressable>
      {lastAzan && onPlayLast ? (
        <Pressable
          onPress={() => onPlayLast(mosque)}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityState={{ selected: lastPlaying }}
          accessibilityLabel={
            lastPlaying
              ? t('feed.pause')
              : `${lastAzan.prayerName ? t('live.playLastNamed', { name: prayerName(lastAzan.prayerName) }) : t('live.playLast')}, ${mosqueName(mosque)}`
          }
          style={({ pressed }) => [styles.lastBtn, lastPlaying && styles.subOn, pressed && styles.pressed]}>
          <Ionicons name={lastPlaying ? 'pause' : 'play'} size={14} color={lastPlaying ? paper.onInk : paper.ink} />
          <ScriptText style={[styles.lastText, lastPlaying && { color: paper.onInk }]} numberOfLines={1}>
            {lastPlaying
              ? clockText(lastSeconds)
              : lastAzan.prayerName
                ? t('feed.lastNamed', { name: prayerName(lastAzan.prayerName) })
                : t('feed.lastPlain')}
          </ScriptText>
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => onToggle(mosque)}
        hitSlop={6}
        accessibilityRole="switch"
        aria-checked={subscribed}
        accessibilityLabel={t(subscribed ? 'feed.unsubA11y' : 'feed.subA11y', { name: mosqueName(mosque) })}
        style={({ pressed }) => [styles.bell, subscribed && styles.subOn, pressed && styles.pressed]}>
        <Ionicons
          name={subscribed ? 'notifications' : 'notifications-outline'}
          size={18}
          color={subscribed ? paper.onInk : paper.ink}
        />
      </Pressable>
    </View>
  )
})

function ShowMore({ onPress }: { onPress: () => void }) {
  const styles = useStyles()
  const { t } = useLanguage()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
      <Text style={styles.moreText}>{t('owner.showMore')}</Text>
    </Pressable>
  )
}

function SubPill({ on, name, onPress }: { on: boolean; name: string; onPress: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, placeName } = useLanguage()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={t(on ? 'feed.unsubA11y' : 'feed.subA11y', { name: placeName(name) })}
      style={[styles.sub, on && styles.subOn]}>
      <Ionicons name={on ? 'notifications' : 'notifications-outline'} size={14} color={on ? paper.onInk : paper.muted} />
      <Text style={[styles.subText, on && { color: paper.onInk }]}>{on ? t('feed.subscribed') : t('feed.subscribe')}</Text>
    </Pressable>
  )
}

/**
 * Makkah and Madinah. Their official streams run all day and nobody there tells PrayNow when an
 * azan starts, so the rows and the bell go by the Umm al-Qura timetable.
 */
function HaramainLive({ now }: { now: Date }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t, formatClock, prayerName } = useLanguage()
  const narrow = useWindowDimensions().width < 480
  const alerts = useHaramainAlerts()
  const alertText = useHaramainAlertText()
  const [open, setOpen] = useState<HaramainKey | null>(null)

  // One sound at a time: a mosque's azan closes the video, and so does leaving the tab.
  useEffect(
    () =>
      subscribeAzan(() => {
        if (getAzanState().playing) setOpen(null)
      }),
    [],
  )
  useFocusEffect(useCallback(() => () => setOpen(null), []))

  const rows = HARAMAIN.map((place) => ({ place, ...haramainStatus(place, now) }))
  // The one with its azan now goes first, but never while a video is open: moving it would restart it.
  if (!open) rows.sort((a, b) => Number(Boolean(b.current)) - Number(Boolean(a.current)))

  const onPlay = (place: HaramainPlace) => {
    if (!HARAMAIN_PLAYS_HERE) {
      void stopAzan()
      void Linking.openURL(place.url).catch(() => {})
      return
    }
    if (open !== place.key) void stopAzan()
    setOpen(open === place.key ? null : place.key)
  }

  const onBell = async (key: HaramainKey, name: string) => {
    const turnOn = !alerts.includes(key)
    const result = await setHaramainAlert(key, turnOn, alertText).catch(() => 'unsupported' as const)
    if (turnOn && result === 'denied') showToast(t('home.allowNotifications'), 'notifications-off-outline')
    else if (turnOn && result !== 'scheduled') showToast(t('mosque.updateFailTitle'), 'notifications-off-outline')
    else showToast(t(turnOn ? 'feed.haramainOn' : 'feed.haramainOff', { name }), turnOn ? 'checkmark-circle' : 'notifications-off-outline')
  }

  return (
    <>
      <SectionTitle title={t('feed.haramainTitle')} count={t('feed.haramainAllDay')} />
      <View style={styles.list}>
        {rows.map(({ place, current, next }, index) => {
          const name = t(place.key === 'makkah' ? 'feed.makkahName' : 'feed.madinahName')
          const city = t(place.key === 'makkah' ? 'feed.makkahPlace' : 'feed.madinahPlace')
          const isOpen = open === place.key
          const belled = alerts.includes(place.key)
          const shown = current ?? next
          const here = shown.at.getHours() * 60 + shown.at.getMinutes()
          const there = saudiMinutes(shown.at)
          const label = isOpen
            ? t('common.close')
            : current
              ? t('feed.listenLive')
              : t(HARAMAIN_PLAYS_HERE ? 'feed.playLive' : 'feed.watchLive')
          const onDark = isOpen ? paper.ink : current ? '#FFFFFF' : paper.onInk
          return (
            <View key={place.key} style={index > 0 && styles.rowBorder}>
              <View style={styles.row}>
                <View style={styles.rowMain}>
                  <View style={styles.rowTime}>
                    {current ? (
                      <Text style={[styles.rowClock, styles.haramNow]} numberOfLines={1}>{t('feed.haramainNow')}</Text>
                    ) : (
                      <Text style={styles.rowClock} numberOfLines={1}>{formatClock(formatMinutesAsTime(here))}</Text>
                    )}
                    <ScriptText style={styles.rowSub} numberOfLines={1}>{prayerName(shown.prayer)}</ScriptText>
                  </View>
                  <View style={styles.cardTitle}>
                    <ScriptText style={styles.rowName} numberOfLines={2}>{name}</ScriptText>
                    <ScriptText style={[styles.rowSub, current && styles.haramNow]} numberOfLines={2}>
                      {current
                        ? `${city} · ${t('feed.haramainAzanTime')}`
                        : here === there
                          ? city
                          : `${city} · ${t('feed.haramainThere', { time: formatClock(formatMinutesAsTime(there)) })}`}
                    </ScriptText>
                  </View>
                </View>
                <Pressable
                  onPress={() => onPlay(place)}
                  hitSlop={4}
                  accessibilityRole={HARAMAIN_PLAYS_HERE ? 'button' : 'link'}
                  accessibilityLabel={isOpen ? label : t('feed.haramainA11y', { name })}
                  style={({ pressed }) => [
                    styles.haramBtn,
                    narrow && styles.haramBtnRound,
                    current && styles.haramBtnNow,
                    isOpen && styles.haramBtnOpen,
                    pressed && styles.pressed,
                  ]}>
                  <Ionicons name={isOpen ? 'close' : 'play'} size={narrow ? 18 : 14} color={onDark} />
                  {narrow ? null : (
                    <Text style={[styles.haramBtnText, { color: onDark }]} numberOfLines={1}>{label}</Text>
                  )}
                </Pressable>
                {/* A browser can't ring once the page is closed, so only phones have the bell. */}
                {Platform.OS === 'web' ? null : (
                  <Pressable
                    onPress={() => void onBell(place.key, name)}
                    hitSlop={4}
                    accessibilityRole="switch"
                    aria-checked={belled}
                    accessibilityLabel={t(belled ? 'feed.unsubA11y' : 'feed.subA11y', { name })}
                    style={({ pressed }) => [styles.bell, belled && styles.subOn, pressed && styles.pressed]}>
                    <Ionicons
                      name={belled ? 'notifications' : 'notifications-outline'}
                      size={18}
                      color={belled ? paper.onInk : paper.ink}
                    />
                  </Pressable>
                )}
              </View>
              {isOpen ? (
                <View style={styles.haramVideo}>
                  <HaramainPlayer channelId={place.channelId} title={t('feed.haramainA11y', { name })} />
                  <Pressable
                    onPress={() => void Linking.openURL(place.url).catch(() => {})}
                    hitSlop={8}
                    accessibilityRole="link"
                    style={({ pressed }) => [styles.haramLink, pressed && styles.pressed]}>
                    <Text style={styles.haramLinkText}>{t('feed.openYoutube')}</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          )
        })}
      </View>
    </>
  )
}

/** One line: the title, its count beside it, and any control (`children`) at the far end. */
function SectionTitle({
  title,
  count,
  countLabel,
  children,
}: {
  title: string
  count?: string
  countLabel?: string
  children?: ReactNode
}) {
  const styles = useStyles()
  const { language } = useLanguage()
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, scriptTextStyle(18, language)]}>{title}</Text>
      {count ? (
        <View style={styles.sectionCount}>
          <Text style={[styles.sectionCountText, scriptTextStyle(12, language)]} accessibilityLabel={countLabel}>
            {count}
          </Text>
        </View>
      ) : null}
      {children ? <View style={styles.sectionEnd}>{children}</View> : null}
    </View>
  )
}

function MiniPlayer({
  mosque,
  seconds,
  bottom,
  onStop,
  placeName,
  saved = null,
}: {
  mosque: Mosque
  seconds: number
  bottom: number
  onStop: () => void
  placeName: (value: string) => string
  /** Set while a saved azan plays instead of a live one. */
  saved?: LastAzanRecording | null
}) {
  const mini = useMiniStyles()
  const { t, mosqueName, prayerName } = useLanguage()
  const reduce = useReducedMotion() || !LIVE_PILL_MOVES
  const spin = useSharedValue(0)
  useEffect(() => {
    if (reduce) return
    spin.value = withRepeat(withTiming(360, { duration: 2000, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(spin)
  }, [reduce, spin])
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }))
  return (
    <Animated.View entering={LIVE_PILL_MOVES ? FadeInDown.duration(220) : undefined} style={[mini.bar, { bottom }]}>
      <View style={mini.mark}>
        {LIVE_PILL_MOVES ? (
          <Animated.View style={[mini.spin, spinStyle]}>
            <GradientFill colors={RAINBOW} />
          </Animated.View>
        ) : null}
        <Ionicons name="radio" size={16} color="#FFFFFF" />
      </View>
      <View style={mini.text}>
        <ScriptText style={mini.name} numberOfLines={1}>
          {mosqueName(mosque)}
        </ScriptText>
        <View style={mini.sub}>
          {saved ? null : <BlinkDot color="#FF4D3D" size={6} />}
          <Text style={mini.time}>
            {saved
              ? t('feed.miniLast', {
                  name: saved.prayerName ? t('feed.lastNamed', { name: prayerName(saved.prayerName) }) : t('feed.lastPlain'),
                  time: clockText(seconds),
                })
              : t('feed.miniLive', { time: clockText(seconds) })}
          </Text>
        </View>
      </View>
      <Pressable onPress={onStop} accessibilityRole="button" accessibilityLabel={t('feed.pause')} style={mini.stop}>
        <Ionicons name="pause" size={18} color="#0C1D3B" />
      </Pressable>
    </Animated.View>
  )
}

const air = StyleSheet.create({
  wrap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  ripple: {
    position: 'absolute',
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'rgba(255,77,61,0.6)',
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
})

const useButtonStyles = makeStyles(() => ({
  shadow: {
    marginTop: 12,
    borderRadius: 999,
    shadowColor: '#FF4D3D',
    shadowOpacity: 0.4,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: livePillElevation(8),
  },
  pill: { minHeight: 60, borderRadius: 999, overflow: LIVE_PILL_OVERFLOW, justifyContent: 'center', backgroundColor: LIVE_PILL_BASE },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingLeft: 6, paddingRight: 14 },
  knobSlot: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  knob: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  knobRing: { position: 'absolute', width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: '#FFFFFF' },
  textCol: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontFamily: F.bold, fontSize: 16, color: '#FFFFFF' },
  chip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 3,
    paddingLeft: 8,
    paddingRight: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(9,20,44,0.72)',
  },
  chipElapsed: { fontFamily: F.semi, fontSize: 12, color: '#FFD79A' },
  chipCount: { fontFamily: F.heavy, fontSize: 13, color: '#FFFFFF' },
  chipLabel: { fontFamily: F.semi, fontSize: 12, color: '#FFFFFF' },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 24 },
  bar: { width: 3.5, borderRadius: 2, backgroundColor: '#FF9A3D' },
  sheen: { position: 'absolute', top: 0, bottom: 0, width: 60 },
}))

const useMiniStyles = makeStyles(() => ({
  bar: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 999,
    backgroundColor: '#14232F',
  },
  mark: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: LIVE_PILL_BASE },
  spin: { position: 'absolute', width: 52, height: 52 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: F.bold, fontSize: 14, color: '#FFFFFF' },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  time: { fontFamily: F.semi, fontSize: 12, color: '#C9D4E0' },
  stop: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
}))

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const page = paper.page
  const card = paper.card
  const ink = paper.ink
  const muted = paper.muted
  const line = paper.line
  const tile = paper.chip
  const onInk = paper.onInk
  return {
    screen: { flex: 1, backgroundColor: page },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingLeft: 16,
      paddingRight: 12,
      paddingBottom: 8,
    },
    brand: { fontFamily: F.bold, fontSize: 11, letterSpacing: 1.6, color: muted },
    title: { fontFamily: F.display, fontSize: 26, lineHeight: 36, color: ink, letterSpacing: -0.3, marginTop: 1 },
    headSide: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, justifyContent: 'flex-end' },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      height: 46,
      marginHorizontal: 12,
      marginBottom: 8,
      paddingHorizontal: 16,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: line,
      backgroundColor: card,
    },
    searchFocused: { borderColor: ink },
    // The bar shows focus itself, so drop the browser's own box around the text.
    searchInput: { flex: 1, minWidth: 0, height: '100%', fontFamily: F.medium, fontSize: 14.5, color: ink, outlineStyle: 'none' } as never,
    scroll: { paddingHorizontal: 12, paddingTop: 4 },
    air: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
      marginTop: 2,
      marginBottom: 10,
      borderRadius: 22,
      backgroundColor: paper.hero,
    },
    airText: { flex: 1, minWidth: 0 },
    airTitle: { fontFamily: F.bold, fontSize: 17, lineHeight: 23, color: paper.onHero },
    airSub: { fontFamily: F.medium, fontSize: 13, lineHeight: 19, color: paper.heroMuted, marginTop: 1 },
    loader: { marginVertical: 24 },
    card: {
      backgroundColor: card,
      borderRadius: 26,
      borderWidth: 1,
      borderColor: line,
      padding: 14,
      marginBottom: 10,
    },
    cardPlaying: { borderColor: '#FF4D3D' },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    cardTitle: { flex: 1, minWidth: 0 },
    name: { fontFamily: F.display, fontSize: 20, lineHeight: 32, color: ink, overflow: 'visible', paddingTop: 2 },
    subline: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
    sublineText: { flex: 1, fontFamily: F.medium, fontSize: 13, color: muted },
    sublineBold: { fontFamily: F.bold, color: ink },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 5,
      paddingLeft: 8,
      paddingRight: 10,
      borderRadius: 999,
      backgroundColor: '#FF4D3D',
    },
    badgeText: { fontFamily: F.heavy, fontSize: 11, letterSpacing: 0.6, color: '#FFFFFF' },
    times: { flexDirection: 'row', gap: 8, marginTop: 12 },
    timeTile: {
      flex: 1,
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 14,
      backgroundColor: tile,
    },
    timeLabel: { fontFamily: F.semi, fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase', color: muted },
    timeValue: { fontFamily: F.heavy, fontSize: 16, color: ink, marginTop: 2 },
    stat: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 },
    status: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
    statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FF4D3D' },
    statusText: { flexShrink: 1, fontFamily: F.semi, fontSize: 12.5, color: dark ? '#FF8A7A' : '#D93A2B' },
    sub: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 7,
      paddingLeft: 10,
      paddingRight: 12,
      borderRadius: 999,
      backgroundColor: tile,
    },
    subOn: { backgroundColor: ink },
    subText: { fontFamily: F.bold, fontSize: 12.5, color: muted },
    // Wraps only when large phone text leaves no room for the control.
    section: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: 8,
      rowGap: 4,
      marginTop: 4,
      marginBottom: 6,
      marginLeft: 4,
    },
    sectionTitle: { fontFamily: F.display, fontSize: 18, lineHeight: 26, color: ink },
    sectionCount: { paddingHorizontal: 8, paddingVertical: 1, borderRadius: 999, backgroundColor: line },
    sectionCountText: { fontFamily: F.bold, fontSize: 12, lineHeight: 18, color: muted },
    sectionEnd: { marginLeft: 'auto' },
    list: { backgroundColor: card, borderRadius: 22, borderWidth: 1, borderColor: line, overflow: 'hidden', marginBottom: 10 },
    rowBorder: { borderTopWidth: 1, borderTopColor: line },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 12 },
    rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingLeft: 14 },
    rowTime: { width: 70 },
    rowClock: { fontFamily: F.bold, fontSize: 14.5, lineHeight: 22, color: ink },
    rowName: { fontFamily: F.bold, fontSize: 15, lineHeight: 22, color: ink, overflow: 'visible' },
    rowSub: { fontFamily: F.medium, fontSize: 12.5, color: muted, marginTop: 1 },
    bell: { width: 40, height: 40, borderRadius: 20, backgroundColor: tile, alignItems: 'center', justifyContent: 'center' },
    lastBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, maxWidth: 120, paddingHorizontal: 12, borderRadius: 17, backgroundColor: tile },
    lastText: { flexShrink: 1, fontFamily: F.bold, fontSize: 12.5, color: ink },
    haramNow: { color: dark ? '#FF8A7A' : '#D93A2B' },
    haramBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 34, paddingHorizontal: 13, borderRadius: 17, backgroundColor: ink },
    haramBtnRound: { width: 40, height: 40, borderRadius: 20, paddingHorizontal: 0 },
    haramBtnNow: { backgroundColor: '#C62F22' },
    haramBtnOpen: { backgroundColor: tile },
    haramBtnText: { fontFamily: F.bold, fontSize: 12.5 },
    haramVideo: { paddingHorizontal: 10, paddingBottom: 6 },
    haramLink: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 10 },
    haramLinkText: { fontFamily: F.semi, fontSize: 12.5, color: muted, textDecorationLine: 'underline' },
    pressed: { opacity: 0.65 },
    more: {
      alignSelf: 'center',
      minHeight: 42,
      justifyContent: 'center',
      marginTop: 2,
      marginBottom: 10,
      paddingHorizontal: 20,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: line,
      backgroundColor: card,
    },
    moreText: { fontFamily: F.bold, fontSize: 14, color: ink },
    tip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
      marginBottom: 10,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: line,
      backgroundColor: card,
    },
    tipText: { flex: 1, fontFamily: F.medium, fontSize: 13.5, lineHeight: 20, color: muted },
    liveNote: { fontFamily: F.bold, fontSize: 12, color: dark ? '#FF8A7A' : '#D93A2B', marginTop: 2 },
    note: { fontFamily: F.medium, fontSize: 14, lineHeight: 21, color: muted, textAlign: 'center', paddingVertical: 22, paddingHorizontal: 14 },
    toast: { position: 'absolute', left: 24, right: 24, alignItems: 'center' },
    toastText: {
      fontFamily: F.semi,
      fontSize: 13,
      color: onInk,
      backgroundColor: ink,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 14,
      overflow: 'hidden',
      textAlign: 'center',
    },
  }
})
