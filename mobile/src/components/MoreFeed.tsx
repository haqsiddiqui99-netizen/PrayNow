import { MaterialCommunityIcons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { useFocusEffect, useRouter } from 'expo-router'
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { LocationPill } from '@/src/components/AppHeader'
import { BackupRows } from '@/src/components/BackupRows'
import { AccountRows } from '@/src/components/AccountRows'
import { ManageMosqueCard, useManagePromptHidden } from '@/src/components/ManageMosqueCard'
import { UserMenu } from '@/src/components/UserMenu'
import { getSiteUrl } from '@/src/config/api'
import { paperColors } from '@/src/constants/theme'
import { LANGUAGES, type LanguageCode } from '@/src/i18n/translations'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { loadLastCall, saveLastCall, turnOnLastCall, useLastCall } from '@/src/services/lastCall'
import { excusedOn, LEADS } from '@/src/utils/lastCall'
import { loadTracker, streakOf } from '@/src/services/prayerTracker'
import { loadTasbih } from '@/src/services/tasbih'
import { useOpeningSwitch } from '@/src/hooks/useOpening'
import { juzOf, loadQuran } from '@/src/services/quranTracker'
import { calendarAlertText, loadCalendarAlerts, syncCalendarAlerts } from '@/src/services/calendarAlerts'
import { daysUntil, eventKeys, upcomingEvents } from '@/src/utils/hijriCalendar'
import { calculateQiblaBearing } from '@/src/utils/qibla'
import { needsScriptRoom, scriptFontFamily } from '@/src/utils/scriptText'

const F = {
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  heavy: 'Figtree_800ExtraBold',
  display: 'Newsreader_600SemiBold',
} as const

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name']

const IconChip = memo(function IconChip({
  icon,
  size = 40,
  bg,
  fg,
}: {
  icon: IconName
  size?: number
  bg: string
  fg: string
}) {
  return (
    <View style={[chip.box, { width: size, height: size, borderRadius: 13, backgroundColor: bg }]}>
      <MaterialCommunityIcons name={icon} size={Math.round(size * 0.5)} color={fg} />
    </View>
  )
})

const chip = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
})

function Toggle({ on, onChange, label }: { on: boolean; onChange: (value: boolean) => void; label: string }) {
  const styles = useStyles()
  const x = useSharedValue(on ? 18 : 0)
  useEffect(() => {
    x.value = withTiming(on ? 18 : 0, { duration: 200, easing: Easing.out(Easing.cubic) })
  }, [on, x])
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))
  return (
    <Pressable
      onPress={() => onChange(!on)}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={[styles.sw, on && styles.swOn]}>
      <Animated.View style={[styles.swKnob, knob]} />
    </Pressable>
  )
}

function Compass({ bearing }: { bearing: number }) {
  const styles = useStyles()
  const reduce = useReducedMotion()
  const sway = useSharedValue(0)
  useEffect(() => {
    if (reduce) return
    sway.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2250, easing: Easing.inOut(Easing.quad) }),
        withTiming(-1, { duration: 2250, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      true,
    )
    return () => cancelAnimation(sway)
  }, [reduce, sway])
  const needle = useAnimatedStyle(() => ({ transform: [{ rotate: `${bearing + sway.value * 5}deg` }] }))
  return (
    <View style={styles.compass} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.compassDial}>
        <Text style={styles.compassN}>N</Text>
      </View>
      <Animated.View style={[styles.needle, needle]}>
        <View style={styles.needleNorth} />
        <View style={styles.needleSouth} />
        <View style={styles.needlePivot} />
        <View style={styles.needleTip} />
      </Animated.View>
    </View>
  )
}

