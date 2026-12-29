import { useEffect, useRef, useState } from 'react'
import { Keyboard, Platform, StyleSheet, View, type ViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/**
 * Keeps its children above the keyboard. Android draws the keyboard over the app without resizing it, so this makes
 * the room itself; the page's own scroll view then brings the box being typed in into view.
 */
export function KeyboardLift({ enabled = true, style, onLayout, ...rest }: ViewProps & { enabled?: boolean }) {
  const insets = useSafeAreaInsets()
  const [cover, setCover] = useState(0)
  const height = useRef(0)
  /** Height with the keyboard closed, to notice a phone that does shrink the window. */
  const fullHeight = useRef(0)
  const open = useRef(false)
  const navBar = useRef(insets.bottom)
  navBar.current = insets.bottom

  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({ endCoordinates }) => {
      open.current = true
      const overlap = Math.round(height.current - endCoordinates.screenY)
      const shrank = fullHeight.current - height.current > 80
      // Some phones report the keyboard at the very bottom of the screen; its height is right even then.
      setCover(overlap > 0 ? overlap : shrank ? 0 : Math.round(endCoordinates.height + (ios ? 0 : navBar.current)))
    })
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      open.current = false
      setCover(0)
    })
    return () => {
      show.remove()
      hide.remove()
    }
  }, [enabled])

  const own = StyleSheet.flatten(style)?.paddingBottom
  return (
    <View
      {...rest}
      onLayout={(event) => {
        height.current = event.nativeEvent.layout.height
        if (!open.current) fullHeight.current = height.current
        onLayout?.(event)
      }}
      style={[style, cover > 0 && { paddingBottom: cover + (typeof own === 'number' ? own : 0) }]}
    />
  )
}
