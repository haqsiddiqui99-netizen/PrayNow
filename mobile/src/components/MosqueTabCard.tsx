import { useSharedNow } from '@/src/hooks/useSharedNow'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { Ionicons } from '@expo/vector-icons'
import { showToast } from '@/src/components/AppToast'
import { LIVE_PILL_BASE, LIVE_PILL_MOVES, LIVE_PILL_OVERFLOW, LivePillFill, livePillElevation } from '@/src/components/LivePillFill'
import { memo, useCallback, useEffect, useState } from 'react'
import {
  Alert,
  LayoutAnimation,
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
  Platform,
} from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { useRouter } from 'expo-router'
import { FacilityChecklist } from '@/src/components/FacilityChecklist'
import { MosqueEventsList } from '@/src/components/MosqueEventsList'
import { ScriptText } from '@/src/components/ScriptText'
import { JanazaBanner } from '@/src/components/JanazaBanner'
import { MosqueCorrectionSheet } from '@/src/components/MosqueCorrectionSheet'
import { MosqueReminderSheet } from '@/src/components/MosqueReminderSheet'
import type { CityPrayerConfig } from '@/src/config/cityPrayerConfig'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { hasActiveReminders, useMosqueNotify } from '@/src/context/MosqueNotifyContext'
import { MosqueFacilitiesRow, MosqueNoticesRow } from '@/src/components/MosqueNoticesRows'
import { MosqueStaffAccordion } from '@/src/components/MosqueStaffAccordion'
import { PanelRow, PanelRowIcon } from '@/src/components/PanelRow'
import { TimesCheckedTag } from '@/src/components/TimesCheck'
import { SchoolLabel } from '@/src/components/SchoolLabel'
import { mosqueSchoolLabel } from '@/src/utils/mosqueSort'
import { scriptFontSize } from '@/src/utils/scriptText'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useEndedAzan, useLiveSession, useMosqueLive } from '@/src/hooks/useLiveAzanSession'
import { refreshLiveSessions } from '@/src/store/liveAzanSessions'
import type { Mosque, PrayerName, TravelMode } from '@/src/types'
import { fetchLastAzan, type LastAzanRecording } from '@/src/services/api'
import { getAzanState, stopAzan, subscribeAzan, toggleLastAzan, toggleLiveAzan } from '@/src/utils/azanAudio'
import { getJumaSessions } from '@/src/utils/jumaTimings'
import { openGoogleMaps } from '@/src/utils/maps'
import { mosqueMessage, shareToWhatsApp } from '@/src/utils/share'
import {
  getCurrentPrayerForMosques,
  getLivePrayerInfo,
  isFriday,
  parseTime,
} from '@/src/utils/prayerSchedule'


const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

const BC = {
  live: '#FF4D3D',
  amber: '#FFB020',
  pink: '#FF5CAA',
  aqua: '#35C6E8',
  mint: '#7DF0C6',
}

const WAVE_HEIGHTS = [8, 14, 22, 12, 18, 26, 10, 16, 7]

const F = {
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  heavy: 'Figtree_800ExtraBold',
  display: 'Newsreader_600SemiBold',
  displayLight: 'Newsreader_500Medium',
} as const

