import { useState } from 'react'
import { LayoutAnimation, Platform, Pressable, Text, UIManager, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { MosqueStaffContactsRow } from '@/src/components/MosqueStaffContactsRow'
import { StaffAvatar } from '@/src/components/StaffPerson'
import { getMosqueMembers } from '@/src/utils/members'

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true)
}

const AVATAR = 38
const MAX_FACES = 3

/**
 * "Imam & members" contact card, closed by default: the members' initials and how many there are.
 * Opening it lists everyone in the owner's order, with WhatsApp and call buttons.
 */
export function MosqueStaffAccordion({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const members = getMosqueMembers(mosque)

  if (!members.length) {
    return (
      <View style={[styles.card, styles.header]}>
        <View style={[styles.face, styles.faceEmpty]}>
          <Ionicons name="people-outline" size={18} color={colors.textMuted} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={1}>
            {t('members.cardTitle')}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {t('members.none')}
          </Text>
        </View>
      </View>
    )
  }

  // Four people show as four faces' worth of space: two faces and a "+2" chip.
  const faces = members.length > MAX_FACES ? members.slice(0, MAX_FACES - 1) : members
  const extra = members.length - faces.length
  const count = members.length === 1 ? t('members.countOne') : t('members.count', { count: members.length })
  const reachable = members.some((member) => member.mobile?.trim())
  const summary = reachable ? `${count} · ${t('members.reach')}` : count

  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
    setOpen((prev) => !prev)
  }

  return (
    <View style={styles.card}>
      <Pressable
        onPress={(event) => {
          event.stopPropagation?.()
          toggle()
        }}
        style={({ pressed }) => [styles.header, pressed && styles.headerPressed]}
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={`${t('members.cardTitle')}, ${summary}`}>
        <View style={styles.faces}>
          {faces.map((member, index) => (
            <View key={`${member.kind}-${member.name}-${index}`} style={[styles.ring, index > 0 && styles.overlap]}>
              <StaffAvatar role={member.kind} person={member} size={AVATAR} />
            </View>
          ))}
          {extra > 0 ? (
            <View style={[styles.ring, styles.overlap]}>
              <View style={[styles.face, styles.faceMore]}>
                <Text style={styles.moreText}>+{extra}</Text>
              </View>
            </View>
          ) : null}
        </View>
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={1}>
            {t('members.cardTitle')}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {summary}
          </Text>
        </View>
        <View style={styles.chevron}>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textPrimary} />
        </View>
      </Pressable>
      {open ? (
        <View style={styles.list}>
          <MosqueStaffContactsRow mosque={mosque} bare />
        </View>
      ) : null}
    </View>
  )
}

// Colours match the prayer panel above it in MosqueTabCard.
const useStyles = makeStyles(({ mode, colors }) => {
  const dark = mode === 'dark'
  const panel = dark ? '#18213D' : '#F6F7F9'
  const line = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,31,46,0.08)'
  return {
    card: {
      backgroundColor: panel,
      borderWidth: 1,
      borderColor: line,
      borderRadius: 22,
      overflow: 'hidden',
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
    },
    headerPressed: { opacity: 0.75 },
    faces: { flexDirection: 'row', alignItems: 'center' },
    ring: {
      borderWidth: 2,
      borderColor: panel,
      borderRadius: (AVATAR + 4) / 2,
      backgroundColor: panel,
    },
    overlap: { marginStart: -10 },
    face: {
      width: AVATAR,
      height: AVATAR,
      borderRadius: AVATAR / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    faceEmpty: { backgroundColor: dark ? '#1E2745' : '#E9EDF2' },
    faceMore: { backgroundColor: dark ? '#2A3F4A' : '#E1E7ED' },
    moreText: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 13,
      color: colors.textPrimary,
    },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 15,
      color: colors.textPrimary,
      // Rows are not mirrored in Urdu and Arabic, so keep the text beside the faces.
      textAlign: 'left',
    },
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
    list: {
      borderTopWidth: 1,
      borderTopColor: line,
      paddingHorizontal: 12,
      paddingVertical: 4,
    },
  }
})
