import { StyleSheet, View } from 'react-native'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { StaffPersonRow } from '@/src/components/StaffPerson'
import { getMosqueMembers, memberRoleLabel } from '@/src/utils/members'

/**
 * Imam, mo'azzin and committee as one list, in the order the owner set (1, 2, 3…).
 * When nobody is listed it still shows Imam and Mo'azzin, marked as not listed.
 * `bare` drops the box, for use inside a card that already has one.
 */
export function MosqueStaffContactsRow({ mosque, bare = false }: { mosque: Mosque; bare?: boolean }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const members = getMosqueMembers(mosque)

  return (
    <View style={bare ? null : styles.wrap}>
      {members.length ? (
        members.map((member, index) => (
          <View key={`${member.kind}-${member.name}-${member.mobile}-${index}`}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <StaffPersonRow role={member.kind} roleLabel={memberRoleLabel(member, t)} person={member} compact />
          </View>
        ))
      ) : (
        <>
          <StaffPersonRow role="imam" roleLabel={t('mosque.imam')} person={null} compact />
          <View style={styles.divider} />
          <StaffPersonRow role="moazzin" roleLabel={t('mosque.moazzin')} person={null} compact />
        </>
      )}
    </View>
  )
}

export function mosqueHasStaffContacts(mosque: Mosque) {
  return getMosqueMembers(mosque).length > 0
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
}))