const formatIN = (n: number): string => {
  const s = Math.round(n).toString()
  if (s.length <= 3) return s
  const last = s.slice(-3)
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${rest},${last}`
}

const formatElapsed = (sec: number): string =>
  `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

function clockParts(value: string) {
  const match = (value || '').trim().match(/^(.*?)\s*(AM|PM)$/i)
  if (!match) return { time: value || '\u2014', mer: '' }
  return { time: match[1], mer: match[2].toUpperCase() }
}

function slotTimes(mosque: Mosque, name: PrayerName, now: Date) {
  const juma = name === 'Dhuhr' && isFriday(now)
  const slot = mosque.timings[name]
  return {
    azan: juma && mosque.jumaTimings?.khutba ? mosque.jumaTimings.khutba : slot?.azan || '\u2014',
    jamat: juma && mosque.jumaTimings?.namaz ? mosque.jumaTimings.namaz : slot?.jamat || '\u2014',
  }
}

/** The last time the prayer can be read. It comes from the city's times, so it is the same for every mosque there. */
function endClock(config: CityPrayerConfig, name: PrayerName) {
  return clockParts(name === 'Fajr' ? config.fajrNamazEnd : config.prayerSchedule.find((p) => p.name === name)?.end ?? '')
}

/** Last azan that has already been called, and the clock of the one after it. */
function azanBookends(mosque: Mosque, now: Date): { ended: string; endedClock: string; nextClock: string } | null {
  const friday = isFriday(now)
  const marks: { name: string; clock: string; min: number }[] = []
  for (const name of PRAYERS) {
    if (friday && name === 'Dhuhr') {
      const sessions = getJumaSessions(mosque.jumaTimings, mosque.timings?.Dhuhr?.azan || '').filter((session) =>
        session.azan.trim(),
      )
      if (sessions.length) {
        for (const session of sessions) {
          const min = parseTime(session.azan)
          if (Number.isFinite(min)) marks.push({ name: 'Juma', clock: session.azan.trim(), min })
        }
        continue
      }
    }
    const clock = slotTimes(mosque, name, now).azan
    const min = parseTime(clock)
    if (clock && clock !== '\u2014' && Number.isFinite(min)) marks.push({ name, clock, min })
  }
  if (!marks.length) return null
  marks.sort((a, b) => a.min - b.min)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const past = marks.filter((mark) => mark.min <= nowMin)
  const ended = past.length ? past[past.length - 1] : marks[marks.length - 1]
  const next = marks.find((mark) => mark.min > nowMin) ?? marks[0]
  return { ended: ended.name, endedClock: ended.clock, nextClock: next.clock }
}

function prayerIcon(name: PrayerName) {
  if (name === 'Fajr') return 'cloudy-night-outline' as const
  if (name === 'Dhuhr') return 'sunny-outline' as const
  if (name === 'Asr') return 'partly-sunny-outline' as const
  if (name === 'Maghrib') return 'moon-outline' as const
  return 'moon' as const
}

type WaveBarProps = { base: number; index: number; active: boolean }

/** Moving bars change their height on every frame, which phones handle badly, so there they stay still. */
const WaveBar = memo(function WaveBar(props: WaveBarProps) {
  const btn = useButtonStyles()
  if (LIVE_PILL_MOVES) return <MovingWaveBar {...props} />
  return <View style={[btn.bar, { height: props.base }]} />
})

const MovingWaveBar = memo(function MovingWaveBar({
  base,
  index,
  active,
}: WaveBarProps) {
  const btn = useButtonStyles()
  const h = useSharedValue(base)
  useEffect(() => {
    if (active) {
      const d = 450 + ((index * 83) % 350)
      h.value = withDelay(
        (index * 57) % 400,
        withRepeat(
          withSequence(
            withTiming(26, { duration: d, easing: Easing.inOut(Easing.quad) }),
            withTiming(5, { duration: d, easing: Easing.inOut(Easing.quad) }),
          ),
          -1,
          false,
        ),
      )
    } else {
      cancelAnimation(h)
      h.value = withTiming(base, { duration: 200 })
    }
  }, [active, base, index, h])
  const style = useAnimatedStyle(() => ({ height: h.value }))
  return <Animated.View style={[btn.bar, style]} />
})

const LATE_LIMIT_S = 60 * 60

/** Seconds until `clock` ("8:00 PM"), taking whichever of yesterday, today or tomorrow is within 12 hours. */
function secondsUntil(clock: string, now: Date): number | null {
  const match = clock.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i)
  if (!match) return null
  let hours = Number(match[1])
  const period = match[3]?.toUpperCase()
  if (period === 'PM' && hours !== 12) hours += 12
  if (period === 'AM' && hours === 12) hours = 0
  const target = new Date(now)
  target.setHours(hours, Number(match[2]), 0, 0)
  let diff = Math.round((target.getTime() - now.getTime()) / 1000)
  if (diff < -12 * 3600) diff += 24 * 3600
  else if (diff > 12 * 3600) diff -= 24 * 3600
  return diff
}

/** An azan may be given this much before its set time and still be that one, not an earlier Juma's. */
const EARLY_LIMIT_S = 30 * 60

/** "8:03 PM" when the live azan stopped, if the mosque gave the azan the card calls over. */
function stoppedClock(last: { ended: string; endedClock: string } | null, live: { prayer: string; endedAt: string } | null) {
  if (!last || !live || live.prayer !== (last.ended === 'Juma' ? 'Dhuhr' : last.ended)) return null
  const at = new Date(live.endedAt)
  const early = secondsUntil(last.endedClock, at)
  if (early !== null && early > EARLY_LIMIT_S) return null
  return { time: `${at.getHours() % 12 || 12}:${String(at.getMinutes()).padStart(2, '0')}`, mer: at.getHours() < 12 ? 'AM' : 'PM' }
}

