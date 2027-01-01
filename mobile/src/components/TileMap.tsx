import { Image } from 'expo-image'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animated, Linking, PanResponder, Platform, Pressable, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native'
import { getSiteUrl } from '@/src/config/api'
import { makeStyles } from '@/src/context/ThemeContext'
import { MAX_ZOOM, MIN_ZOOM, TILE_SIZE, tilesAround, toPlace, toPoint, type Place } from '@/src/utils/mapPin'

/** Another map server can be set here without changing the app's code. */
const TILES = process.env.EXPO_PUBLIC_TILE_URL?.trim() || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
/** OpenStreetMap wants to know which app asks. Browsers say so by themselves. */
const HEADERS = Platform.OS === 'web' ? undefined : { 'User-Agent': `PrayNow/1.0 (mosque finder; +${getSiteUrl()})` }
/** New pictures are chosen after moving this far, well before the edge of the ones shown. */
const REDRAW_PX = 64

export type MapView = Place & { zoom: number }

/**
 * A street map from OpenStreetMap pictures, drawn without a map library. It shows `view` and, with `onMove`,
 * can be dragged and pinched; `onMove` then gets the new middle. A new `view` object moves the map there.
 */
export function TileMap({
  view,
  onMove,
  onLoad,
  onFail,
  style,
}: {
  view: MapView
  onMove?: (view: MapView) => void
  onLoad?: () => void
  /** No picture could be loaded so far. */
  onFail?: () => void
  style?: StyleProp<ViewStyle>
}) {
  const styles = useStyles()
  const [size, setSize] = useState({ width: 0, height: 0 })
  const origin = useMemo(() => toPoint(view, view.zoom), [view])
  const center = useRef(origin)
  const [seen, setSeen] = useState({ of: view, at: origin })
  const shift = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current
  useLayoutEffect(() => {
    center.current = origin
    shift.setValue({ x: 0, y: 0 })
  }, [origin, shift])
  // Right after a jump the last position belongs to the view before it.
  const around = seen.of === view ? seen.at : origin
  const tiles = useMemo(() => tilesAround(around, view.zoom, size.width, size.height), [around, view.zoom, size])

  const loaded = useRef(false)
  const errors = useRef(0)
  const now = useRef({ view, origin, seen: around, count: tiles.length, onMove, onLoad, onFail })
  now.current = { view, origin, seen: around, count: tiles.length, onMove, onLoad, onFail }
  const showed = useCallback(() => {
    if (loaded.current) return
    loaded.current = true
    now.current.onLoad?.()
  }, [])
  const failed = useCallback(() => {
    errors.current += 1
    // One missing picture is no reason to give up.
    if (!loaded.current && errors.current >= now.current.count) now.current.onFail?.()
  }, [])

  const moveTo = useCallback(
    (x: number, y: number) => {
      const { origin: from, seen: drawn, view: shown } = now.current
      const world = TILE_SIZE * 2 ** shown.zoom
      center.current = { x: Math.max(0, Math.min(world, x)), y: Math.max(0, Math.min(world, y)) }
      shift.setValue({ x: from.x - center.current.x, y: from.y - center.current.y })
      if (Math.hypot(center.current.x - drawn.x, center.current.y - drawn.y) > REDRAW_PX) setSeen({ of: shown, at: center.current })
    },
    [shift],
  )
  const gesture = useRef({ x: 0, y: 0, dx: 0, dy: 0, spread: 0, fingers: 0 })
  const tell = useCallback((zoom = now.current.view.zoom) => now.current.onMove?.({ ...toPlace(center.current, now.current.view.zoom), zoom }), [])
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          gesture.current = { ...center.current, dx: 0, dy: 0, spread: 0, fingers: 1 }
        },
        onPanResponderMove: (event, g) => {
          const at = gesture.current
          const touches = event.nativeEvent.touches ?? []
          const fingers = touches.length >= 2 ? 2 : 1
          const spread = fingers === 2 ? Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY) : 0
          // A finger that comes or goes would make the map jump, so the move starts again from here.
          if (fingers !== at.fingers) gesture.current = { ...center.current, dx: g.dx, dy: g.dy, spread, fingers }
          else if (fingers === 2) {
            const step = spread > at.spread * 1.5 ? 1 : spread < at.spread / 1.5 ? -1 : 0
            const zoom = now.current.view.zoom + step
            if (!step || zoom < MIN_ZOOM || zoom > MAX_ZOOM) return
            gesture.current = { ...at, spread }
            tell(zoom)
          } else moveTo(at.x - (g.dx - at.dx), at.y - (g.dy - at.dy))
        },
        onPanResponderRelease: () => tell(),
        onPanResponderTerminate: () => tell(),
      }),
    [moveTo, tell],
  )

  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setSize({ width: layout.width, height: layout.height })
  return (
    <View style={[styles.map, style]} onLayout={measure}>
      <View style={styles.fill} {...(onMove ? responder.panHandlers : null)}>
        <Animated.View pointerEvents="none" style={[styles.fill, { transform: shift.getTranslateTransform() }]}>
          {tiles.map(({ x, y }) => (
            <Image
              key={`${view.zoom}/${x}/${y}`}
              source={{ uri: TILES.replace('{z}', String(view.zoom)).replace('{x}', String(x)).replace('{y}', String(y)), headers: HEADERS }}
              cachePolicy="disk"
              onLoad={showed}
              onError={failed}
              style={[styles.tile, { left: x * TILE_SIZE - origin.x + size.width / 2, top: y * TILE_SIZE - origin.y + size.height / 2 }]}
            />
          ))}
        </Animated.View>
      </View>
    </View>
  )
}

/** Must be seen wherever the map is. */
export function MapCredit({ style }: { style?: StyleProp<ViewStyle> }) {
  const styles = useStyles()
  return (
    <Pressable onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {})} accessibilityRole="link" hitSlop={6} style={[styles.credit, style]}>
      <Text style={styles.creditText}>© OpenStreetMap contributors</Text>
    </Pressable>
  )
}

const useStyles = makeStyles(() => ({
  map: { overflow: 'hidden', backgroundColor: '#E9EEF2' },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  // A hair wider, so no line shows between two pictures.
  tile: { position: 'absolute', width: TILE_SIZE + 0.5, height: TILE_SIZE + 0.5 },
  // The map is light in both themes, and so is this.
  credit: { position: 'absolute', right: 0, bottom: 0, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: 'rgba(255,255,255,0.85)' },
  creditText: { fontFamily: 'Figtree_500Medium', fontSize: 10.5, lineHeight: 14, color: '#33414F' },
}))