export function MoreFeed({
  topInset,
  bottomInset,
  guest,
  showAppAdmin,
  city,
  locationText,
  onPressLocation,
  lat,
  lon,
  language,
  onLanguage,
  onSignIn,
  onAppAdmin,
  managePrompt,
  onQibla,
  onAddMosque,
  onCalendar,
  onTracker,
  onHalal,
  onDuas,
  onQuran,
  onZakat,
}: {
  topInset: number
  bottomInset: number
  guest: boolean
  showAppAdmin: boolean
  city: string
  /** Locality and city, for the button at the top. */
  locationText: string
  onPressLocation: () => void
  lat: number
  lon: number
  language: LanguageCode
  onLanguage: (code: LanguageCode) => void
  onSignIn: () => void
  onAppAdmin: () => void
  /** Signed-in users who are not admins yet get the "Do you manage a mosque?" card. */
  managePrompt: boolean
  onQibla: () => void
  onAddMosque: () => void
  onCalendar: () => void
  onTracker: () => void
  onHalal: () => void
  onDuas: () => void
  onQuran: () => void
  onZakat: () => void
}) {
  const styles = useStyles()
  const router = useRouter()
  const { t } = useLanguage()
  const { mode, setMode } = useTheme()
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const [alerts, setAlerts] = useState(true)
  const [opening, setOpening] = useOpeningSwitch()
  const lastCall = useLastCall()
  const [langOpen, setLangOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [manageHidden, setManageHidden] = useManagePromptHidden()
  const bearing = calculateQiblaBearing(lat, lon)
  const languageLabel = LANGUAGES.find((item) => item.code === language)?.nativeLabel ?? 'English'
  const [streak, setStreak] = useState(0)
  const [dhikrToday, setDhikrToday] = useState(0)
  const [quranPage, setQuranPage] = useState(0)
  useFocusEffect(
    useCallback(() => {
      void Promise.all([loadTracker(), loadLastCall()]).then(([store, { pause }]) => setStreak(streakOf(store, new Date(), (key) => excusedOn(pause, key))))
      void loadTasbih().then((store) => setDhikrToday(store.today))
      void loadQuran().then((store) => setQuranPage(store.page))
      void loadCalendarAlerts().then((keys) => {
        if (keys.length) void syncCalendarAlerts(keys, calendarAlertText(t))
      })
    }, [t]),
  )
  const nextEvent = useMemo(() => upcomingEvents(new Date(), 1)[0], [])
  const nextKeys = nextEvent ? eventKeys(nextEvent.month, nextEvent.day) : null
  const nextName = nextKeys ? t(nextKeys.name) : nextEvent?.name ?? ''
  const calendarSub = !nextEvent
    ? t('more.hijriShort')
    : daysUntil(nextEvent.date) === 0
      ? t('more.eventToday', { name: nextName })
      : t('more.eventIn', { name: nextName, days: daysUntil(nextEvent.date) })
  const quranSub = quranPage > 0 ? t('more.quranAt', { page: quranPage, juz: juzOf(quranPage) }) : t('more.quranSub')
  const duasSub = dhikrToday > 0 ? t('more.duasToday', { count: dhikrToday }) : t('more.duasSub')
  const trackerSub = streak > 0 ? t('more.streak', { count: streak }) : t('more.daily')
  const showAdmin = showAppAdmin

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 1900)
    return () => clearTimeout(timer)
  }, [toast])

  const say = (message: string) => setToast(message)

  return (
    <View style={styles.screen}>
      <View style={[styles.head, { paddingTop: topInset + 8 }]}>
        <View>
          <Text style={styles.brand}>PRAYNOW</Text>
          <Text style={styles.title}>{t('tabs.more')}</Text>
        </View>
        <View style={styles.headSide}>
          <LocationPill text={locationText} onPress={onPressLocation} />
          <UserMenu />
        </View>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: bottomInset + 24 }]} showsVerticalScrollIndicator={false}>
        {showAdmin ? (
          <Animated.View entering={FadeInDown.duration(260)} style={styles.card}>
            <View style={styles.adminHead}>
              <MaterialCommunityIcons name="shield-check-outline" size={15} color={paper.ink} />
              <Text style={styles.adminHeadText}>{t('more.adminTools')}</Text>
            </View>
            {showAppAdmin ? (
              <Pressable onPress={onAppAdmin} accessibilityRole="button" style={styles.adminRow}>
                <IconChip icon="shield-outline" bg={paper.chip} fg={paper.ink} />
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{t('more.appAdmin')}</Text>
                  <Text style={styles.rowSub}>{t('more.appAdminSub')}</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={paper.muted} />
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}

        {guest ? (
          <Animated.View entering={FadeInDown.duration(260)} style={[styles.card, styles.banner]}>
            <IconChip icon="login" size={42} bg={paper.chip} fg={paper.ink} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{t('more.syncTitle')}</Text>
              <Text style={styles.rowSub}>{t('more.syncSub')}</Text>
            </View>
            <Pressable onPress={onSignIn} accessibilityRole="button" style={styles.signBtn}>
              <Text style={styles.signText}>{t('auth.signIn')}</Text>
            </Pressable>
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeInDown.duration(280).delay(40)}>
          <Pressable onPress={onQibla} accessibilityRole="button" accessibilityLabel={t('more.qibla')} style={[styles.card, styles.qibla]}>
            <Compass bearing={bearing} />
            <View style={styles.flex}>
              <Text style={styles.qiblaTitle}>{t('more.qibla')}</Text>
              <Text style={styles.qiblaSub}>
                {t('more.face', { bearing: Math.round(bearing), direction: t((['dir.n', 'dir.ne', 'dir.e', 'dir.se', 'dir.s', 'dir.sw', 'dir.w', 'dir.nw'] as const)[Math.round(bearing / 45) % 8]), city })}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={paper.muted} />
          </Pressable>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(280).delay(120)} style={styles.tiles}>
          <Pressable onPress={onAddMosque} accessibilityRole="button" style={[styles.card, styles.tile]}>
            <IconChip icon="plus-circle-outline" size={42} bg={paper.chip} fg={paper.ink} />
            <View>
              <Text style={styles.tileTitle}>{t('addMosque.title')}</Text>
              <Text style={styles.tileSub}>{t('more.addSub')}</Text>
            </View>
          </Pressable>
          {guest ? null : (
            <Pressable onPress={() => router.push('/donations')} accessibilityRole="button" style={[styles.card, styles.tile]}>
              <IconChip icon="hand-heart-outline" size={42} bg={paper.chip} fg={paper.ink} />
              <View>
                <Text style={styles.tileTitle}>{t('donate.mine')}</Text>
                <Text style={styles.tileSub}>{t('donate.mineSub')}</Text>
              </View>
            </Pressable>
          )}
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(280).delay(160)} style={styles.explore}>
          {(
            [
              { key: 'calendar', icon: 'calendar-month-outline' as const, title: t('more.calendar'), sub: calendarSub, onPress: onCalendar },
              { key: 'tracker', icon: 'checkbox-marked-circle-outline' as const, title: t('more.tracker'), sub: trackerSub, onPress: onTracker },
              { key: 'halal', icon: 'silverware-fork-knife' as const, title: t('more.halal'), sub: t('more.kitchens'), onPress: onHalal },
              { key: 'duas', icon: 'hands-pray' as const, title: t('more.duas'), sub: duasSub, onPress: onDuas },
              { key: 'quran', icon: 'book-open-page-variant-outline' as const, title: t('more.quran'), sub: quranSub, onPress: onQuran },
              { key: 'zakat', icon: 'hand-coin-outline' as const, title: t('more.zakat'), sub: t('more.zakatSub'), onPress: onZakat },
            ]
          ).map((item) => (
            <Pressable key={item.key} onPress={item.onPress} accessibilityRole="button" style={[styles.card, styles.exploreItem]}>
              <IconChip icon={item.icon} size={36} bg={paper.chip} fg={paper.ink} />
              <Text style={styles.exploreTitle}>{item.title}</Text>
              <Text style={styles.exploreSub} numberOfLines={2}>{item.sub}</Text>
            </Pressable>
          ))}
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(280).delay(170)}>
          <Pressable onPress={() => router.push('/classes')} accessibilityRole="button" style={[styles.card, styles.qibla]}>
            <IconChip icon="school-outline" size={42} bg={paper.chip} fg={paper.ink} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{t('class.near')}</Text>
              <Text style={styles.rowSub}>{t('class.nearSub')}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={paper.muted} />
          </Pressable>
        </Animated.View>

        {managePrompt && manageHidden === false ? (
          <Animated.View entering={FadeInDown.duration(280).delay(180)}>
            <ManageMosqueCard onHide={() => setManageHidden(true)} />
          </Animated.View>
        ) : null}

        <Text style={[styles.section, managePrompt && manageHidden === false && styles.sectionAfterCard]}>{t('more.settings')}</Text>
        <Animated.View entering={FadeInDown.duration(280).delay(200)} style={styles.card}>
          {managePrompt && manageHidden ? (
            <Pressable onPress={() => setManageHidden(false)} accessibilityRole="button" style={[styles.settingRow, styles.rowBorderBottom]}>
              <IconChip icon="mosque" size={36} bg={paper.chip} fg={paper.ink} />
              <Text style={styles.settingTitle}>{t('manage.settingsRow')}</Text>
              <MaterialCommunityIcons name="chevron-right" size={20} color={paper.muted} />
            </Pressable>
          ) : null}
          <View style={styles.settingRow}>
            <IconChip icon="bell-outline" size={36} bg={paper.chip} fg={paper.ink} />
            <Text style={styles.settingTitle}>{t('more.azanAlerts')}</Text>
            <Toggle
              on={alerts}
              label={t('more.azanAlerts')}
              onChange={(value) => {
                setAlerts(value)
                say(value ? t('more.azanOn') : t('more.azanOff'))
              }}
            />
          </View>
          <View style={[styles.settingRow, styles.rowBorder]}>
            <IconChip icon="mosque" size={36} bg={paper.chip} fg={paper.ink} />
            <Text style={styles.settingTitle}>{t('open.setting')}</Text>
            <Toggle on={opening} label={t('open.setting')} onChange={setOpening} />
          </View>
          {lastCall && Platform.OS !== 'web' ? (
            <View style={[styles.settingRow, styles.rowBorder]}>
              <IconChip icon="alarm" size={36} bg={paper.chip} fg={paper.ink} />
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{t('last.setting')}</Text>
                <Text style={styles.rowSub}>{t('last.settingSub')}</Text>
              </View>
              <Toggle on={lastCall.on} label={t('last.setting')} onChange={(value) => void (value ? turnOnLastCall(t) : saveLastCall({ on: false, again: null }))} />
            </View>
          ) : null}
          {lastCall?.on && Platform.OS !== 'web' ? (
            <View style={styles.leads} accessibilityRole="radiogroup" accessibilityLabel={t('last.setting')}>
              {LEADS.map((n) => (
                <Pressable
                  key={n}
                  onPress={() => void saveLastCall({ lead: n })}
                  accessibilityRole="radio"
                  aria-checked={lastCall.lead === n}
                  style={({ pressed }) => [styles.lead, lastCall.lead === n && styles.leadOn, pressed && styles.langPressed]}>
                  <Text style={[styles.leadText, lastCall.lead === n && styles.leadTextOn]}>{t('last.min', { n })}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {lastCall ? (
            <View style={[styles.settingRow, styles.rowBorder]}>
              <IconChip icon="calendar-check-outline" size={36} bg={paper.chip} fg={paper.ink} />
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{t('check.setting')}</Text>
                <Text style={styles.rowSub}>{t('check.settingSub')}</Text>
              </View>
              <Toggle on={lastCall.check} label={t('check.setting')} onChange={(value) => void saveLastCall({ check: value })} />
            </View>
          ) : null}
          <View style={[styles.settingRow, styles.rowBorder]}>
            <IconChip icon="weather-night" size={36} bg={paper.chip} fg={paper.ink} />
            <Text style={styles.settingTitle}>{t('theme.dark')}</Text>
            <Toggle on={dark} label={t('theme.dark')} onChange={(value) => setMode(value ? 'dark' : 'light')} />
          </View>
          <Pressable
            onPress={() => setLangOpen((open) => !open)}
            accessibilityRole="button"
            aria-expanded={langOpen}
            style={[styles.settingRow, styles.rowBorder]}>
            <IconChip icon="earth" size={36} bg={paper.chip} fg={paper.ink} />
            <Text style={styles.settingTitle}>{t('lang.button')}</Text>
            <Text style={styles.settingValue}>{languageLabel}</Text>
            <MaterialCommunityIcons name={langOpen ? 'chevron-up' : 'chevron-down'} size={20} color={paper.muted} />
          </Pressable>
          {langOpen ? (
            <View style={styles.langTiles} accessibilityRole="radiogroup" accessibilityLabel={t('lang.button')}>
              {LANGUAGES.map((item) => {
                const selected = item.code === language
                return (
                  <Pressable
                    key={item.code}
                    onPress={() => {
                      onLanguage(item.code)
                      setLangOpen(false)
                    }}
                    accessibilityRole="radio"
                    aria-checked={selected}
                    accessibilityLabel={item.label}
                    style={({ pressed }) => [styles.langTile, selected && styles.langTileOn, pressed && styles.langPressed]}>
                    <Text style={[styles.langNative, needsScriptRoom(item.code) && { fontFamily: scriptFontFamily(item.code) }]} numberOfLines={1}>
                      {item.nativeLabel}
                    </Text>
                    <Text style={[styles.langSub, selected && styles.langSubOn]} numberOfLines={1}>
                      {item.code === 'en' ? '' : item.label}
                    </Text>
                    {selected ? <MaterialCommunityIcons name="check-circle" size={18} color={paper.accent} /> : null}
                  </Pressable>
                )
              })}
            </View>
          ) : null}
          <BackupRows Toggle={Toggle} />
          <AccountRows />
        </Animated.View>

        <View style={styles.links}>
          {([
            ['help', t('more.help')],
            ['privacy', t('more.privacy')],
            ['about', t('more.about')],
          ] as const).map(([key, label], index) => (
            <View key={key} style={styles.linkWrap}>
              {index > 0 ? <Text style={styles.linkDot}>·</Text> : null}
              <Pressable
                onPress={() => {
                  if (key === 'privacy') void Linking.openURL(getSiteUrl('/privacy/'))
                  else router.push(key === 'help' ? '/help' : '/about')
                }}
                accessibilityRole="button"
                style={styles.link}>
                <Text style={styles.linkText}>{label}</Text>
              </Pressable>
            </View>
          ))}
        </View>
        <Text style={styles.version}>PrayNow v{Constants.expoConfig?.version ?? '1.0.0'}</Text>
      </ScrollView>

      {toast ? (
        <View style={[styles.toast, { bottom: bottomInset + 16 }]} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const page = paper.page
  const card = paper.card
  const ink = paper.ink
  const muted = paper.muted
  const faint = paper.faint
  const line = paper.line
  const tile = paper.chip
  const onInk = paper.onInk
  return {
    screen: { flex: 1, backgroundColor: page },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 16,
      paddingLeft: 16,
      paddingRight: 12,
      paddingBottom: 8,
    },
    headSide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10, flexShrink: 1, minWidth: 0 },
    brand: { fontFamily: F.bold, fontSize: 11, letterSpacing: 1.6, color: muted },
    title: { fontFamily: F.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.3, color: ink, marginTop: 1 },
    scroll: { paddingHorizontal: 12, paddingTop: 4 },
    card: { backgroundColor: card, borderRadius: 20, borderWidth: 1, borderColor: line, marginBottom: 10, overflow: 'hidden' },
    flex: { flex: 1, minWidth: 0 },
    adminHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 12, paddingHorizontal: 16, paddingBottom: 4 },
    adminHeadText: { fontFamily: F.heavy, fontSize: 12, letterSpacing: 0.6, color: muted },
    adminRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
    rowBorder: { borderTopWidth: 1, borderTopColor: line },
    rowBorderBottom: { borderBottomWidth: 1, borderBottomColor: line },
    sectionAfterCard: { marginTop: 16 },
    rowTitle: { fontFamily: F.bold, fontSize: 15, color: ink },
    rowSub: { fontFamily: F.body, fontSize: 12.5, lineHeight: 17, color: muted, marginTop: 2 },
    banner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingLeft: 14, paddingRight: 12 },
    signBtn: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 999, backgroundColor: ink },
    signText: { fontFamily: F.bold, fontSize: 13, color: onInk },
    qibla: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 12, paddingRight: 14 },
    compass: { width: 68, height: 68, alignItems: 'center', justifyContent: 'center' },
    compassDial: {
      width: 68,
      height: 68,
      borderRadius: 34,
      borderWidth: 2,
      borderColor: line,
      backgroundColor: tile,
      alignItems: 'center',
    },
    compassN: { marginTop: 6, fontFamily: F.heavy, fontSize: 10, color: muted },
    needle: { position: 'absolute', width: 68, height: 68, alignItems: 'center' },
    needleNorth: { position: 'absolute', top: 10, width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderBottomWidth: 22, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: ink },
    needleSouth: { position: 'absolute', bottom: 10, width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 22, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: line },
    needlePivot: { position: 'absolute', top: 30, width: 8, height: 8, borderRadius: 4, backgroundColor: card, borderWidth: 1.5, borderColor: ink },
    needleTip: { position: 'absolute', top: 6, width: 6, height: 6, borderRadius: 3, backgroundColor: '#F5B83D' },
    qiblaTitle: { fontFamily: F.display, fontSize: 20, color: ink },
    qiblaSub: { fontFamily: F.body, fontSize: 13, lineHeight: 18, color: muted, marginTop: 3 },
    qiblaEm: { fontFamily: F.heavy, color: ink },
    tiles: { flexDirection: 'row', gap: 10, marginBottom: 8 },
    tile: { flex: 1, minHeight: 112, padding: 14, gap: 10, marginBottom: 0 },
    tileTitle: { fontFamily: F.bold, fontSize: 15, color: ink },
    tileSub: { fontFamily: F.body, fontSize: 12, lineHeight: 16, color: muted, marginTop: 2 },
    explore: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    exploreItem: { flexBasis: '47%', flexGrow: 1, minHeight: 124, alignItems: 'flex-start', padding: 12, gap: 8, marginBottom: 0 },
    exploreTitle: { fontFamily: F.bold, fontSize: 14, color: ink },
    exploreSub: { fontFamily: F.medium, fontSize: 11.5, lineHeight: 15, color: muted },
    section: { marginTop: 8, marginBottom: 8, marginHorizontal: 6, fontFamily: F.bold, fontSize: 12, letterSpacing: 0.4, color: muted },
    settingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
    leads: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 14 },
    lead: { flex: 1, minHeight: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, backgroundColor: paper.chip },
    leadOn: { backgroundColor: paper.accent },
    leadText: { fontFamily: F.semi, fontSize: 13, color: ink, textAlign: 'center' },
    leadTextOn: { color: paper.onAccent },
    settingTitle: { flex: 1, fontFamily: F.semi, fontSize: 15, color: ink },
    settingValue: { fontFamily: F.semi, fontSize: 13, color: muted },
    sw: { width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: tile },
    swOn: { backgroundColor: ink },
    swKnob: { width: 22, height: 22, borderRadius: 11, backgroundColor: card },
    langTiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 2, paddingBottom: 14 },
    langTile: {
      flexBasis: '45%',
      flexGrow: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: line,
      backgroundColor: mode === 'dark' ? '#1A2340' : card,
    },
    langTileOn: { borderColor: paper.accent, backgroundColor: mode === 'dark' ? '#28316A' : paper.chip },
    langPressed: { opacity: 0.75 },
    langNative: { flexShrink: 0, fontFamily: F.semi, fontSize: 15, lineHeight: 24, color: ink },
    langSub: { flex: 1, minWidth: 0, fontFamily: F.medium, fontSize: 12.5, color: muted },
    langSubOn: { color: mode === 'dark' ? paper.heroMuted : muted },
    links: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 },
    linkWrap: { flexDirection: 'row', alignItems: 'center' },
    link: { paddingVertical: 6, paddingHorizontal: 6 },
    linkText: { fontFamily: F.semi, fontSize: 13, color: muted },
    linkDot: { fontFamily: F.semi, fontSize: 13, color: muted },
    version: { textAlign: 'center', fontFamily: F.body, fontSize: 12, color: faint, marginTop: 2 },
    toast: { position: 'absolute', left: 24, right: 24, alignItems: 'center' },
    toastText: {
      overflow: 'hidden',
      fontFamily: F.semi,
      fontSize: 13,
      color: onInk,
      backgroundColor: ink,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 14,
      textAlign: 'center',
    },
  }
})
