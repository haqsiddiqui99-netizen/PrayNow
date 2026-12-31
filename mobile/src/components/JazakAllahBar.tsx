import { Ionicons } from '@expo/vector-icons'
import { useSegments } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { AppState, Pressable, Text, View } from 'react-native'
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { getTabBarTotalHeight } from '@/src/constants/layout'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { sayJazakAllah } from '@/src/services/mosqueReach'
import type { HeardAzan } from '@/src/utils/azanAudio'

/** Counted only while the app is in front: the phone is often in a pocket when the azan ends. */
const VISIBLE_S = 30
/** After this the count has gone to the person who gave the azan. */
const UNTIL_MS = 10 * 60_000

/** After a live azan ends, lets the listener thank the one who gave it. They see only how many did. */
export function JazakAllahBar({ azan, onDone }: { azan: HeardAzan; onDone: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, prayerName } = useLanguage()
  const insets = useSafeAreaInsets()
  const onTabs = useSegments()[0] === '(tabs)'
  const [busy, setBusy] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    if (busy) return
    let seen = 0
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') seen += 1
      if (seen >= VISIBLE_S || Date.now() - azan.endedAt > UNTIL_MS) doneRef.current()
    }, 1000)
    return () => clearInterval(timer)
  }, [busy, azan.endedAt])

  const thank = async () => {
    if (busy) return
    setBusy(true)
    try {
      await sayJazakAllah(azan.listenId)
      showToast(t('reached.saidThanks'), 'checkmark-circle')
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
          <View style={styles.copy}>
            <Text style={styles.title}>{azan.prayer ? t('reached.ended', { prayer: prayerName(azan.prayer) }) : t('reached.endedAny')}</Text>
            {azan.mosqueName ? (
              <Text style={styles.sub} numberOfLines={2}>
                {azan.mosqueName}
              </Text>
            ) : null}
          </View>
          <Pressable onPress={onDone} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close}>
            <Ionicons name="close" size={20} color={paperColors(mode).muted} />
          </Pressable>
        </View>
        <Pressable disabled={busy} onPress={() => void thank()} accessibilityRole="button" style={({ pressed }) => [styles.button, (pressed || busy) && styles.pressed]}>
          <Ionicons name="heart-outline" size={18} color={paperColors(mode).onAccent} />
          <Text style={styles.buttonText}>{t('reached.say')}</Text>
        </Pressable>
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
    top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 20, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    close: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
    button: { flexDirection: 'row', gap: 8, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: paper.accent },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 14.5, color: paper.onAccent },
    pressed: { opacity: 0.7 },
  }
})
