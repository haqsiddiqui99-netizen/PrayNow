import { useMemo, useRef, useState } from 'react'
import {
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { paperColors, radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import {
  CITY_RADIUS_KM,
  MOSQUE_RADIUS_STOPS,
  type MosqueRadiusKm,
} from '@/src/constants/mosqueRadius'

function RadiusChipRow({
  value,
  onChange,
  compact = false,
  fullWidth = false,
}: {
  value: number
  onChange: (radiusKm: MosqueRadiusKm) => void
  compact?: boolean
  fullWidth?: boolean
}) {
  const styles = useStyles()
  const { t, formatRadius } = useLanguage()
  const stopLabel = (stopValue: number) => formatRadius(stopValue)
  const stopA11y = (stopValue: number) =>
    stopValue >= CITY_RADIUS_KM
      ? t('radius.allCityA11y')
      : t('radius.withinA11y', { radius: formatRadius(stopValue) })

  if (fullWidth) {
    return (
      <View style={styles.chipFullRow}>
        {MOSQUE_RADIUS_STOPS.map((stop) => {
          const selected = value === stop.value
          return (
            <Pressable
              key={String(stop.value)}
              style={[
                styles.chip,
                styles.chipFull,
                compact && styles.chipCompact,
                selected && styles.chipActive,
              ]}
              onPress={() => onChange(stop.value)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={stopA11y(stop.value)}>
              <Text
                style={[
                  styles.chipText,
                  compact && styles.chipTextCompact,
                  selected && styles.chipTextActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}>
                {stopLabel(stop.value)}
              </Text>
            </Pressable>
          )
        })}
      </View>
    )
  }

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
      {MOSQUE_RADIUS_STOPS.map((stop) => {
        const selected = value === stop.value
        return (
          <Pressable
            key={String(stop.value)}
            style={[styles.chip, selected && styles.chipActive]}
            onPress={() => onChange(stop.value)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={stopA11y(stop.value)}>
            <Text style={[styles.chipText, selected && styles.chipTextActive]} numberOfLines={1}>
              {stopLabel(stop.value)}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

/** All distances in one slim pill; `fullWidth` shares the row equally, `compact` fits beside a heading. */
function RadiusBar({
  value,
  onChange,
  fullWidth,
  compact,
}: {
  value: number
  onChange: (radiusKm: MosqueRadiusKm) => void
  fullWidth: boolean
  compact: boolean
}) {
  const styles = useStyles()
  const { t, formatRadius } = useLanguage()
  return (
    <View style={[styles.bar, fullWidth && styles.barFull]}>
      {MOSQUE_RADIUS_STOPS.map((stop) => {
        const selected = value === stop.value
        return (
          <Pressable
            key={String(stop.value)}
            style={({ pressed }) => [
              styles.barItem,
              compact && styles.barItemCompact,
              fullWidth && styles.chipFull,
              selected && styles.chipActive,
              pressed && !selected && styles.barPressed,
            ]}
            onPress={() => onChange(stop.value)}
            hitSlop={compact ? { top: 7, bottom: 7 } : undefined}
            accessibilityRole="button"
            aria-selected={selected}
            accessibilityLabel={
              stop.value >= CITY_RADIUS_KM
                ? t('radius.allCityA11y')
                : t('radius.withinA11y', { radius: formatRadius(stop.value) })
            }>
            <Text style={[styles.chipText, compact && styles.barTextCompact, selected && styles.chipTextActive]} numberOfLines={1}>
              {formatRadius(stop.value)}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function indexFromX(x: number, width: number, count: number) {
  if (width <= 0 || count <= 1) return 0
  // Stops sit on the edges (0 … width), not at column centers.
  const t = Math.max(0, Math.min(1, x / width))
  return Math.round(t * (count - 1))
}

function stopPct(index: number, count: number) {
  if (count <= 1) return 50
  return (index / (count - 1)) * 100
}

export function MosqueRadiusChips({
  value,
  onChange,
  compact = false,
  variant = 'chips',
  fullWidth = false,
}: {
  value: number
  onChange: (radiusKm: MosqueRadiusKm) => void
  compact?: boolean
  variant?: 'chips' | 'slider' | 'bar'
  fullWidth?: boolean
}) {
  if (variant === 'bar') return <RadiusBar value={value} onChange={onChange} fullWidth={fullWidth} compact={compact} />
  if (variant === 'chips') {
    return <RadiusChipRow value={value} onChange={onChange} compact={compact} fullWidth={fullWidth} />
  }

  return <RadiusSlider value={value} onChange={onChange} compact={compact} />
}

function RadiusSlider({
  value,
  onChange,
  compact = false,
}: {
  value: number
  onChange: (radiusKm: MosqueRadiusKm) => void
  compact?: boolean
}) {
  const styles = useStyles()
  const { t, formatRadius } = useLanguage()
  const count = MOSQUE_RADIUS_STOPS.length
  const matchedIndex = MOSQUE_RADIUS_STOPS.findIndex((s) => s.value === value)
  // Unknown/legacy values (e.g. old 10 km default) snap to the nearest stop
  const selectedIndex =
    matchedIndex >= 0
      ? matchedIndex
      : MOSQUE_RADIUS_STOPS.reduce((best, stop, idx) => {
          const bestDist = Math.abs(MOSQUE_RADIUS_STOPS[best].value - value)
          const dist = Math.abs(stop.value - value)
          return dist < bestDist ? idx : best
        }, 0)
  const fillPct = stopPct(selectedIndex, count)

  const widthRef = useRef(0)
  const pageXRef = useRef(0)
  const scaleRef = useRef<View>(null)
  const lastIndexRef = useRef(selectedIndex)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const [dragging, setDragging] = useState(false)

  const applyFromPageX = (pageX: number) => {
    const localX = pageX - pageXRef.current
    const idx = indexFromX(localX, widthRef.current, count)
    if (idx === lastIndexRef.current) return
    lastIndexRef.current = idx
    onChangeRef.current(MOSQUE_RADIUS_STOPS[idx].value)
  }

  const refreshPageX = () => {
    scaleRef.current?.measureInWindow((x) => {
      pageXRef.current = x
    })
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 4,
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          setDragging(true)
          refreshPageX()
          lastIndexRef.current = -1
          applyFromPageX(e.nativeEvent.pageX)
        },
        onPanResponderMove: (e) => {
          applyFromPageX(e.nativeEvent.pageX)
        },
        onPanResponderRelease: () => setDragging(false),
        onPanResponderTerminate: () => setDragging(false),
      }),
    [count],
  )

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width
    refreshPageX()
  }

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View
        ref={scaleRef}
        style={styles.scale}
        onLayout={onLayout}
        {...panResponder.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={t('radius.filterA11y')}
        accessibilityValue={{
          text: formatRadius(MOSQUE_RADIUS_STOPS[selectedIndex]?.value ?? 0),
        }}>
        {/* Rail spans the full content width (header left ↔ header right). */}
        <View style={styles.rail}>
          <View style={styles.track}>
            <View style={[styles.trackFill, { width: `${fillPct}%` }]} />
          </View>

          <View style={[styles.thumbWrap, { left: `${fillPct}%` }, styles.noPointerEvents]}>
            <View style={[styles.thumb, dragging && styles.thumbDragging]} />
          </View>

          {MOSQUE_RADIUS_STOPS.map((stop, i) => (
            <View
              key={`tick-${String(stop.value)}`}
              style={[styles.tickAnchor, { left: `${stopPct(i, count)}%` }, styles.noPointerEvents]}>
              <View style={[styles.tick, i === selectedIndex && styles.tickHidden]} />
            </View>
          ))}
        </View>

        <View style={[styles.labels, styles.boxNonePointerEvents]}>
          {MOSQUE_RADIUS_STOPS.map((stop, i) => {
            const selected = i === selectedIndex
            const isCity = stop.value === CITY_RADIUS_KM
            const isFirst = i === 0
            const isLast = i === count - 1
            return (
              <Pressable
                key={String(stop.value)}
                style={[
                  styles.labelCol,
                  isFirst && styles.labelFirst,
                  isLast && styles.labelLast,
                  !isFirst && !isLast && { left: `${stopPct(i, count)}%` },
                ]}
                onPress={() => {
                  lastIndexRef.current = i
                  onChange(stop.value)
                }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={
                  isCity
                    ? t('radius.allCityA11y')
                    : t('radius.withinA11y', { radius: formatRadius(stop.value) })
                }>
                <Text
                  style={[
                    styles.km,
                    selected && styles.kmSelected,
                    isFirst && styles.kmFirst,
                    isLast && styles.kmLast,
                  ]}
                  numberOfLines={2}>
                  {formatRadius(stop.value)}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>
    </View>
  )
}

const RAIL_H = 24
const TRACK_H = 3
const TICK = 8
const LABEL_W = 70

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
  wrap: {
    width: '100%',
    overflow: 'visible',
  },
  wrapCompact: {
    flex: 1,
    minWidth: 0,
  },
  scale: {
    width: '100%',
    overflow: 'visible',
  },
  rail: {
    height: RAIL_H,
    width: '100%',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'visible',
  },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: (RAIL_H - TRACK_H) / 2,
    height: TRACK_H,
    borderRadius: 2,
    backgroundColor: paper.line,
  },
  trackFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: paper.ink,
  },
  thumbWrap: {
    position: 'absolute',
    top: 0,
    marginLeft: -RAIL_H / 2,
    width: RAIL_H,
    height: RAIL_H,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  thumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: paper.ink,
    borderWidth: 3,
    borderColor: paper.card,
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 1px 5px rgba(30, 41, 59, 0.35)' }
      : {
          shadowColor: paper.ink,
          shadowOpacity: 0.35,
          shadowRadius: 5,
          shadowOffset: { width: 0, height: 1 },
          elevation: 3,
        }),
  },
  thumbDragging: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  tickAnchor: {
    position: 'absolute',
    top: (RAIL_H - TICK) / 2,
    marginLeft: -TICK / 2,
    width: TICK,
    height: TICK,
    zIndex: 1,
  },
  tick: {
    width: TICK,
    height: TICK,
    borderRadius: TICK / 2,
    backgroundColor: paper.card,
    borderWidth: 1.5,
    borderColor: paper.line,
  },
  tickHidden: {
    opacity: 0,
  },
  labels: {
    position: 'relative',
    width: '100%',
    marginTop: 4,
    minHeight: 28,
  },
  labelCol: {
    position: 'absolute',
    top: 0,
    width: LABEL_W,
    marginLeft: -LABEL_W / 2,
    alignItems: 'center',
  },
  labelFirst: {
    left: 0,
    marginLeft: 0,
    alignItems: 'flex-start',
  },
  labelLast: {
    right: 0,
    marginLeft: 0,
    alignItems: 'flex-end',
  },
  km: {
    fontFamily: 'Figtree_600SemiBold',
    fontSize: 9,
    color: paper.muted,
    textAlign: 'center',
  },
  kmFirst: { textAlign: 'left' },
  kmLast: { textAlign: 'right' },
  kmSelected: {
    fontFamily: 'Figtree_700Bold',
    color: paper.ink,
  },
  bar: { flexDirection: 'row', flexShrink: 0, backgroundColor: paper.chip, borderRadius: radius.pill, padding: 3 },
  barFull: { width: '100%' },
  barItem: {
    minHeight: 34,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barItemCompact: { minHeight: 28, paddingHorizontal: 9 },
  barTextCompact: { fontSize: 12 },
  barPressed: { opacity: 0.6 },
  chipFullRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 4,
    width: '100%',
  },
  chipFull: {
    flex: 1,
    minWidth: 0,
  },
  chipScrollWrap: {
    width: '100%',
    overflow: 'hidden',
  },
  chipScroll: {
    width: '100%',
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  chipRowCompact: {
    gap: 8,
  },
  chipFixed: { flexGrow: 0, flexShrink: 0 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: paper.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipCompact: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipActive: {
    backgroundColor: paper.ink,
  },
  chipText: {
    fontFamily: 'Figtree_700Bold',
    fontSize: 13,
    color: paper.ink,
    textAlign: 'center',
  },
  chipTextCompact: {
    fontSize: 13,
    fontFamily: 'Figtree_700Bold',
    textAlign: 'center',
  },
  chipTextActive: {
    color: paper.onInk,
  },
  // `pointerEvents` as a prop is deprecated on web; `style.pointerEvents` replaces it.
  noPointerEvents: { pointerEvents: 'none' },
  boxNonePointerEvents: { pointerEvents: 'box-none' },
  }
})
