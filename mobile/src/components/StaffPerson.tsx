import { useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useLanguage } from '@/src/context/LanguageContext'
import { RemoteImage } from '@/src/components/RemoteImage'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { PersonContact } from '@/src/types'

export type StaffRole = 'imam' | 'moazzin' | 'committee'

const ROLE_ICON: Record<StaffRole, keyof typeof Ionicons.glyphMap> = {
  imam: 'person',
  moazzin: 'megaphone',
  committee: 'people',
}

function initialsOf(name: string) {
  const parts = name
    .replace(/^(hafiz|qari|maulana|mufti|molana|maulvi|moulana|mr\.?|dr\.?)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return ''
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/** Round photo, else initials, else the role icon when nothing is saved. */
export function StaffAvatar({ role, person, size = 44 }: { role: StaffRole; person: PersonContact | null; size?: number }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [photoFailed, setPhotoFailed] = useState(false)
  const photo = person?.photo?.trim() || ''
  const name = person?.name?.trim() || ''
  const box = { width: size, height: size, borderRadius: size / 2 }

  if (photo && !photoFailed) {
    return (
      <RemoteImage uri={photo} style={[styles.avatarImage, box]} onError={() => setPhotoFailed(true)} />
    )
  }

  const initials = initialsOf(name)
  return (
    <View style={[styles.avatar, !name && styles.avatarEmpty, box]}>
      {initials ? (
        <Text style={[styles.initials, { fontSize: size * 0.36 }]}>{initials}</Text>
      ) : (
        <Ionicons name={`${ROLE_ICON[role]}-outline` as keyof typeof Ionicons.glyphMap} size={size * 0.44} color={colors.textMuted} />
      )}
    </View>
  )
}

/** Call button. Dimmed, and does nothing, while the mobile number is not saved. */
export function CallButton({ person, compact = false }: { person: PersonContact | null; compact?: boolean }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const mobile = person?.mobile?.trim() || ''
  const size = compact ? 34 : 40

  if (!mobile) {
    return (
      <View style={[styles.callBtn, styles.callBtnOff, { width: size, height: size, borderRadius: size / 2 }]}>
        <Ionicons name="call-outline" size={compact ? 16 : 18} color={colors.textMuted} />
      </View>
    )
  }

  return (
    <Pressable
      onPress={(event) => {
        event.stopPropagation?.()
        void Linking.openURL(`tel:${mobile.replace(/\s/g, '')}`)
      }}
      style={({ pressed }) => [
        styles.callBtn,
        styles.callBtnOn,
        { width: size, height: size, borderRadius: size / 2 },
        pressed && styles.callBtnPressed,
      ]}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`Call ${person?.name || mobile}`}>
      <Ionicons name="call" size={compact ? 16 : 18} color="#fff" />
    </Pressable>
  )
}

/** WhatsApp chat link for an Indian-style mobile number (10 digits gets the 91 prefix). */
export function whatsappUrl(mobile: string) {
  let digits = mobile.replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) digits = `91${digits}`
  return digits.length >= 11 ? `https://wa.me/${digits}` : ''
}

/** WhatsApp button. Hidden while there is no usable mobile number. */
export function WhatsAppButton({ person, compact = false }: { person: PersonContact | null; compact?: boolean }) {
  const styles = useStyles()
  const url = whatsappUrl(person?.mobile?.trim() || '')
  const size = compact ? 34 : 40
  if (!url) return null

  return (
    <Pressable
      onPress={(event) => {
        event.stopPropagation?.()
        void Linking.openURL(url)
      }}
      style={({ pressed }) => [
        styles.callBtn,
        styles.waBtn,
        { width: size, height: size, borderRadius: size / 2 },
        pressed && styles.callBtnPressed,
      ]}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`WhatsApp ${person?.name || ''}`.trim()}>
      <Ionicons name="logo-whatsapp" size={compact ? 18 : 20} color="#fff" />
    </Pressable>
  )
}

/** One person: avatar, role, name and mobile, with "not listed" shown when a field is empty. */
export function StaffPersonRow({
  role,
  roleLabel,
  person,
  compact = false,
}: {
  role: StaffRole
  roleLabel: string
  person: PersonContact | null
  compact?: boolean
}) {
  const styles = useStyles()
  const { colors } = useTheme()
  const { t } = useLanguage()
  const name = person?.name?.trim() || ''
  const mobile = person?.mobile?.trim() || ''
  const gender = person?.gender === 'male' ? t('members.male') : person?.gender === 'female' ? t('members.female') : ''
  const age = person?.age ? t('members.years', { count: person.age }) : ''
  const meta = [gender, age].filter(Boolean).join(' · ')

  return (
    <View style={[styles.row, compact && styles.rowCompact]}>
      <StaffAvatar role={role} person={person} size={compact ? 38 : 46} />
      <View style={styles.copy}>
        <Text style={styles.role} numberOfLines={1}>
          {roleLabel}
        </Text>
        <Text style={name ? styles.name : styles.nameEmpty} numberOfLines={1}>
          {name || t('mosque.nameUnlisted')}
        </Text>
        {meta ? (
          <Text style={styles.meta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
        <View style={styles.mobileRow}>
          <Ionicons name="call-outline" size={12} color={mobile ? colors.primary : colors.textMuted} />
          <Text style={mobile ? styles.mobile : styles.mobileEmpty} numberOfLines={1}>
            {mobile || t('mosque.mobileUnlisted')}
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        <WhatsAppButton person={person} compact={compact} />
        <CallButton person={person} compact={compact} />
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ colors }) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  rowCompact: {
    gap: 10,
    paddingVertical: 6,
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  role: {
    fontFamily: 'Figtree_800ExtraBold',
    fontSize: 10.5,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.pageAccent,
  },
  name: {
    fontFamily: 'Figtree_700Bold',
    fontSize: 15,
    color: colors.textPrimary,
  },
  meta: {
    fontFamily: 'Figtree_500Medium',
    fontSize: 12,
    color: colors.textMuted,
  },
  nameEmpty: {
    fontFamily: 'Figtree_500Medium',
    fontSize: 14,
    color: colors.textMuted,
  },
  mobileRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  mobile: {
    fontFamily: 'Figtree_600SemiBold',
    fontSize: 13,
    color: colors.primary,
  },
  mobileEmpty: {
    fontFamily: 'Figtree_500Medium',
    fontSize: 12.5,
    color: colors.textMuted,
  },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  avatarEmpty: {
    backgroundColor: colors.pageAccentSoft,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  avatarImage: {
    backgroundColor: colors.pageAccentSoft,
  },
  initials: {
    fontFamily: 'Figtree_800ExtraBold',
    color: colors.primary,
  },
  callBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  waBtn: { backgroundColor: '#25D366' },
  callBtnOn: { backgroundColor: colors.primary },
  callBtnOff: { backgroundColor: colors.pageAccentSoft },
  callBtnPressed: { opacity: 0.8 },
}))
