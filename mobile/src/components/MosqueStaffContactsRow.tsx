import { StyleSheet, Text, View } from 'react-native'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { StaffPersonRow } from '@/src/components/StaffPerson'
import { getMosqueImams, getMosqueMoazzins } from '@/src/utils/mosqueStaff'

/**
 * Compact Imam and Mo'azzin block for mosque cards: the first of each, and a count when there are more.
 * Both are always shown, so a missing name or mobile number reads as "not listed" instead of vanishing.
 */
export function MosqueStaffContactsRow({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const imams = getMosqueImams(mosque)
  const moazzins = getMosqueMoazzins(mosque)

  return (
    <View style={styles.wrap}>
      <StaffPersonRow role="imam" roleLabel={t('mosque.imam')} person={imams[0] ?? null} compact />
      {imams.length > 1 ? <Text style={styles.more}>{t('mosque.staffMore', { count: imams.length - 1 })}</Text> : null}
      <View style={styles.divider} />
      <StaffPersonRow role="moazzin" roleLabel={t('mosque.moazzin')} person={moazzins[0] ?? null} compact />
      {moazzins.length > 1 ? <Text style={styles.more}>{t('mosque.staffMore', { count: moazzins.length - 1 })}</Text> : null}
    </View>
  )
}

export function mosqueHasStaffContacts(mosque: Mosque) {
  return Boolean(getMosqueImams(mosque)[0]?.name || getMosqueMoazzins(mosque)[0]?.name)
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.pageAccentSoft,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  more: {
    fontFamily: 'Figtree_600SemiBold',
    fontSize: 11.5,
    color: colors.textMuted,
    marginLeft: 48,
    marginTop: -2,
    marginBottom: 4,
  },
}))