function clockText(totalSeconds: number) {
  const s = Math.abs(totalSeconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Time left to the set azan time, then how late it is, for up to an hour. Starting early or late stays allowed. */
function AzanCountdown({ azanTime }: { azanTime: string }) {
  const btn = useButtonStyles()
  const { t, digits } = useLanguage()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const left = secondsUntil(azanTime, now)
  if (left === null || left < -LATE_LIMIT_S) return null
  const late = left < 0
  return (
    <View style={btn.countdown} accessibilityLabel={late ? t('live.azanLateA11y', { time: clockText(left) }) : t('live.azanInA11y', { time: clockText(left) })}>
      <Text style={btn.countdownLabel}>{late ? t('live.azanLate') : left === 0 ? t('live.azanNow') : t('live.azanIn')}</Text>
      <Text style={[btn.countdownTime, late && btn.countdownLate]}>
        {late ? '+' : ''}
        {digits(clockText(left))}
      </Text>
    </View>
  )
}

type TabLiveButtonProps = {
  isPlaying: boolean
  onPress: () => void
  listeners?: number
  azanTime?: string
  title?: string
  icon?: 'play' | 'pause' | 'mic' | 'stop'
  actionLabel?: string
  /** Shows a countdown to `azanTime` in place of the wave until it plays. */
  countdown?: boolean
}

type QuietAzanProps = {
  /** e.g. "Maghrib azan is over". */
  headline: string
  /** e.g. "Next azan at 8:04 PM". */
  note: string
  /** Set when a saved azan can be played, e.g. "Play last Maghrib azan". Without it the button is dimmed. */
  replayLabel?: string
  /** e.g. "Playing last Maghrib azan". */
  playingLabel: string
  playing: boolean
  onReplay: () => void
}

/**
 * Shown while no azan is live: the status is only to read, and the saved azan has a button of its own.
 * Every mosque gets the same box, also one with no azan times or saved azan yet.
 * It is kept apart from the live button because phones can keep old border and background drawing when
 * one view switches between the two looks.
 */
const QuietAzan = memo(function QuietAzan({ headline, note, replayLabel, playingLabel, playing, onReplay }: QuietAzanProps) {
  const btn = useButtonStyles()
  const { t, digits, language } = useLanguage()
  const { mode } = useTheme()
  const dark = mode === 'dark'
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    setElapsed(0)
    if (!playing) return
    const id = setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [playing])

  const ink = dark ? '#BDC7E3' : '#6B645A'
  const actionInk = playing ? (dark ? '#0F1F2E' : '#FFFFFF') : dark ? '#EEF1FA' : '#0F1F2E'

  return (
    <View style={[btn.quiet, { backgroundColor: dark ? '#18213D' : '#F3F0E8', borderColor: dark ? 'rgba(255,255,255,0.08)' : '#E4DDD0' }]}>
      <View style={[btn.quietIcon, { backgroundColor: dark ? '#2A3454' : '#E7E2D6' }]}>
        <Ionicons name="moon-outline" size={18} color={ink} />
      </View>
      <View style={btn.textCol} accessible accessibilityLabel={`${headline}. ${playing ? playingLabel : note}`}>
        <ScriptText numberOfLines={2} style={[btn.quietTitle, { color: dark ? '#C9D0E6' : '#5C564E', fontSize: scriptFontSize(15, language) }]}>
          {headline}
        </ScriptText>
        <ScriptText numberOfLines={2} style={[btn.quietNote, { color: ink }]}>
          {playing ? playingLabel : note}
        </ScriptText>
      </View>
      <Pressable
        onPress={(event) => {
          event?.stopPropagation?.()
          onReplay()
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={playing ? playingLabel : replayLabel ?? t('live.noSavedAzan')}
        accessibilityState={{ selected: playing }}
        style={({ pressed }) => [
          btn.replay,
          playing
            ? { backgroundColor: dark ? '#EEF1FA' : '#0F1F2E', borderColor: dark ? '#EEF1FA' : '#0F1F2E' }
            : { backgroundColor: dark ? '#2A3454' : '#FFFFFF', borderColor: dark ? 'rgba(255,255,255,0.16)' : '#D9D2C4' },
          !playing && !replayLabel && { opacity: 0.5 },
          pressed && { opacity: 0.75 },
        ]}>
        <Ionicons name={playing ? 'pause' : 'play'} size={15} color={actionInk} />
        <ScriptText style={[btn.replayText, { color: actionInk }]} numberOfLines={1}>
          {playing ? digits(formatElapsed(elapsed)) : t('live.lastAzan')}
        </ScriptText>
      </Pressable>
    </View>
  )
})

/** The bright button: listen to a live azan, or give one. */
export const TabLiveButton = memo(function TabLiveButton({
  isPlaying,
  onPress,
  listeners = 0,
  azanTime = '',
  title: titleOverride,
  icon,
  actionLabel,
  countdown = false,
}: TabLiveButtonProps) {
  const btn = useButtonStyles()
  const { t, digits } = useLanguage()
  const reduce = useReducedMotion() || !LIVE_PILL_MOVES
  const playing = isPlaying
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [elapsed, setElapsed] = useState(0)
  const spin = useSharedValue(0)
  const sheenX = useSharedValue(-120)
  const pulse = useSharedValue(1)
  const ring = useSharedValue(0)

  useEffect(() => {
    cancelAnimation(spin)
    spin.value = 0
    if (reduce) return
    spin.value = withRepeat(
      withTiming(360, { duration: playing ? 1600 : 3200, easing: Easing.linear }),
      -1,
      false,
    )
  }, [playing, reduce, spin])

  useEffect(() => {
    cancelAnimation(sheenX)
    sheenX.value = -120
    if (reduce || box.w <= 0) return
    sheenX.value = withRepeat(
      withSequence(
        withTiming(-120, { duration: 0 }),
        withDelay(2200, withTiming(box.w + 120, { duration: 1400, easing: Easing.inOut(Easing.quad) })),
      ),
      -1,
      false,
    )
  }, [reduce, box.w, sheenX])

  useEffect(() => {
    cancelAnimation(pulse)
    cancelAnimation(ring)
    pulse.value = 1
    ring.value = 0
    if (reduce) return
    if (playing) {
      ring.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.out(Easing.quad) }), -1, false)
    } else {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.06, { duration: 1200, easing: Easing.inOut(Easing.quad) }),
          withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) }),
        ),
        -1,
        false,
      )
    }
  }, [playing, reduce, pulse, ring])

  useEffect(() => {
    if (!playing) {
      setElapsed(0)
      return
    }
    const id = setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [playing])

  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }))
  const sheenStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sheenX.value }, { skewX: '-20deg' }],
  }))
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }))
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.7 * (1 - ring.value),
    transform: [{ scale: 1 + 0.5 * ring.value }],
  }))

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setBox((b) => (b.w === width && b.h === height ? b : { w: width, h: height }))
  }, [])

  const handlePress = useCallback(
    (event?: { stopPropagation?: () => void }) => {
      event?.stopPropagation?.()
      onPress()
    },
    [onPress],
  )

  const title = titleOverride ?? (playing ? t('live.listening') : t('live.listen'))
  const knobIcon = icon ?? (playing ? 'pause' : 'play')

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={actionLabel ?? (playing ? t('live.pause') : t('live.listenA11y'))}
      accessibilityState={{ selected: playing }}
      style={({ pressed }) => [btn.shadowWrap, pressed && { transform: [{ scale: 0.982 }] }]}>
      <View style={btn.pill} onLayout={onLayout}>
        <LivePillFill box={box} spinStyle={spinStyle} sheenStyle={reduce ? undefined : sheenStyle} sheenBox={btn.sheen} />
        <View style={btn.row}>
          <View style={btn.knobSlot}>
            {playing && LIVE_PILL_MOVES ? <Animated.View style={[btn.knobRing, ringStyle]} /> : null}
            <Animated.View style={[btn.knob, LIVE_PILL_MOVES && knobStyle]}>
              <Ionicons name={knobIcon} size={22} color="#0C1D3B" style={knobIcon === 'play' ? { marginLeft: 2 } : undefined} />
            </Animated.View>
          </View>
          <View style={btn.textCol}>
            <ScriptText numberOfLines={1} style={btn.title}>
              {title}
            </ScriptText>
            <View style={btn.chip}>
              <Ionicons name="headset" size={14} color={BC.mint} />
              {playing && <Text style={btn.chipElapsed}>{digits(formatElapsed(elapsed))} ·</Text>}
              <Text style={btn.chipCount}>{digits(formatIN(listeners))}</Text>
              <Text style={btn.chipLabel}>{t('live.chip')}</Text>
            </View>
          </View>
          {countdown && !playing && azanTime ? (
            <AzanCountdown azanTime={azanTime} />
          ) : (
            <View style={btn.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {WAVE_HEIGHTS.map((h, i) => (
                <WaveBar key={i} base={h} index={i} active={playing && !reduce} />
              ))}
            </View>
          )}
        </View>
      </View>
    </Pressable>
  )
})

