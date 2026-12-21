import type { ComponentProps } from 'react'
import Animated from 'react-native-reanimated'
import { GradientFill } from '@/src/components/GradientFill'

type AnimatedStyle = ComponentProps<typeof Animated.View>['style']

const RAINBOW = ['#FF4D3D', '#FFB020', '#FF5CAA', '#35C6E8', '#FF4D3D'] as const
const SHEEN = ['rgba(255,255,255,0)', 'rgba(255,255,255,0.28)', 'rgba(255,255,255,0)'] as const

/** Colour under the rainbow. If the rainbow ever fails to draw, the button is still red, never dark. */
export const LIVE_PILL_BASE = '#FF4D3D'

/**
 * The live button looks the same in the browser and on phones: a turning rainbow, clipped to the
 * rounded shape, with a glow. If phones ever show the button blank after an azan restarts, set this
 * to `Platform.OS === 'web'` to draw it plainly on phones again (still rainbow, no movement or glow).
 */
export const LIVE_PILL_MOVES: boolean = true
export const LIVE_PILL_OVERFLOW = LIVE_PILL_MOVES ? 'hidden' : 'visible'
/** Raised shadow for the button and its round icon: none on phones. */
export const livePillElevation = (value: number) => (LIVE_PILL_MOVES ? value : 0)

/**
 * The live button's rainbow. In a browser it turns. On phones it stays still and covers only the
 * straight middle part. It starts and ends in the button's own red, so the round ends match.
 */
export function LivePillFill({
  box,
  spinStyle,
  sheenStyle,
  sheenBox,
}: {
  box: { w: number; h: number }
  spinStyle: AnimatedStyle
  /** Omit to leave the moving highlight out. */
  sheenStyle?: AnimatedStyle
  sheenBox?: AnimatedStyle
}) {
  if (box.w <= 0) return null
  if (!LIVE_PILL_MOVES) {
    const end = Math.ceil(box.h / 2)
    return <GradientFill colors={RAINBOW} steps={48} style={{ left: end, right: end }} />
  }
  const diag = Math.ceil(Math.hypot(box.w, box.h)) + 4
  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          { position: 'absolute', width: diag, height: diag, left: (box.w - diag) / 2, top: (box.h - diag) / 2 },
          spinStyle,
        ]}>
        <GradientFill colors={RAINBOW} steps={140} />
      </Animated.View>
      {sheenStyle ? (
        <Animated.View pointerEvents="none" style={[sheenBox, sheenStyle]}>
          <GradientFill colors={SHEEN} steps={24} />
        </Animated.View>
      ) : null}
    </>
  )
}
