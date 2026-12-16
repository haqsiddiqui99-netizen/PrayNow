import { useState, type ReactNode } from 'react'
import { LayoutAnimation, Platform, Pressable, Text, UIManager, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { MosqueStaffContactsRow } from '@/src/components/MosqueStaffContactsRow'

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true)
}

function Fold({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)

  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
    setOpen((prev) => !prev)
  }

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={(event) => {
          event.stopPropagation?.()
          toggle()
        }}
        style={styles.toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={label}>
        <Text style={styles.toggleText}>{label}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
      </Pressable>
      {open ? children : null}
    </View>
  )
}

/** Collapsed-by-default "Imam & members contact" block: imam, mo'azzin and committee in the owner's order. */
export function MosqueStaffAccordion({ mosque }: { mosque: Mosque }) {
  const { t } = useLanguage()

  return (
    <Fold label={t('members.title')}>
      <MosqueStaffContactsRow mosque={mosque} />
    </Fold>
  )
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: {
    marginTop: 4,
    marginBottom: 4,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 2,
    gap: 8,
  },
  toggleText: {
    fontFamily: 'Figtree_700Bold',
    fontSize: 13,
    color: colors.textMuted,
  },
}))