const useButtonStyles = makeStyles(() => ({
  shadowWrap: {
    borderRadius: 999,
    shadowColor: BC.live,
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: livePillElevation(10),
  },
  quiet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 62,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  quietIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  quietTitle: { fontFamily: F.bold, lineHeight: 20 },
  quietNote: { fontFamily: F.medium, fontSize: 13 },
  replay: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    minWidth: 84,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
  },
  replayText: { fontFamily: F.bold, fontSize: 13 },
  pill: {
    minHeight: 68,
    borderRadius: 999,
    overflow: LIVE_PILL_OVERFLOW,
    justifyContent: 'center',
    backgroundColor: LIVE_PILL_BASE,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 16,
    gap: 12,
  },
  knobSlot: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  knob: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 4 },
    elevation: livePillElevation(6),
  },
  sheen: { position: 'absolute', top: 0, bottom: 0, width: 60 },
  knobRing: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  textCol: { flex: 1, minWidth: 0, gap: 3 },
  title: {
    fontFamily: F.bold,
    fontSize: 17,
    color: '#FFFFFF',
    letterSpacing: -0.1,
  },
  chip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingLeft: 8,
    paddingRight: 11,
    borderRadius: 999,
    backgroundColor: 'rgba(9,20,44,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  chipElapsed: { fontFamily: F.semi, color: '#FFD79A', fontSize: 12.5 },
  chipCount: { fontFamily: F.heavy, color: '#FFFFFF', fontSize: 13.5 },
  chipLabel: { fontFamily: F.semi, color: '#FFFFFF', fontSize: 12.5 },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 26 },
  countdown: {
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(9,20,44,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  countdownLabel: { fontFamily: F.semi, fontSize: 10.5, letterSpacing: 0.4, color: 'rgba(255,255,255,0.75)' },
  countdownTime: { fontFamily: F.heavy, fontSize: 16, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  countdownLate: { color: '#FFD79A' },
  bar: { width: 3.5, borderRadius: 2, backgroundColor: '#FF9A3D' },
}))

function PulseDot({ color, active }: { color: string; active: boolean }) {
  const reduce = useReducedMotion()
  const o = useSharedValue(1)
  useEffect(() => {
    if (active && !reduce) {
      o.value = withRepeat(
        withSequence(withTiming(0.25, { duration: 700 }), withTiming(1, { duration: 700 })),
        -1,
        false,
      )
    } else {
      cancelAnimation(o)
      o.value = 1
    }
    return () => cancelAnimation(o)
  }, [active, reduce, o])
  const style = useAnimatedStyle(() => ({ opacity: o.value }))
  return <Animated.View style={[dotStyle, { backgroundColor: color }, style]} />
}

const dotStyle = { width: 8, height: 8, borderRadius: 4 }

