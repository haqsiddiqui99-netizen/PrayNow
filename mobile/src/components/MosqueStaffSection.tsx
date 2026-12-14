import { StyleSheet, Text, View } from 'react-native'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { Mosque, PersonContact } from '@/src/types'
import { StaffPersonRow, type StaffRole } from '@/src/components/StaffPerson'
import { getMosqueImams, getMosqueMoazzins } from '@/src/utils/mosqueStaff'

function StaffGroup({
  role,
  roleLabel,
  people,
}: {
  role: StaffRole
  roleLabel: string
  people: PersonContact[]
}) {
  const styles = useStyles()
  // Nothing saved still shows one row, with the name and mobile marked as not listed.
  const rows: (PersonContact | null)[] = people.length ? people : [null]

  return (
    <View style={styles.group}>
      {rows.map((person, index) => (
        <View key={`${role}-${person?.name ?? 'none'}-${person?.mobile ?? ''}-${index}`}>
          {index > 0 ? <View style={styles.personDivider} /> : null}
          <StaffPersonRow role={role} roleLabel={roleLabel} person={person} />
        </View>
      ))}
    </View>
  )
}

/** Imam and Mo'azzin on the mosque detail page. Always shown, so a missing detail reads as "not listed". */
export function MosqueStaffSection({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const imams = getMosqueImams(mosque)
  const moazzins = getMosqueMoazzins(mosque)

  return (
    <View style={styles.card}>
      <Text style={styles.sectionLabel}>{t('mosque.staff')}</Text>
      <StaffGroup role="imam" roleLabel={t('mosque.imam')} people={imams} />
      <View style={styles.groupDivider} />
      <StaffGroup role="moazzin" roleLabel={t('mosque.moazzin')} people={moazzins} />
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
  group: {},
  personDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: 58,
  },
  groupDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
}))
