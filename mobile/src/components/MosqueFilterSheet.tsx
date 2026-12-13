import { useRef, useState } from 'react'
import {
  Dimensions,
  Modal,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type View as ViewType,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors, radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { FACILITY_FILTERS, renderFacilityIcon, type FacilityFilterId } from '@/src/utils/facilities'

const DROPDOWN_WIDTH = 260
/** Same idea as Madhab: estimate from real rows, then snap with onLayout. */
const HEADER_H = 28
const CLEAR_H = 30
const CHIP_ROW_H = 34
const CHIP_ROWS = Math.ceil(FACILITY_FILTERS.length / 2)
const PAD = 18

function estimateMenuH(hasClear: boolean) {
  return (hasClear ? CLEAR_H : 0) + HEADER_H + CHIP_ROWS * CHIP_ROW_H + PAD
}

function placeMenu(chipY: number, chipBottom: number, menuH: number, screenH: number, topPad: number, bottomPad: number) {
  const spaceBelow = screenH - chipBottom - bottomPad - 8
  const spaceAbove = chipY - topPad - 8
  if (spaceBelow >= menuH) return chipBottom + 6
  if (spaceAbove >= menuH) return chipY - menuH - 6
  if (spaceAbove > spaceBelow) return Math.max(topPad + 8, chipY - Math.min(menuH, spaceAbove) - 6)
  return chipBottom + 6
}

/** @deprecated Prefer MosqueFilterChip — kept so older imports keep typing. */
export type FilterDropdownAnchor = {
  chipTop: number
  chipBottom: number
  right: number
}

/**
 * Filter button + popover. Placement mirrors MosqueMadhabChip: open below when
 * there is room, otherwise open above snug against the button.
 */
export function MosqueFilterChip({
  facilities = [],
  onChangeFacilities,
  onClearAll,
  activeCount = 0,
}: {
  facilities?: FacilityFilterId[]
  onChangeFacilities: (ids: FacilityFilterId[]) => void
  onClearAll: () => void
  /** Badge on the button (facilities / radius, etc.). */
  activeCount?: number
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const chipRef = useRef<ViewType>(null)
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState<{
    top: number
    left: number
    chipY: number
    chipBottom: number
  } | null>(null)
  const { height: windowHeight, width: windowWidth } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const hasActiveFilters = facilities.length > 0
  const menuH = estimateMenuH(hasActiveFilters)
  const topPad = Math.max(insets.top, 12)
  const bottomPad = Math.max(insets.bottom, 12)

  const openMenu = () => {
    const node = chipRef.current
    if (!node) {
      setAnchor(null)
      setOpen(true)
      return
    }
    node.measureInWindow((x, y, width, height) => {
      const screenW = Dimensions.get('window').width
      const screenH = Dimensions.get('window').height
      const left = Math.min(Math.max(12, x + width - DROPDOWN_WIDTH), screenW - DROPDOWN_WIDTH - 12)
      const chipBottom = y + height
      const top = placeMenu(y, chipBottom, menuH, screenH, topPad, bottomPad)
      setAnchor({ top, left, chipY: y, chipBottom })
      setOpen(true)
    })
  }

  /** After paint, re-seat using the real panel height so the gap matches Madhab. */
  const onMenuLayout = (event: LayoutChangeEvent) => {
    if (!anchor) return
    const h = Math.ceil(event.nativeEvent.layout.height)
    if (h < 40) return
    const screenH = Dimensions.get('window').height
    const nextTop = placeMenu(anchor.chipY, anchor.chipBottom, h, screenH, topPad, bottomPad)
    if (Math.abs(nextTop - anchor.top) > 1) {
      setAnchor({ ...anchor, top: nextTop })
    }
  }

  const toggleFacility = (id: FacilityFilterId) => {
    onChangeFacilities(facilities.includes(id) ? facilities.filter((x) => x !== id) : [...facilities, id])
  }

  const fallbackTop = Math.max(
    topPad + 8,
    Math.min(windowHeight - menuH - bottomPad - 8, (windowHeight - menuH) / 2),
  )
  const fallbackLeft = Math.min(
    Math.max(12, (windowWidth - DROPDOWN_WIDTH) / 2),
    windowWidth - DROPDOWN_WIDTH - 12,
  )

  return (
    <>
      <Pressable
        ref={chipRef}
        style={styles.filterBtn}
        onPress={openMenu}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t('common.filter')}>
        <Ionicons name="options-outline" size={16} color={paper.ink} />
        <Text style={styles.filterBtnText}>{t('common.filter')}</Text>
        {activeCount > 0 ? (
          <View style={styles.filterBadge}>
            <Text style={styles.filterBadgeText}>{activeCount}</Text>
          </View>
        ) : null}
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable
            style={[
              styles.dropdown,
              {
                top: anchor?.top ?? fallbackTop,
                left: anchor?.left ?? fallbackLeft,
                width: DROPDOWN_WIDTH,
              },
            ]}
            onLayout={onMenuLayout}
            onPress={() => {}}>
            {hasActiveFilters ? (
              <View style={styles.clearRow}>
                <Pressable onPress={onClearAll} hitSlop={8}>
                  <Text style={styles.clearAllText}>{t('filter.clear')}</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.facilities}>
              <Text style={styles.groupLabel}>{t('filter.facilities')}</Text>
              <View style={styles.chips}>
                {FACILITY_FILTERS.map((f) => {
                  const on = facilities.includes(f.id)
                  return (
                    <Pressable
                      key={f.id}
                      onPress={() => toggleFacility(f.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      style={[styles.chip, on && styles.chipOn]}>
                      {renderFacilityIcon(f.icon, 13, on ? paper.onInk : paper.muted)}
                      <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
                        {t(f.label)}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
}

/** @deprecated Use MosqueFilterChip */
export function MosqueFilterSheet(props: {
  visible: boolean
  anchor: FilterDropdownAnchor | null
  facilities?: FacilityFilterId[]
  onChangeFacilities?: (ids: FacilityFilterId[]) => void
  onClearAll: () => void
  onClose: () => void
}) {
  if (!props.visible) return null
  return null
}

const useStyles = makeStyles(({ mode, shadows }) => {
  const paper = paperColors(mode)
  return {
    filterBtn: {
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: paper.chip,
    },
    filterBtnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    filterBadge: {
      minWidth: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: '#B3261E',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 3,
    },
    filterBadgeText: { fontFamily: 'Figtree_700Bold', fontSize: 8, color: '#fff' },
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.12)',
    },
    dropdown: {
      position: 'absolute',
      backgroundColor: paper.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: paper.line,
      overflow: 'hidden',
      paddingBottom: 10,
      ...shadows.card,
    },
    clearRow: {
      alignItems: 'flex-end',
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 4,
    },
    clearAllText: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 12,
      color: paper.ink,
    },
    facilities: { paddingHorizontal: 12, paddingTop: 8 },
    groupLabel: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 11,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: paper.muted,
      marginBottom: 6,
    },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: paper.chip,
    },
    chipOn: { backgroundColor: paper.ink },
    chipText: { fontFamily: 'Figtree_700Bold', fontSize: 12, color: paper.ink },
    chipTextOn: { color: paper.onInk },
  }
})