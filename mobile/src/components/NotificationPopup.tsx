import { useEffect, useMemo, useRef, useState } from 'react'
import { Dimensions, Keyboard, PanResponder, Platform, Pressable, Text, View, type KeyboardEvent } from 'react-native'
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated'
import { Ionicons } from '@expo/vector-icons'
import { useSegments } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getTabBarTotalHeight } from '@/src/constants/layout'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useMosqueLive } from '@/src/hooks/useLiveAzanSession'
import type { BarItem } from '@/src/utils/notificationBar'

const VISIBLE_MS = 5000
const SWIPE_CLOSE = 18

type Look = { icon: keyof typeof Ionicons.glyphMap; tint: string; tintDark: string; color: string; colorDark: string }

const RED: Pick<Look, 'tint' | 'tintDark' | 'color' | 'colorDark'> = { tint: '#FFE9E6', tintDark: '#43202A', color: '#B3261A', colorDark: '#FFB4A8' }
const INK: typeof RED = { tint: '#EAEEF4', tintDark: '#27304E', color: '#0F1F2E', colorDark: '#DCE3F7' }
const GREEN: typeof RED = { tint: '#E3F2EC', tintDark: '#1C3A35', color: '#155E4D', colorDark: '#9FE0CB' }
const GOLD: typeof RED = { tint: '#FBF0DA', tintDark: '#3D3220', color: '#7A4B00', colorDark: '#F2C36B' }

export const LOOKS: Record<string, Look> = {
  azan_alert: { icon: 'radio', ...RED },
  janaza: { icon: 'flower-outline', ...INK },
  timings: { icon: 'time-outline', ...GREEN },
  facilities: { icon: 'business-outline', ...GREEN },
  announcement: { icon: 'megaphone-outline', ...GOLD },
  live_announcement: { icon: 'megaphone-outline', ...RED },
  correction: { icon: 'create-outline', ...INK },
  request: { icon: 'document-text-outline', ...INK },
  need: { icon: 'hand-left-outline', ...GOLD },
  donation: { icon: 'heart-outline', ...GOLD },
  receipt: { icon: 'receipt-outline', ...GREEN },
  pay_details: { icon: 'heart-outline', ...INK },
  imam_answer: { icon: 'chatbubble-ellipses-outline', ...GREEN },
  imam_request: { icon: 'chatbubble-ellipses-outline', ...GREEN },
  iftar: { icon: 'restaurant-outline', ...GREEN },
  iftar_request: { icon: 'restaurant-outline', ...GREEN },
  itikaf: { icon: 'moon-outline', ...GREEN },
  itikaf_request: { icon: 'moon-outline', ...GREEN },
  times_check: { icon: 'time-outline', ...GOLD },
  nikah: { icon: 'heart-outline', ...GREEN },
  nikah_request: { icon: 'heart-outline', ...GOLD },
  azan_thanks: { icon: 'heart-outline', ...GREEN },
  mosque_week: { icon: 'people-outline', ...GREEN },
  certificate: { icon: 'ribbon-outline', ...GOLD },
  class_place: { icon: 'school-outline', ...GREEN },
  class_request: { icon: 'school-outline', ...GOLD },
  app_problem: { icon: 'bug-outline', ...RED },
  password_reset: { icon: 'key-outline', ...INK },
  mosque_reminder: { icon: 'alarm-outline', ...GOLD },
  prayer_reminder: { icon: 'alarm-outline', ...GOLD },
  last_call: { icon: 'alarm-outline', ...GOLD },
  event_reminder: { icon: 'calendar-outline', ...GOLD },
}
export const OTHER: Look = { icon: 'notifications-outline', ...INK }

/** How far the keyboard covers the bottom of the window; 0 when the window already shrank for it. */
export function useKeyboardCover() {
  const [cover, setCover] = useState(0)
  const tallest = useRef(Dimensions.get('window').height)
  useEffect(() => {
    if (Platform.OS === 'web') return
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event: KeyboardEvent) => {
      const height = Dimensions.get('window').height
      const shrank = tallest.current - height > 80
      setCover(shrank ? 0 : Math.max(0, Math.round(height - event.endCoordinates.screenY)) || Math.round(event.endCoordinates.height))
    })
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setCover(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return cover
}

/** Slim bar that rises above the tabs when a notification arrives while the app is open. */
export function NotificationPopup({
  item,
  canOpen,
  onOpen,
  onListen,
  onClose,
}: {
  item: BarItem
  /** False for a plain reminder, which has no page to open. */
  canOpen: boolean
  onOpen: () => void
  onListen: () => void
  onClose: () => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const dark = mode === 'dark'
  const { t } = useLanguage()
  const insets = useSafeAreaInsets()
  const onTabs = useSegments()[0] === '(tabs)'
  const keyboard = useKeyboardCover()
  const live = useMosqueLive(item.mosqueId ?? '') && (item.type === 'azan_alert' || item.type === 'live_announcement')
  const look = LOOKS[item.type] ?? OTHER
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const timer = setTimeout(() => closeRef.current(), VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [item.key])

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && g.dy > Math.abs(g.dx),
        onPanResponderRelease: (_, g) => {
          if (g.dy > SWIPE_CLOSE) closeRef.current()
        },
      }),
    [],
  )

  const press = live ? onListen : canOpen ? onOpen : onClose
  const bottom = keyboard > 0 ? keyboard + 10 : onTabs ? getTabBarTotalHeight(insets.bottom) + 14 : insets.bottom + 14

  return (
    <View pointerEvents="box-none" style={[styles.layer, { bottom }]} accessibilityLiveRegion="polite" {...swipe.panHandlers}>
      <Animated.View key={item.key} entering={FadeInDown.duration(260)} exiting={FadeOutDown.duration(180)} style={styles.bar}>
        <Pressable
          onPress={canOpen ? onOpen : onClose}
          accessibilityRole="button"
          accessibilityLabel={[item.title, item.detail].filter(Boolean).join('. ')}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <View style={[styles.icon, { backgroundColor: dark ? look.tintDark : look.tint }]}>
            <Ionicons name={look.icon} size={19} color={dark ? look.colorDark : look.color} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.title} numberOfLines={2}>
              {item.title}
            </Text>
            {item.detail ? (
              <Text style={styles.detail} numberOfLines={2}>
                {item.detail}
              </Text>
            ) : null}
          </View>
        </Pressable>
        <Pressable
          onPress={press}
          hitSlop={6}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, live && styles.buttonLive, pressed && styles.pressed]}>
          <Text style={[styles.buttonText, live && styles.buttonTextLive]}>
            {live ? t('inbox.popupListen') : canOpen ? t('inbox.popupView') : t('inbox.popupOk')}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    layer: { position: 'absolute', left: 12, right: 12, zIndex: 1000, elevation: 1000, alignItems: 'center' },
    bar: {
      width: '100%',
      maxWidth: 440,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 8,
      paddingLeft: 8,
      paddingRight: 12,
      borderRadius: 30,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.card,
      shadowColor: '#06101A',
      shadowOpacity: mode === 'dark' ? 0.5 : 0.18,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
    pressed: { opacity: 0.75 },
    icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 18, color: paper.ink },
    detail: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    button: { paddingHorizontal: 15, paddingVertical: 9, borderRadius: 999, backgroundColor: paper.accent },
    buttonLive: { backgroundColor: '#D2331F' },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.onAccent },
    buttonTextLive: { color: '#FFFFFF' },
  }
})
