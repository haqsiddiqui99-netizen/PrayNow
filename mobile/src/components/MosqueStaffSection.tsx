import { StyleSheet, Text, View } from 'react-native'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { StaffPersonRow } from '@/src/components/StaffPerson'
import { getMosqueMembers, memberRoleLabel, type Member } from '@/src/utils/members'

/** Imam, mo'azzin and committee on the mosque detail page, in the owner's order. Always shown, so a missing detail reads as "not listed". */
export function MosqueStaffSection({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const members = getMosqueMembers(mosque)
  const rows: Array<Member | null> = members.length ? members : [null, null]

  return (
    <View style={styles.card}>
      <Text style={styles.sectionLabel}>{t('members.title')}</Text>
      {rows.map((member, index) => {
        const kind = member?.kind ?? (index === 0 ? 'imam' : 'moazzin')
        const label = member ? memberRoleLabel(member, t) : kind === 'imam' ? t('mosque.imam') : t('mosque.moazzin')
        return (
          <View key={`${kind}-${member?.name ?? 'none'}-${member?.mobile ?? ''}-${index}`}>
            {index > 0 ? <View style={styles.personDivider} /> : null}
            <StaffPersonRow role={kind} roleLabel={label} person={member} />
          </View>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 6,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.soft,
  },
  sectionLabel: {
    fontFamily: 'Figtree_800ExtraBold',
    fontSize: 11,
    color: colors.pageAccent,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  personDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: 58,
  },
}))