export function MosqueTabCard({
  mosque,
  travelMode,
  showAllPrayers = false,
  hideNeeds = false,
}: {
  mosque: Mosque
  travelMode: TravelMode
  /** The mosque page lists every salah. Home keeps them, and the members, in rows that open inside the box. */
  showAllPrayers?: boolean
  /** The mosque page has its own full list of needs. */
  hideNeeds?: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const router = useRouter()
  const lang = useLanguage()
  const { t, prayerName, formatDistance, placeName, mosqueName, mosqueAddress, digits } = lang
  const merLabel = (mer: string) => (mer === 'PM' ? t('time.pm') : mer === 'AM' ? t('time.am') : mer)
  const { user } = useAuth()
  const { isSubscribed, remindersFor } = useMosqueNotify()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [correctionOpen, setCorrectionOpen] = useState(false)
  const now = useSharedNow()
  const { config: cityPrayer } = useCityPrayer()
  const broadcast = useMosqueLive(mosque.id)
  const endedAzan = useEndedAzan(mosque.id)
  const liveSession = useLiveSession(mosque.id)
  const listeners = liveSession?.listeners ?? 0
  const announcing = liveSession?.kind === 'announcement'
  const [playing, setPlaying] = useState(
    () => getAzanState().id === `${mosque.id}-live` && getAzanState().playing,
  )
  const [playingLast, setPlayingLast] = useState(
    () => getAzanState().id === `${mosque.id}-last` && getAzanState().playing,
  )
  const [lastAzan, setLastAzan] = useState<LastAzanRecording | null>(null)
  const [showAll, setShowAll] = useState(false)
  const subscribed = isSubscribed(mosque.id)
  const savedReminders = remindersFor(mosque.id)
  const reminding = subscribed && hasActiveReminders(savedReminders)

  useEffect(
    () =>
      subscribeAzan(() => {
        const state = getAzanState()
        setPlaying(state.id === `${mosque.id}-live` && state.playing)
        setPlayingLast(state.id === `${mosque.id}-last` && state.playing)
      }),
    [mosque.id],
  )

  useEffect(() => {
    let cancelled = false
    void fetchLastAzan(mosque.id).then((row) => {
      if (!cancelled) setLastAzan(row)
    })
    return () => {
      cancelled = true
    }
  }, [mosque.id, broadcast])

  // The saved azan has no button while the mosque is live, so it gives way to the live one.
  useEffect(() => {
    if (broadcast && playingLast && getAzanState().id === `${mosque.id}-last`) void stopAzan()
  }, [mosque.id, broadcast, playingLast])

  const current = getCurrentPrayerForMosques(now)
  const next = getLivePrayerInfo(now).next.name
  const focus: PrayerName = current?.name ?? next
  const { azan, jamat } = slotTimes(mosque, focus, now)
  // Live only while the mosque's admin is actually broadcasting, never just because it is azan time.
  const capacityLabel = mosque.capacity > 0 ? `${digits(formatIN(mosque.capacity))} ${t('mosque.capacity')}` : ''
  const isLive = broadcast
  const azanClock = clockParts(azan)
  const jamatClock = clockParts(jamat)
  const focusEnd = endClock(cityPrayer, focus)
  const jumaEnd = endClock(cityPrayer, 'Dhuhr')
  const jumaSessions = getJumaSessions(mosque.jumaTimings, mosque.timings?.Dhuhr?.azan || '').filter((session) =>
    [session.azan, session.khutba, session.namaz].some((value) => value?.trim()),
  )
  const dark = mode === 'dark'
  const iconInk = dark ? '#EEF1FA' : '#0F1F2E'
  const liveText = dark ? '#FF8A7A' : '#D93A2B'
  const accent = iconInk
  const chipInk = dark ? '#A9B4F5' : '#1B5E52'
  const panelMuted = dark ? '#BDC7E3' : '#5A6676'

  const onOpenAlerts = (event?: { stopPropagation?: () => void }) => {
    event?.stopPropagation?.()
    if (!user) {
      Alert.alert(t('mosque.signInTitle'), t('mosque.signInBody'), [
        { text: t('mosque.cancel'), style: 'cancel' },
        { text: t('mosque.logIn'), onPress: () => router.push('/login') },
      ])
      return
    }
    setSheetOpen(true)
  }

  const quietAzan = azanBookends(mosque, now)
  const stopped = stoppedClock(quietAzan, endedAzan)
  const idleHeadline = !quietAzan
    ? t('live.azanNotLive', { name: prayerName(focus) })
    : stopped
      ? t('live.azanEndedAt', { name: prayerName(quietAzan.ended), time: `${digits(stopped.time)}\u00A0${merLabel(stopped.mer)}` })
      : t('live.azanOver', { name: prayerName(quietAzan.ended) })
  const nextClock = quietAzan ? clockParts(quietAzan.nextClock) : null
  const nextClockLabel = nextClock
    ? [digits(nextClock.time), nextClock.mer ? merLabel(nextClock.mer) : ''].filter(Boolean).join(' ')
    : ''
  const idleNote = nextClockLabel ? t('live.nextAzan', { time: nextClockLabel }) : t('live.noAzanTimes')

  const replayLabel = lastAzan
    ? lastAzan.prayerName
      ? t('live.playLastNamed', { name: prayerName(lastAzan.prayerName) })
      : t('live.playLast')
    : undefined

  const playingLabel = lastAzan?.prayerName
    ? t('live.playingLastNamed', { name: prayerName(lastAzan.prayerName) })
    : t('live.playingLast')

  const liveFailed = (error: unknown) => {
    Alert.alert(t('mosque.liveTitle'), error instanceof Error ? error.message : t('mosque.liveFail'))
  }

  const onLive = () => {
    void toggleLiveAzan(mosque.id, `${mosque.id}-live`).catch(liveFailed)
  }

  const onLastAzan = () => {
    if (!lastAzan) {
      showToast(t('live.noSavedAzan'), 'information-circle-outline')
      return
    }
    // The list can be a little old; if the mosque has just gone live, the live button takes over.
    void refreshLiveSessions()
    void toggleLastAzan(mosque.id, lastAzan.url).catch(liveFailed)
  }

  const toggleAll = () => {
    LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
    setShowAll((value) => !value)
  }

  const schedule = (
    <>
      <View style={styles.schedule}>
        <View style={styles.columnHead}>
          <View style={styles.flex} />
          <View style={styles.timePair}>
            <Text style={[styles.timeKicker, styles.headCell]}>{t('mosque.azan')}</Text>
            <Text style={[styles.timeKicker, styles.headCell]}>{t('mosque.namaz')}</Text>
            <Text style={[styles.timeKicker, styles.headCell]}>{t('mosque.ends')}</Text>
          </View>
        </View>
        {PRAYERS.map((name) => {
          const times = slotTimes(mosque, name, now)
          const active = name === focus
          const azanClock = clockParts(times.azan)
          const jamatClock = clockParts(times.jamat)
          const end = endClock(cityPrayer, name)
          return (
            <View key={name} style={[styles.slot, active && styles.slotNow]}>
              <View style={[styles.slotIcon, active && styles.slotIconNow]}>
                <Ionicons name={prayerIcon(name)} size={16} color={active ? (dark ? '#F3D7A1' : '#8A5A12') : iconInk} />
              </View>
              <View style={styles.slotNameCol}>
                <Text style={[styles.slotName, active && styles.slotNameNow]} numberOfLines={1}>
                  {prayerName(name)}
                </Text>
                {active ? <Text style={styles.slotNowLabel}>{t('mosque.now')}</Text> : null}
              </View>
              <View style={styles.timePair}>
                <View style={[styles.timeCell, active && styles.timeCellNow]}>
                  <Text style={[styles.timeMain, active && styles.timeMainNow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {digits(azanClock.time)}
                    {azanClock.mer ? <Text style={styles.timeMer}> {merLabel(azanClock.mer)}</Text> : null}
                  </Text>
                </View>
                <View style={[styles.timeCell, active && styles.timeCellNow]}>
                  <Text style={[styles.timeMain, active && styles.timeMainNow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {digits(jamatClock.time)}
                    {jamatClock.mer ? <Text style={styles.timeMer}> {merLabel(jamatClock.mer)}</Text> : null}
                  </Text>
                </View>
                <View style={[styles.timeCell, active && styles.timeCellNow]}>
                  <Text style={[styles.timeMain, styles.endText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {digits(end.time)}
                    {end.mer ? <Text style={styles.timeMer}> {merLabel(end.mer)}</Text> : null}
                  </Text>
                </View>
              </View>
            </View>
          )
        })}
        <View style={styles.jumaBlock}>
          {jumaSessions.length === 0 ? (
            <>
              <Text style={styles.jumaTitle}>{prayerName('Juma')}</Text>
              <Text style={styles.noJuma}>{t('mosque.noJuma')}</Text>
            </>
          ) : (
            <>
              <View style={styles.columnHead}>
                <View style={styles.flex} />
                <View style={styles.timePair}>
                  {[t('mosque.azan'), t('mosque.khutbah'), t('mosque.namaz')].map((label) => (
                    <Text key={label} style={[styles.timeKicker, styles.headCell]} numberOfLines={1}>
                      {label}
                    </Text>
                  ))}
                </View>
              </View>
              {jumaSessions.map((session, index) => (
                <View key={`juma-${index}`} style={styles.slot}>
                  <View style={styles.slotIcon}>
                    <Ionicons name="people-outline" size={16} color={iconInk} />
                  </View>
                  <View style={styles.slotNameCol}>
                    <Text style={styles.slotName} numberOfLines={1}>
                      {prayerName('Juma')}
                      {jumaSessions.length > 1 ? ` ${digits(index + 1)}` : ''}
                    </Text>
                    <Text style={[styles.timeMer, styles.endText]} numberOfLines={1}>
                      {`${t('mosque.ends')} ${digits(jumaEnd.time)}${jumaEnd.mer ? ` ${merLabel(jumaEnd.mer)}` : ''}`}
                    </Text>
                  </View>
                  <View style={styles.timePair}>
                    {[session.azan, session.khutba, session.namaz].map((value, cell) => {
                      const parts = clockParts(value.trim() || '\u2014')
                      return (
                        <View key={cell} style={styles.timeCell}>
                          <Text style={styles.timeMain} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                            {digits(parts.time)}
                            {parts.mer ? <Text style={styles.timeMer}> {merLabel(parts.mer)}</Text> : null}
                          </Text>
                        </View>
                      )
                    })}
                  </View>
                </View>
              ))}
            </>
          )}
        </View>
      </View>
      <Pressable
        onPress={(event) => {
          event.stopPropagation?.()
          setCorrectionOpen(true)
        }}
        accessibilityRole="button"
        style={styles.suggest}>
        <Ionicons name="create-outline" size={14} color={panelMuted} />
        <Text style={styles.moreText}>{t('correction.cardLink')}</Text>
      </Pressable>
    </>
  )

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.nameBlock}>
          <ScriptText style={styles.name} numberOfLines={2}>
            {mosqueName(mosque)}
          </ScriptText>
          <SchoolLabel sect={mosque.sect} />
        </View>
        <View style={styles.addrLine}>
          <Ionicons name="location-sharp" size={14} color="#EA4335" />
          <ScriptText style={styles.addr} numberOfLines={2}>
            {mosqueAddress(mosque)}
          </ScriptText>
        </View>
        <TimesCheckedTag mosque={mosque} />
        <View style={styles.buttons}>
          <Pressable
            onPress={(event) => {
              event.stopPropagation?.()
              void openGoogleMaps(mosque)
            }}
            accessibilityRole="link"
            accessibilityLabel={t('mosque.directionsAway', { distance: formatDistance(mosque.distance) })}
            hitSlop={4}
            style={({ pressed }) => [styles.btn, styles.btnMain, pressed && styles.pressed]}>
            <Ionicons name="navigate" size={15} color={dark ? '#0F1F2E' : '#FFFFFF'} />
            <Text style={[styles.btnText, styles.btnMainText]} numberOfLines={1}>
              {`${t('mosque.directionsBtn')} · ${mosque.distanceIsEstimate ? '~' : ''}${formatDistance(mosque.distance)}`}
            </Text>
          </Pressable>
          <Pressable
            onPress={(event) => {
              event.stopPropagation?.()
              void shareToWhatsApp(mosqueMessage(lang, mosque))
            }}
            accessibilityRole="button"
            accessibilityLabel={t('share.whatsapp')}
            hitSlop={4}
            style={({ pressed }) => [styles.btn, styles.btnIcon, pressed && styles.pressed]}>
            <Ionicons name="logo-whatsapp" size={16} color={chipInk} />
          </Pressable>
          <Pressable
            onPress={onOpenAlerts}
            accessibilityRole="button"
            accessibilityState={{ checked: subscribed }}
            accessibilityLabel={t('mosque.alertsFor', { name: mosqueName(mosque) })}
            hitSlop={4}
            style={({ pressed }) => [styles.btn, styles.btnAlerts, subscribed && styles.bellOn, pressed && styles.pressed]}>
            <Ionicons
              name={reminding ? 'alarm' : subscribed ? 'notifications' : 'notifications-outline'}
              size={15}
              color={subscribed ? accent : chipInk}
            />
            <View style={[styles.sw, subscribed && styles.swOn]}>
              <View style={[styles.swKnob, subscribed && styles.swKnobOn]} />
            </View>
          </Pressable>
        </View>
      </View>
      <MosqueReminderSheet
        mosque={mosque}
        travelMode={travelMode}
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onFailed={() => showToast(t('mosque.updateFailBody'), 'cloud-offline-outline')}
      />
      {/* The mosque page shows these open; Home keeps them in drop-down rows in the prayer box. */}
      {showAllPrayers ? (
        <>
          <JanazaBanner mosque={mosque} />
          <FacilityChecklist facilities={mosque.facilities} capacity={capacityLabel} />
        </>
      ) : null}

      <MosqueEventsList mosque={mosque} />

      <View style={[styles.panel, !showAllPrayers && styles.panelWithRows]}>
        <View style={styles.pTop}>
          <View style={styles.pTitle}>
            <Text style={styles.pName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {prayerName(focus)}
            </Text>
            {isLive ? (
              <View style={styles.badgeLive}>
                <PulseDot color="#FFFFFF" active />
                <Text style={styles.badgeLiveText}>LIVE</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.pTimes}>
            <View style={styles.pTime}>
              <Text style={[styles.pTimeLabel, isLive && !announcing && { color: liveText }]}>{t('mosque.azan')}</Text>
              <Text style={[styles.pTimeValue, isLive && !announcing && { color: liveText }]}>
                {digits(azanClock.time)}
                {azanClock.mer ? <Text style={styles.pMer}> {merLabel(azanClock.mer)}</Text> : null}
              </Text>
            </View>
            <View style={styles.pSplit} />
            <View style={styles.pTime}>
              <Text style={styles.pTimeLabel}>{t('mosque.namaz')}</Text>
              <Text style={styles.pTimeValue}>
                {digits(jamatClock.time)}
                {jamatClock.mer ? <Text style={styles.pMer}> {merLabel(jamatClock.mer)}</Text> : null}
              </Text>
            </View>
            <View style={styles.pSplit} />
            <View style={styles.pTime}>
              <Text style={styles.pTimeLabel}>{t('mosque.ends')}</Text>
              <Text style={[styles.pTimeValue, styles.endText]}>
                {digits(focusEnd.time)}
                {focusEnd.mer ? <Text style={styles.pMer}> {merLabel(focusEnd.mer)}</Text> : null}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.liveWrap}>
          {isLive || playing ? (
            <TabLiveButton
              isPlaying={playing}
              title={announcing && !playing ? t('ann.listen') : undefined}
              onPress={onLive}
              listeners={listeners}
            />
          ) : (
            <QuietAzan
              headline={idleHeadline}
              note={idleNote}
              replayLabel={replayLabel}
              playingLabel={playingLabel}
              playing={playingLast}
              onReplay={onLastAzan}
            />
          )}
        </View>

        {showAllPrayers ? (
          schedule
        ) : (
          <View style={styles.rows}>
            <PanelRow
              leading={<PanelRowIcon name="time-outline" />}
              title={t('mosque.allToday')}
              sub={[t('mosque.azan'), t('mosque.namaz'), jumaSessions.length ? prayerName('Juma') : '']
                .filter(Boolean)
                .join(' · ')}
              open={showAll}
              onToggle={toggleAll}>
              {showAll ? schedule : null}
            </PanelRow>
            <MosqueNoticesRow mosque={mosque} showNeeds={!hideNeeds} />
            <MosqueFacilitiesRow mosque={mosque} capacity={capacityLabel} />
            <MosqueStaffAccordion mosque={mosque} />
          </View>
        )}
      </View>
      <MosqueCorrectionSheet mosque={mosque} visible={correctionOpen} onClose={() => setCorrectionOpen(false)} />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0E2A2A'
  const muted = dark ? '#BDC7E3' : '#5B7170'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  const chipInk = dark ? '#A9B4F5' : '#1B5E52'
  const panelInk = dark ? '#EEF1FA' : '#0F1F2E'
  const panelMuted = dark ? '#BDC7E3' : '#5A6676'
  const tile = dark ? '#1A2340' : '#FFFFFF'
  const line = dark ? '#27304E' : '#E3E8EF'
  const tileLine = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,31,46,0.08)'
  return {
    card: {
      backgroundColor: dark ? '#141B31' : '#FFFFFF',
      borderWidth: 1,
      borderColor: line,
      borderRadius: 28,
      overflow: 'hidden',
    },
    cardSelected: { borderColor: '#1F7A68', borderWidth: 1.5 },
    cardSelectedLive: { borderColor: '#FF4D3D', borderWidth: 1.5 },
    head: { paddingTop: 6, paddingHorizontal: 16, gap: 6 },
    // The school label sits after the name and drops below it when there is no room.
    nameBlock: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 2 },
    addrLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
    addr: { flex: 1, minWidth: 0, fontFamily: F.medium, fontSize: 13, lineHeight: 18, color: muted },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    btn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 13, borderRadius: 999, backgroundColor: chip },
    btnMain: { flexShrink: 1, backgroundColor: dark ? '#EEF1FA' : '#0F1F2E' },
    btnIcon: { paddingHorizontal: 10 },
    btnAlerts: { paddingLeft: 10, paddingRight: 6 },
    btnText: { fontFamily: F.bold, fontSize: 13, color: ink },
    btnMainText: { flexShrink: 1, color: dark ? '#0F1F2E' : '#FFFFFF' },
    pressed: { opacity: 0.75 },
    name: {
      flexShrink: 1,
      maxWidth: '100%',
      fontFamily: Platform.select({ web: 'Helvetica, Arial, sans-serif', ios: 'Helvetica', default: 'sans-serif' }),
      fontWeight: '700',
      fontSize: 22,
      lineHeight: 34,
      color: ink,
      letterSpacing: -0.3,
      overflow: 'visible',
      paddingTop: 2,
    },
    bellOn: { backgroundColor: dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,31,46,0.1)' },
    sw: {
      width: 32,
      height: 18,
      borderRadius: 9,
      backgroundColor: 'rgba(91,113,112,0.35)',
      padding: 2,
    },
    swOn: { backgroundColor: dark ? '#EEF1FA' : '#0F1F2E' },
    swKnob: {
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: '#FFFFFF',
    },
    swKnobOn: { marginLeft: 14, backgroundColor: dark ? '#141B31' : '#FFFFFF' },
    // On the card itself, with a thin line above it.
    panel: {
      marginTop: 12,
      paddingTop: 14,
      paddingHorizontal: 16,
      paddingBottom: 12,
      borderTopWidth: 1,
      borderTopColor: tileLine,
    },
    panelWithRows: { paddingBottom: 0 },
    // The rows' lines run across the whole card.
    rows: { marginTop: 14, marginHorizontal: -16 },
    pTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    pTitle: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 4 },
    pName: { fontFamily: F.display, fontSize: 23, lineHeight: 28, color: panelInk, letterSpacing: -0.3 },
    // Equal cells (Azan | Namaz | Ends), narrow enough for a 360 px phone. Each label starts where its time starts.
    pTimes: { flexDirection: 'row', alignItems: 'stretch', flexShrink: 0 },
    pSplit: { width: 1, alignSelf: 'stretch', backgroundColor: tileLine, marginVertical: 4 },
    pTime: { alignItems: 'flex-start', justifyContent: 'center', minWidth: 60, paddingHorizontal: 4 },
    pTimeLabel: {
      fontFamily: F.semi,
      fontSize: 10,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: panelMuted,
    },
    pTimeValue: { fontFamily: F.bold, fontSize: 14, lineHeight: 19, color: panelInk, marginTop: 2, letterSpacing: -0.2 },
    endText: { color: dark ? '#FF9E8F' : '#B23A2A' },
    pMer: { fontFamily: F.semi, fontSize: 10, color: panelMuted },
    badgeLive: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 5,
      paddingVertical: 2,
      paddingLeft: 7,
      paddingRight: 8,
      borderRadius: 999,
      backgroundColor: '#FF4D3D',
    },
    badgeLiveText: { fontFamily: F.heavy, fontSize: 10, color: '#FFFFFF', letterSpacing: 0.6 },
    liveWrap: { marginTop: 14 },
    moreText: { fontFamily: F.semi, fontSize: 13, color: panelMuted },
    suggest: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: 8,
      paddingVertical: 2,
    },
    schedule: { marginTop: 12, gap: 8 },
    slot: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 6,
      borderRadius: 16,
      backgroundColor: tile,
      borderWidth: 1,
      borderColor: tileLine,
    },
    slotNow: {
      backgroundColor: dark ? '#1F2852' : '#FFF8EC',
      borderColor: dark ? '#F2C36B' : '#E7C98A',
    },
    slotIcon: {
      width: 28,
      height: 28,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: chip,
    },
    slotIconNow: { backgroundColor: dark ? '#2C3670' : '#F6E7C8' },
    slotNameCol: { flex: 1, minWidth: 0, gap: 1 },
    slotName: { fontFamily: F.semi, fontSize: 14, color: panelInk },
    slotNameNow: { fontFamily: F.bold, color: dark ? '#F3D7A1' : '#8A5A12' },
    slotNowLabel: {
      fontFamily: F.heavy,
      fontSize: 9,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      color: dark ? '#E2C48A' : '#9A5B00',
    },
    // Header cells share the slot's padding and the cells' width so the labels sit over their times.
    columnHead: { flexDirection: 'row', paddingHorizontal: 7, marginBottom: -4 },
    headCell: { width: 52, textAlign: 'center' },
    flex: { flex: 1 },
    timePair: { flexDirection: 'row', gap: 2 },
    timeCell: {
      width: 52,
      paddingVertical: 4,
      paddingHorizontal: 1,
      borderRadius: 12,
      backgroundColor: dark ? 'rgba(255,255,255,0.04)' : '#F6F7F9',
    },
    timeCellNow: { backgroundColor: dark ? 'rgba(243,215,161,0.08)' : '#FFFDF8' },
    timeKicker: {
      fontFamily: F.semi,
      fontSize: 8,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: panelMuted,
    },
    timeMain: { fontFamily: F.bold, fontSize: 12, lineHeight: 16, color: panelInk, marginTop: 1, textAlign: 'center' },
    timeMainNow: { color: dark ? '#F3D7A1' : '#8A5A12' },
    timeMer: { fontFamily: F.semi, fontSize: 9, color: panelMuted },
    jumaBlock: { marginTop: 4, gap: 8 },
    jumaTitle: {
      fontFamily: F.semi,
      fontSize: 10,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      color: panelMuted,
      marginLeft: 4,
    },
    noJuma: { fontFamily: F.medium, fontSize: 12, color: panelMuted, marginLeft: 4 },
  }
})
