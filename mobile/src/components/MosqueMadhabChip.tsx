import { useRef, useState } from 'react'
import {
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type View as ViewType,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors, radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import {
  MOSQUE_MADHAB_OPTIONS,
  type MosqueMadhabFilter,
  type MosqueMadhabId,
} from '@/src/utils/mosqueSort'

const DROPDOWN_WIDTH = 248
/** Label + one row per madhab (with imam subtitle) — keep compact so the full list fits. */
const HEADER_H = 28
const ROW_H = 46
const MENU_H = HEADER_H + MOSQUE_MADHAB_OPTIONS.length * ROW_H + 8

export function MosqueMadhabChip({
  value,
  onChange,
}: {
  /** Selected madhabs. Empty means All (no filter). */
  value: readonly MosqueMadhabId[]
  onChange: (madhabs: MosqueMadhabId[]) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const chipRef = useRef<ViewType>(null)
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null)
  const { height: windowHeight, width: windowWidth } = useWindowDimensions()
  const insets = useSafeAreaInsets()

  const selected = value
  const active = selected.length > 0
  const first = MOSQUE_MADHAB_OPTIONS.find((o) => o.id === selected[0])
  const label =
    selected.length === 0
      ? t('filter.madhab')
      : selected.length === 1
        ? first?.label ?? t('filter.madhab')
        : `${first?.label ?? t('filter.madhab')} +${selected.length - 1}`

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
      const left = Math.min(Math.max(12, x), screenW - DROPDOWN_WIDTH - 12)
      const spaceBelow = screenH - (y + height) - Math.max(insets.bottom, 12) - 8
      const spaceAbove = y - Math.max(insets.top, 12) - 8
      let top: number
      if (spaceBelow >= MENU_H) {
        top = y + height + 6
      } else if (spaceAbove >= MENU_H) {
        top = y - MENU_H - 6
      } else if (spaceAbove > spaceBelow) {
        top = Math.max(insets.top + 8, y - Math.min(MENU_H, spaceAbove) - 6)
      } else {
        top = y + height + 6
      }
      setAnchor({ top, left })
      setOpen(true)
    })
  }

  const toggle = (id: MosqueMadhabFilter) => {
    if (id === 'all') {
      onChange([])
      return
    }
    if (selected.includes(id)) {
      onChange(selected.filter((x) => x !== id))
      return
    }
    onChange([...selected, id])
  }

  const fallbackTop = Math.max(
    insets.top + 8,
    Math.min(windowHeight - MENU_H - insets.bottom - 8, (windowHeight - MENU_H) / 2),
  )
  const fallbackLeft = Math.min(Math.max(12, (windowWidth - DROPDOWN_WIDTH) / 2), windowWidth - DROPDOWN_WIDTH - 12)

  return (
    <>
      <Pressable
        ref={chipRef}
        style={[styles.chip, active && styles.chipActive]}
        onPress={openMenu}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, selected: active }}
        accessibilityLabel={t('filter.madhab')}>
        <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
          {label}
        </Text>
        <Ionicons name="chevron-down" size={14} color={active ? paper.onInk : paper.muted} />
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
            onPress={() => {}}>
            <Text style={styles.groupLabel}>{t('filter.madhab')}</Text>
            {MOSQUE_MADHAB_OPTIONS.map(({ id, label: optionLabel, imam }, index) => {
              const selectedRow = id === 'all' ? selected.length === 0 : selected.includes(id)
              const last = index === MOSQUE_MADHAB_OPTIONS.length - 1
              return (
                <Pressable
                  key={id}
                  style={[styles.optionRow, !last && styles.optionRowBorder]}
                  onPress={() => toggle(id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selectedRow }}>
                  <View style={styles.optionCopy}>
                    <Text
                      style={[styles.optionText, selectedRow && styles.optionTextActive]}
                      numberOfLines={1}>
                      {optionLabel}
                    </Text>
                    {imam ? (
                      <Text
                        style={[styles.imamText, selectedRow && styles.imamTextActive]}
                        numberOfLines={1}>
                        {imam}
                      </Text>
                    ) : null}
                  </View>
                  {selectedRow ? (
                    <Ionicons name="checkmark" size={15} color={paper.ink} />
                  ) : (
                    <View style={styles.optionSpacer} />
                  )}
                </Pressable>
              )
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
}

const useStyles = makeStyles(({ mode, shadows }) => {
  const paper = paperColors(mode)
  return {
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: paper.chip,
      flexShrink: 0,
    },
    chipActive: {
      backgroundColor: paper.ink,
    },
    chipText: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 13,
      color: paper.ink,
      maxWidth: 110,
    },
    chipTextActive: {
      color: paper.onInk,
    },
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
      paddingTop: 8,
      paddingBottom: 4,
      ...shadows.card,
    },
    groupLabel: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 11,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: paper.muted,
      marginBottom: 2,
      paddingHorizontal: 12,
    },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 8,
      minHeight: ROW_H,
      gap: 8,
    },
    optionRowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: paper.line,
    },
    optionCopy: {
      flex: 1,
      minWidth: 0,
      gap: 1,
    },
    optionText: {
      fontFamily: 'Figtree_600SemiBold',
      fontSize: 13,
      color: paper.ink,
    },
    optionTextActive: {
      fontFamily: 'Figtree_700Bold',
    },
    imamText: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 11,
      color: paper.muted,
      lineHeight: 13,
    },
    imamTextActive: {
      color: paper.ink,
    },
    optionSpacer: {
      width: 15,
    },
  }
})