import { useState } from 'react'
import { LayoutAnimation, Platform, Text, UIManager, View } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { PanelRow, PanelRowIcon } from '@/src/components/PanelRow'
import { MosqueStaffContactsRow } from '@/src/components/MosqueStaffContactsRow'
import { StaffAvatar } from '@/src/components/StaffPerson'
import { getMosqueMembers } from '@/src/utils/members'

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true)
}

const AVATAR = 38
const MAX_FACES = 3

/**
 * "Imam & members" row in the prayer box, closed by default: the members' initials and how many there are.
 * Opening it lists everyone in the owner's order, with WhatsApp and call buttons.
 */
export function MosqueStaffAccordion({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const members = getMosqueMembers(mosque)

  if (!members.length) {
    return <PanelRow leading={<PanelRowIcon name="people-outline" />} title={t('members.cardTitle')} sub={t('members.none')} />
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
    <PanelRow
      title={t('members.cardTitle')}
      sub={summary}
      open={open}
      onToggle={toggle}
      leading={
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
      }>
      <MosqueStaffContactsRow mosque={mosque} bare />
    </PanelRow>
  )
}

// The ring matches the prayer box in MosqueTabCard, so overlapping faces look cut out.
const useStyles = makeStyles(({ mode, colors }) => {
  const dark = mode === 'dark'
  const panel = dark ? '#141B33' : '#F4F5F7'
  return {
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
    faceMore: { backgroundColor: dark ? '#2A3F4A' : '#E1E7ED' },
    moreText: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 13,
      color: colors.textPrimary,
    },
  }
})
