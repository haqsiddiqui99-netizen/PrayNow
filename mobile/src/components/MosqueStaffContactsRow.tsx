import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { Mosque, PersonContact } from '@/src/types'
import { getMosqueImams, getMosqueMoazzins } from '@/src/utils/mosqueStaff'

function StaffContactLine({ role, person }: { role: string; person: PersonContact | null }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const { t } = useLanguage()

  if (!person?.name) return null

  const mobile = person.mobile?.trim() || ''

  return (
    <View style={styles.line}>
      <View style={styles.copy}>
        <Text style={styles.label} numberOfLines={1}>
          <Text style={styles.role}>{role} · </Text>
          <Text style={styles.name}>{person.name}</Text>
        </Text>
        <Text style={styles.mobile} numberOfLines={1}>
          {mobile || t('mosque.mobileUnlisted')}
        </Text>
      </View>
      {mobile ? (
        <Pressable
          style={styles.callBtn}
          onPress={() => void Linking.openURL(`tel:${mobile.replace(/\s/g, '')}`)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Call ${person.name}`}>
          <Ionicons name="call-outline" size={16} color={colors.primary} />
        </Pressable>
      ) : (
        <View style={styles.callBtn}>
          <Ionicons name="call-outline" size={16} color={colors.textMuted} />
        </View>
      )}
    </View>
  )
}

export function MosqueStaffContactsRow({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const imam = getMosqueImams(mosque)[0] ?? null
  const moazzin = getMosqueMoazzins(mosque)[0] ?? null

  if (!imam?.name && !moazzin?.name) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.emptyHint}>{t('mosque.staffUnlisted')}</Text>
      </View>
    )
  }

  return (
    <View style={styles.wrap}>
      <StaffContactLine role={t('mosque.imam')} person={imam} />
      {imam?.name && moazzin?.name ? <View style={styles.divider} /> : null}
      <StaffContactLine role={t('mosque.moazzin')} person={moazzin} />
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
    borderColor: colors.textPrimary,
    borderRadius: radius.md,
    paddingHorizontal: 12,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 10,
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  label: { flexShrink: 1 },
  role: { fontSize: 13, fontWeight: '400', color: colors.textMuted },
  name: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  mobile: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  emptyHint: {
    paddingVertical: 10,
    fontSize: 13,
    fontWeight: '500',
    color: colors.textMuted,
  },
  callBtn: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
}))