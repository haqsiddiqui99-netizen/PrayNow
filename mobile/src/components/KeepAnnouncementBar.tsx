import { Ionicons } from '@expo/vector-icons'
import { useSegments } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { getTabBarTotalHeight } from '@/src/constants/layout'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { removeHeardAnnouncement, saveHeardAnnouncement } from '@/src/services/announcements'
import type { HeardAnnouncement } from '@/src/utils/azanAudio'

/** Without an answer the voice note stays in the inbox for its one day. */
const VISIBLE_MS = 30_000

/** Asks someone who heard an announcement live whether to keep it. */
export function KeepAnnouncementBar({ heard, onDone }: { heard: HeardAnnouncement; onDone: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const insets = useSafeAreaInsets()
  const onTabs = useSegments()[0] === '(tabs)'
  const [busy, setBusy] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    if (busy) return
    const timer = setTimeout(() => doneRef.current(), VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [busy, heard.sessionId])

  const answer = async (save: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      await (save ? saveHeardAnnouncement : removeHeardAnnouncement)(heard.sessionId)
      showToast(t(save ? 'ann.saved' : 'ann.removed'))
      doneRef.current()
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : t('ann.fail'), 'cloud-offline-outline')
      setBusy(false)
    }
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.layer, { bottom: onTabs ? getTabBarTotalHeight(insets.bottom) + 14 : insets.bottom + 14 }]}
      accessibilityLiveRegion="polite">
      <Animated.View entering={FadeInDown.duration(260)} exiting={FadeOutDown.duration(180)} style={styles.card}>
        <View style={styles.top}>
          <View style={styles.icon}>
            <Ionicons name="megaphone-outline" size={19} color={mode === 'dark' ? '#F2C36B' : '#7A4B00'} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.title}>{t('ann.keepTitle')}</Text>
            <Text style={styles.sub} numberOfLines={2}>
              {[heard.mosqueName, t('ann.keepSub')].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>
        <View style={styles.buttons}>
          <Pressable disabled={busy} onPress={() => void answer(true)} accessibilityRole="button" style={({ pressed }) => [styles.button, (pressed || busy) && styles.pressed]}>
            <Text style={styles.buttonText}>{t('ann.save')}</Text>
          </Pressable>
          <Pressable disabled={busy} onPress={() => void answer(false)} accessibilityRole="button" style={({ pressed }) => [styles.button, styles.quiet, (pressed || busy) && styles.pressed]}>
            <Text style={[styles.buttonText, styles.quietText]}>{t('ann.remove')}</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    layer: { position: 'absolute', left: 12, right: 12, zIndex: 1000, elevation: 1000, alignItems: 'center' },
    card: {
      width: '100%',
      maxWidth: 440,
      padding: 14,
      gap: 12,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.card,
      shadowColor: '#06101A',
      shadowOpacity: mode === 'dark' ? 0.5 : 0.18,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === 'dark' ? '#3D3220' : '#FBF0DA' },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 19, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    buttons: { flexDirection: 'row', gap: 10 },
    button: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: paper.accent },
    quiet: { backgroundColor: paper.chip },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.onAccent },
    quietText: { color: paper.ink },
    pressed: { opacity: 0.7 },
  }
})
