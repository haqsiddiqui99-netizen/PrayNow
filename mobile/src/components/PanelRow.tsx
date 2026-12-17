import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'

/**
 * One row inside the prayer box on a mosque card, with a thin line above it.
 * With `onToggle` it opens and closes `children`; without it the row is plain text.
 */
export function PanelRow({
  leading,
  title,
  sub,
  open = false,
  onToggle,
  children,
}: {
  leading: ReactNode
  title: string
  sub: string
  open?: boolean
  onToggle?: () => void
  children?: ReactNode
}) {
  const styles = useStyles()
  const { colors } = useTheme()
  const copy = (
    <>
      {leading}
      <View style={styles.copy}>
        <Text style={[styles.title, !onToggle && styles.titleQuiet]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </>
  )
  return (
    <View style={styles.wrap}>
      {onToggle ? (
        <Pressable
          onPress={(event) => {
            event.stopPropagation?.()
            onToggle()
          }}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          accessibilityRole="button"
          aria-expanded={open}
          accessibilityLabel={`${title}, ${sub}`}>
          {copy}
          <View style={styles.chevron}>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textPrimary} />
          </View>
        </Pressable>
      ) : (
        <View style={styles.row}>{copy}</View>
      )}
      {open ? <View style={styles.content}>{children}</View> : null}
    </View>
  )
}

/** Round icon at the start of a row, the same size as a member's face. */
export function PanelRowIcon({ name }: { name: keyof typeof Ionicons.glyphMap }) {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={styles.icon}>
      <Ionicons name={name} size={18} color={colors.textSecondary} />
    </View>
  )
}

const useStyles = makeStyles(({ mode, colors }) => {
  const dark = mode === 'dark'
  const line = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,31,46,0.08)'
  return {
    wrap: { borderTopWidth: 1, borderTopColor: line },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 58,
      paddingVertical: 8,
      paddingHorizontal: 16,
    },
    pressed: { opacity: 0.75 },
    icon: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: dark ? '#1E2745' : '#E6EBF1',
    },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 15,
      color: colors.textPrimary,
      // Rows are not mirrored in Urdu and Arabic, so keep the text beside the icon.
      textAlign: 'left',
    },
    titleQuiet: { color: colors.textSecondary },
    sub: {
      fontFamily: 'Figtree_500Medium',
      fontSize: 12.5,
      color: colors.textSecondary,
      textAlign: 'left',
    },
    chevron: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: dark ? '#1A2340' : '#FFFFFF',
      borderWidth: 1,
      borderColor: line,
    },
    content: { paddingHorizontal: 16, paddingBottom: 12 },
  }
})
