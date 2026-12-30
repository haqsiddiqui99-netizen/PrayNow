import { useEffect, useState } from 'react'
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { useLanguage } from '@/src/context/LanguageContext'

/** Space between the end of the text and its next round. */
const GAP = 28
/** Points a second: slow enough to read. */
const SPEED = 28
/** Each round first stands still, so the start can be read. */
const PAUSE_MS = 1800

/** One line of text. When it is too long for its place it moves sideways, round and round; otherwise it stands still. */
export function MovingText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const { language } = useLanguage()
  const reduce = useReducedMotion()
  const [box, setBox] = useState(0)
  const [full, setFull] = useState(0)
  const x = useSharedValue(0)
  const moving = !reduce && box > 0 && full > box + 1
  // Urdu and Arabic begin at the right, so they start there and move the other way.
  const rtl = language === 'ur' || language === 'ar'

  useEffect(() => {
    if (!moving) return
    const round = full + GAP
    const start = rtl ? box - full - round : 0
    const end = rtl ? box - full : -round
    x.value = start
    x.value = withRepeat(
      withSequence(
        withTiming(start, { duration: 0 }),
        withDelay(PAUSE_MS, withTiming(end, { duration: (round / SPEED) * 1000, easing: Easing.linear })),
      ),
      -1,
    )
    return () => cancelAnimation(x)
  }, [moving, rtl, box, full, x])

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))

  return (
    <View style={styles.box} onLayout={(event) => setBox(event.nativeEvent.layout.width)}>
      {/* Gives the box its size, and is what shows when nothing moves. */}
      <Text style={[style, moving && styles.unseen]} numberOfLines={1}>
        {text}
      </Text>
      {/* Not limited by the box, so it tells how long the text really is. */}
      <View style={styles.measure} pointerEvents="none" aria-hidden>
        <Text key={text} style={style} numberOfLines={1} onLayout={(event) => setFull(event.nativeEvent.layout.width)}>
          {text}
        </Text>
      </View>
      {moving ? (
        <Animated.View style={[styles.track, slide]} pointerEvents="none" aria-hidden>
          <Text style={[style, { width: full + 1 }]} numberOfLines={1}>
            {text}
          </Text>
          <Text style={[style, { width: full + 1 }]} numberOfLines={1}>
            {text}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { flexShrink: 1, minWidth: 0, overflow: 'hidden' },
  unseen: { opacity: 0 },
  measure: { position: 'absolute', top: 0, left: 0, width: 2000, flexDirection: 'row', opacity: 0 },
  // The two texts are one point wider than measured, so the last letter is never cut to dots.
  track: { position: 'absolute', top: 0, left: 0, flexDirection: 'row', gap: GAP - 1 },
})
