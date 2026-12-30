import type { ReactNode } from 'react'
import { Ionicons } from '@expo/vector-icons'
import { Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { MovingText } from '@/src/components/MovingText'
import { TabBarIcon, type TabBarIconName } from '@/src/components/TabBarIcon'
import { UserMenu } from '@/src/components/UserMenu'
import { HEADER_BUTTON_HEIGHT, HEADER_CONTROL_HEIGHT } from '@/src/constants/layout'
import { paperColors, radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { scriptTextStyle } from '@/src/utils/scriptText'

/** The app icon's pin. Its outline turns light on the dark header. */
const LOGO = {
  light: require('../../assets/brand/pin.png'),
  dark: require('../../assets/brand/pin-on-dark.png'),
}

/** Breathing room between the status bar and the first header row. */
const HEADER_TOP_GAP = 6

/** Space below the last header row, before the divider. */
const HEADER_BOTTOM_PAD = 10

/**
 * Home uses a single greeting row (name + location + account) instead of a
 * separate brand line, so its fallback height is one control row plus padding.
 */
const HOME_HEADER_CONTENT_HEIGHT = HEADER_TOP_GAP + HEADER_BUTTON_HEIGHT + HEADER_BOTTOM_PAD

/** Fallback height of the home header content (without the status-bar inset). */
export const APP_HEADER_CONTENT_HEIGHT = HOME_HEADER_CONTENT_HEIGHT

type HeaderShellProps = {
  topInset: number
  onMeasureHeight?: (height: number) => void
  children: ReactNode
}

function HeaderShell({ topInset, onMeasureHeight, children }: HeaderShellProps) {
  const styles = useStyles()

  return (
    <View
      style={[styles.shell, { paddingTop: topInset + HEADER_TOP_GAP }]}
      onLayout={(event) => onMeasureHeight?.(event.nativeEvent.layout.height)}>
      {children}
    </View>
  )
}

/** Light pill that shows the area and city, moving when they are too long, and opens the city picker. */
export function LocationPill({
  text,
  onPress,
  style,
}: {
  text: string
  onPress: () => void
  style?: StyleProp<ViewStyle>
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, language } = useLanguage()

  return (
    <Pressable
      style={({ pressed }) => [styles.locationPill, pressed && styles.locationPillPressed, style]}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${text}. ${t('common.changeLocation')}`}>
      <Ionicons name="location-outline" size={16} color={paper.accent} />
      <MovingText text={text} style={[styles.locationText, scriptTextStyle(14, language)]} />
      <Ionicons name="chevron-down" size={14} color={paper.muted} />
    </Pressable>
  )
}

type AppHeaderProps = {
  locationText: string
  onPressLocation: () => void
  topInset: number
  onMeasureHeight?: (height: number) => void
}

/**
 * Home header is one row: the logo and app name on the left, the city pill and account
 * menu on the right. Appearance, language and messages live inside the account
 * menu rather than as separate header controls.
 */
export function AppHeader({
  locationText,
  onPressLocation,
  topInset,
  onMeasureHeight,
}: AppHeaderProps) {
  const styles = useStyles()
  const { mode } = useTheme()

  return (
    <HeaderShell topInset={topInset} onMeasureHeight={onMeasureHeight}>
      <View style={styles.homeRow}>
        <View style={styles.greetingBlock}>
          <Image source={mode === 'dark' ? LOGO.dark : LOGO.light} style={styles.logo} resizeMode="contain" alt="" accessibilityIgnoresInvertColors />
          <Text style={styles.greetingName} numberOfLines={1}>
            PrayNow
          </Text>
        </View>
        <LocationPill text={locationText} onPress={onPressLocation} style={styles.homeLocation} />
        <UserMenu />
      </View>
    </HeaderShell>
  )
}

type ScreenHeaderProps = {
  /** Reuses the tab icon so the header mark matches the active tab. Omit to hide the mark. */
  icon?: TabBarIconName
  title: string
  subtitle?: string
  locationText?: string
  onPressLocation?: () => void
  topInset: number
  /** Set false to drop the account menu and centre the title/subtitle instead. */
  showAccountMenu?: boolean
}

/** Header for the non-home tabs, sharing the home header's structure. */
export function ScreenHeader({
  icon,
  title,
  subtitle,
  locationText,
  onPressLocation,
  topInset,
  showAccountMenu = true,
}: ScreenHeaderProps) {
  const styles = useStyles()
  const hasLocation = Boolean(locationText && onPressLocation)
  // With the city pill on the right, the title sits beside the mark so both fit on a phone.
  const centred = !showAccountMenu && !hasLocation

  return (
    <HeaderShell topInset={topInset}>
      <View style={styles.topRow}>
        {/*
         * Equal-flex flanks (same trick as the home header's brand row) keep the
         * title/subtitle block optically centred once the account menu is gone,
         * without needing a separate layout for that case.
         */}
        <View style={hasLocation ? null : styles.topRowZoneStart}>
          {icon ? (
            <View style={styles.mark}>
              <TabBarIcon name={icon} focused color="#fff" size={18} />
            </View>
          ) : null}
        </View>
        <View style={centred ? styles.topRowTextCentered : styles.topRowText}>
          <Text
            style={[styles.screenTitle, centred && styles.screenTitleCentered]}
            numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[styles.subtitle, centred && styles.subtitleCentered]}
              numberOfLines={hasLocation ? 2 : 1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {locationText && onPressLocation ? (
          <LocationPill text={locationText} onPress={onPressLocation} style={styles.screenLocation} />
        ) : null}
        {hasLocation && !showAccountMenu ? null : (
          <View style={hasLocation ? null : styles.topRowZoneEnd}>{showAccountMenu ? <UserMenu /> : null}</View>
        )}
      </View>
    </HeaderShell>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
  shell: {
    backgroundColor: paper.page,
    paddingHorizontal: 16,
    paddingBottom: HEADER_BOTTOM_PAD,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: paper.line,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: HEADER_CONTROL_HEIGHT,
  },
  topRowZoneStart: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  topRowZoneEnd: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  homeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: HEADER_BUTTON_HEIGHT,
  },
  // Keeps its full width, so a long place name gets less room before the app name does.
  greetingBlock: {
    flexGrow: 1,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logo: { width: 26, height: 34 },
  greetingName: {
    flexShrink: 1,
    fontFamily: 'Newsreader_600SemiBold',
    fontSize: 25,
    lineHeight: 32,
    color: paper.ink,
    letterSpacing: -0.3,
  },
  homeLocation: {
    maxWidth: '52%',
  },
  mark: {
    width: HEADER_CONTROL_HEIGHT,
    height: HEADER_CONTROL_HEIGHT,
    borderRadius: radius.sm,
    backgroundColor: paper.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRowText: {
    flex: 1,
    minWidth: 0,
  },
  topRowTextCentered: {
    flexShrink: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  brandName: {
    fontFamily: 'Newsreader_600SemiBold',
    fontSize: 26,
    color: paper.ink,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  screenTitle: {
    fontFamily: 'Newsreader_600SemiBold',
    fontSize: 26,
    color: paper.ink,
    letterSpacing: -0.3,
  },
  screenTitleCentered: { textAlign: 'center' },
  subtitle: {
    fontFamily: 'Figtree_500Medium',
    fontSize: 12,
    color: paper.muted,
    marginTop: 1,
  },
  subtitleCentered: { textAlign: 'center' },
  screenLocation: { maxWidth: '45%' },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    minWidth: 0,
    height: HEADER_BUTTON_HEIGHT,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: paper.card,
    borderWidth: 1,
    borderColor: paper.line,
  },
  locationPillPressed: { backgroundColor: paper.chip },
  locationText: {
    fontFamily: 'Figtree_700Bold',
    fontSize: 14,
    color: paper.ink,
  },
  }
})
