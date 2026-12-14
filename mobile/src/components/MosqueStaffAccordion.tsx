import { useState } from 'react'
import { LayoutAnimation, Platform, Pressable, Text, UIManager, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { MosqueStaffContactsRow } from '@/src/components/MosqueStaffContactsRow'

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true)
}

/** Collapsed-by-default Imam / Mo'azzin block for Home mosque cards. Always shown. */
export function MosqueStaffAccordion({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const { t } = useLanguage()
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
        accessibilityLabel={t('mosque.staff')}>
        <Text style={styles.toggleText}>{t('mosque.staff')}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
      </Pressable>
      {open ? <MosqueStaffContactsRow mosque={mosque} /> : null}
    </View>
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