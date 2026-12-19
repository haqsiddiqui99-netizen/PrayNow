import { useEffect } from 'react'
import { Pressable, Text, View } from 'react-native'
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { AppNotification } from '@/src/services/api'

const VISIBLE_MS = 8000

/** Card that drops in at the top when a notification arrives while the app is open. */
export function NotificationPopup({
  item,
  more,
  onOpen,
  onClose,
}: {
  item: AppNotification
  /** How many other new notifications came with it. */
  more: number
  onOpen: () => void
  onClose: () => void
}) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t } = useLanguage()
  const insets = useSafeAreaInsets()

  useEffect(() => {
    const timer = setTimeout(onClose, VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [item.id, onClose])

  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: insets.top + 10 }]}>
      <Animated.View entering={FadeInUp.duration(260)} exiting={FadeOutUp.duration(200)} style={styles.card}>
        <Pressable
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={`${item.title}. ${item.body}`}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <View style={styles.icon}>
            <Ionicons name={item.type === 'request' ? 'business-outline' : 'notifications-outline'} size={18} color={paper.onInk} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.title} numberOfLines={2}>
              {item.title}
            </Text>
            {item.body ? (
              <Text style={styles.body} numberOfLines={2}>
                {item.body}
              </Text>
            ) : null}
            {more > 0 ? <Text style={styles.more}>{t('inbox.popupMore', { count: more })}</Text> : null}
          </View>
        </Pressable>
        <Pressable
          onPress={onClose}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
          <Ionicons name="close" size={16} color={paper.muted} />
        </Pressable>
      </Animated.View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    layer: { position: 'absolute', left: 12, right: 12, zIndex: 1000, alignItems: 'center' },
    card: {
      width: '100%',
      maxWidth: 440,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 4,
      padding: 6,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.card,
      shadowColor: '#06101A',
      shadowOpacity: mode === 'dark' ? 0.5 : 0.16,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8 },
    pressed: { opacity: 0.75 },
    icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.ink },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14.5, color: paper.ink },
    body: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 18, color: paper.muted },
    more: { fontFamily: 'Figtree_600SemiBold', fontSize: 12, color: paper.muted, marginTop: 2 },
    close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
  }
})
