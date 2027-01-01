import { useSegments } from 'expo-router'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { PanResponder, View } from 'react-native'
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useKeyboardCover } from '@/src/components/NotificationPopup'
import { getTabBarTotalHeight } from '@/src/constants/layout'
import { paperColors } from '@/src/constants/theme'
import { makeStyles } from '@/src/context/ThemeContext'

const VISIBLE_MS = 10_000
const SWIPE_CLOSE = 18

/** The notification bar with room for details below. Goes away by itself, or with a swipe down. */
export function PopupFrame({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const styles = useStyles()
  const insets = useSafeAreaInsets()
  const onTabs = useSegments()[0] === '(tabs)'
  const keyboard = useKeyboardCover()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const timer = setTimeout(() => closeRef.current(), VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [])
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
  const bottom = keyboard > 0 ? keyboard + 10 : onTabs ? getTabBarTotalHeight(insets.bottom) + 14 : insets.bottom + 14
  return (
    <View pointerEvents="box-none" style={[styles.layer, { bottom }]} accessibilityLiveRegion="polite" {...swipe.panHandlers}>
      <Animated.View entering={FadeInDown.duration(260)} exiting={FadeOutDown.duration(180)} style={styles.bar}>
        {children}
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
      padding: 8,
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
  }
})
