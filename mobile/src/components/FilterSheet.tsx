import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors, radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'

const SHEET_MAX_W = 420

/** Sheet for the Home filters. Choices apply on each tap, so the cross, Done and outside all just close it. */
export function FilterSheet({
  visible,
  title,
  all,
  onClose,
  onClear,
  children,
}: {
  visible: boolean
  title: string
  onClose: () => void
  /** Nothing chosen means no filter, so the "All mosques" row is ticked. */
  all: boolean
  onClear: () => void
  children: ReactNode
}) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t } = useLanguage()
  const insets = useSafeAreaInsets()
  /** Wider than the sheet: show it as a card with space around it, not joined to the bottom edge. */
  const floating = useWindowDimensions().width > SHEET_MAX_W + 32

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View
          style={[
            styles.sheet,
            floating ? [styles.sheetFloating, { marginBottom: 12 + insets.bottom }] : { paddingBottom: 12 + insets.bottom },
          ]}>
          <View style={styles.grip} />
          <View style={styles.head}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {all ? null : (
              <Pressable
                onPress={onClear}
                hitSlop={10}
                accessibilityRole="button"
                style={({ pressed }) => pressed && styles.pressed}>
                <Text style={styles.clear}>{t('filter.clear')}</Text>
              </Pressable>
            )}
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
              <Ionicons name="close" size={18} color={paper.ink} />
            </Pressable>
          </View>
          <ScrollView bounces={false} style={styles.list} showsVerticalScrollIndicator={false}>
            <FilterBox>
              <FilterRow label={t('owner.allMosques')} on={all} first onPress={onClear} />
            </FilterBox>
            {children}
          </ScrollView>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
            <Text style={styles.doneText}>{t('loc.done')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

/** Outlined box that holds one or more rows. */
export function FilterBox({ children }: { children: ReactNode }) {
  return <View style={useStyles().box}>{children}</View>
}

export function FilterRow({
  label,
  note,
  icon,
  on,
  first,
  onPress,
  children,
}: {
  label: string
  note?: string
  icon?: ReactNode
  on: boolean
  /** The first row in a box has no line above it. */
  first: boolean
  onPress: () => void
  /** Shown under the row, such as narrower choices. */
  children?: ReactNode
}) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  return (
    <View style={!first && styles.rowBorder}>
      <Pressable
        onPress={onPress}
        accessibilityRole="checkbox"
        aria-checked={on}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        {icon ? <View style={styles.icon}>{icon}</View> : null}
        <View style={styles.copy}>
          <Text style={styles.name}>{label}</Text>
          {note ? <Text style={styles.note}>{note}</Text> : null}
        </View>
        <View style={[styles.check, on && styles.checkOn]}>
          {on ? <Ionicons name="checkmark" size={13} color={paper.onInk} /> : null}
        </View>
      </Pressable>
      {children}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,14,20,0.45)' },
    // Behind the sheet on every side, so a tap anywhere outside closes it.
    dismiss: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    sheet: {
      width: '100%',
      maxWidth: SHEET_MAX_W,
      maxHeight: '94%',
      alignSelf: 'center',
      paddingTop: 8,
      paddingHorizontal: 14,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      overflow: 'hidden',
      backgroundColor: paper.card,
    },
    sheetFloating: { paddingBottom: 14, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
    grip: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      marginBottom: 6,
      backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.18)' : 'rgba(15,31,46,0.14)',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 30, marginBottom: 8, paddingHorizontal: 4 },
    title: { flex: 1, minWidth: 0, fontFamily: 'Newsreader_600SemiBold', fontSize: 19, color: paper.ink },
    clear: { fontFamily: 'Figtree_700Bold', fontSize: 13.5, color: paper.muted },
    close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    list: { flexGrow: 0, flexShrink: 1 },
    box: { marginBottom: 8, borderWidth: 1, borderColor: paper.line, borderRadius: 16, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 38, paddingHorizontal: 12, paddingVertical: 5 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    icon: { width: 22, alignItems: 'center' },
    // Name and note share a line; a long pair wraps.
    copy: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
    name: { fontFamily: 'Figtree_700Bold', fontSize: 14.5, color: paper.ink },
    note: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted },
    check: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: paper.faint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    done: {
      minHeight: 44,
      marginTop: 2,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      backgroundColor: paper.ink,
    },
    doneText: { fontFamily: 'Figtree_700Bold', fontSize: 14.5, color: paper.onInk },
    pressed: { opacity: 0.7 },
  }
})
