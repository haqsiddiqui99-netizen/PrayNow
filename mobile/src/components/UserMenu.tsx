import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Modal, Pressable, Text, TextInput, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { userInitials } from '@/src/components/UserMenu.utils'
import { HEADER_BUTTON_HEIGHT } from '@/src/constants/layout'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useInbox } from '@/src/context/InboxContext'
import { updateMyName } from '@/src/services/api'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'

export { userInitials } from '@/src/components/UserMenu.utils'

/**
 * Header account control: name, notifications, sign in and sign out. Appearance, language,
 * changing the password and deleting the account are on the More page.
 */
export function UserMenu() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { user, isGuest, logout, adoptSession } = useAuth()
  const { t, digits } = useLanguage()
  const { unreadCount } = useInbox()
  const unread = user ? unreadCount : 0
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [nameError, setNameError] = useState('')

  const close = () => {
    setOpen(false)
    setNameDraft(null)
    setNameError('')
  }

  const onSaveName = async () => {
    const name = (nameDraft ?? '').trim()
    if (name.length < 2) {
      setNameError(t('manage.needName'))
      return
    }
    setBusy(true)
    setNameError('')
    try {
      const session = await updateMyName(name)
      await adoptSession(session.token, session.user)
      setNameDraft(null)
    } catch (err) {
      setNameError(err instanceof Error ? err.message : t('userMenu.nameFailed'))
    } finally {
      setBusy(false)
    }
  }

  const onLogout = async () => {
    close()
    await logout()
    router.replace('/login')
  }

  const onNotifications = () => {
    close()
    router.push('/notifications')
  }

  const onSignIn = () => {
    close()
    router.replace('/login')
  }

  return (
    <>
      <Pressable
        style={({ pressed }) => [styles.trigger, (open || pressed) && styles.triggerOpen]}
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={unread > 0 ? `${t('userMenu.account')}, ${t('inbox.unread', { count: unread })}` : t('userMenu.account')}>
        {user ? (
          <Text style={styles.triggerInitials}>{userInitials(user.name, user.email)}</Text>
        ) : (
          <Ionicons name="person" size={17} color={paper.onAccent} />
        )}
        {unread > 0 ? <View style={styles.dot} /> : null}
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close}>
          <Pressable style={styles.panel} onPress={(event) => event.stopPropagation()}>
            <View style={styles.profile}>
              <View style={styles.avatar}>
                {user ? (
                  <Text style={styles.avatarText}>{userInitials(user.name, user.email)}</Text>
                ) : (
                  <Ionicons name="person" size={17} color={paper.ink} />
                )}
              </View>
              <View style={styles.profileText}>
                <Text style={styles.name} numberOfLines={1}>
                  {user
                    ? user.name
                    : isGuest
                      ? t('userMenu.guestTitle')
                      : t('userMenu.welcome')}
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {user
                    ? user.mobile || user.email
                    : isGuest
                      ? t('userMenu.guestSub')
                      : t('userMenu.welcomeSub')}
                </Text>
              </View>
              {user && nameDraft === null ? (
                <Pressable
                  onPress={() => {
                    setNameDraft(user.name)
                    setNameError('')
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('userMenu.editName')}>
                  <Ionicons name="pencil" size={16} color={paper.muted} />
                </Pressable>
              ) : null}
            </View>

            {user && nameDraft !== null ? (
              <View style={styles.deleteBox}>
                <Text style={styles.deleteHint}>{t('userMenu.editName')}</Text>
                <TextInput
                  value={nameDraft}
                  onChangeText={setNameDraft}
                  autoCapitalize="words"
                  autoComplete="name"
                  maxLength={120}
                  placeholder={t('manage.namePh')}
                  placeholderTextColor={paper.muted}
                  style={styles.deleteInput}
                  editable={!busy}
                  onSubmitEditing={() => void onSaveName()}
                  returnKeyType="done"
                />
                {nameError ? <Text style={styles.deleteError}>{nameError}</Text> : null}
                <Pressable
                  style={({ pressed }) => [styles.authBtn, pressed && styles.rowPressed]}
                  onPress={() => void onSaveName()}
                  disabled={busy}
                  accessibilityRole="button">
                  <Text style={styles.authText}>{busy ? t('userMenu.saving') : t('userMenu.saveName')}</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.authBtn, pressed && styles.rowPressed]}
                  onPress={() => setNameDraft(null)}
                  accessibilityRole="button">
                  <Text style={styles.authText}>{t('userMenu.deleteCancel')}</Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable
              style={({ pressed }) => [styles.menuRow, nameDraft !== null && styles.menuRowTop, pressed && styles.rowPressed]}
              onPress={onNotifications}
              accessibilityRole="button"
              accessibilityLabel={unread > 0 ? `${t('more.notifications')}, ${t('inbox.unread', { count: unread })}` : t('more.notifications')}>
              <Ionicons name="notifications-outline" size={18} color={paper.ink} />
              <Text style={styles.menuText}>{t('more.notifications')}</Text>
              {unread > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unread > 99 ? `${digits(99)}+` : digits(unread)}</Text>
                </View>
              ) : null}
              <Ionicons name="chevron-forward" size={16} color={paper.muted} />
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.authBtn, pressed && styles.rowPressed]}
              onPress={user ? () => void onLogout() : onSignIn}
              accessibilityRole="button">
              <Text style={[styles.authText, user && styles.authTextDanger]}>
                {user ? t('userMenu.signOut') : t('userMenu.signIn')}
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
  trigger: {
    flexShrink: 0,
    width: HEADER_BUTTON_HEIGHT,
    height: HEADER_BUTTON_HEIGHT,
    borderRadius: HEADER_BUTTON_HEIGHT / 2,
    backgroundColor: paper.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  triggerOpen: { opacity: 0.8 },
  dot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: paper.page,
    backgroundColor: '#D93A2B',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: paper.line,
  },
  menuRowTop: { borderTopWidth: 1, borderTopColor: paper.line },
  menuText: { flex: 1, minWidth: 0, fontFamily: 'Figtree_600SemiBold', fontSize: 14, color: paper.ink },
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#D93A2B',
  },
  badgeText: { fontFamily: 'Figtree_700Bold', fontSize: 11, color: '#FFFFFF' },
  triggerInitials: { fontFamily: 'Figtree_700Bold', fontSize: 13.5, color: paper.onAccent },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.35)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 96,
    paddingRight: 16,
  },
  panel: {
    width: 268,
    maxWidth: '92%',
    backgroundColor: paper.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: paper.line,
    overflow: 'hidden',
  },
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: paper.line,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: paper.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.onInk },
  profileText: { flex: 1, minWidth: 0 },
  name: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink },
  subtitle: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted, marginTop: 2 },
  rowPressed: { backgroundColor: paper.chip },
  authBtn: { paddingVertical: 13, alignItems: 'center' },
  authText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
  authTextDanger: { color: '#B3261E' },
  deleteBox: { paddingHorizontal: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: paper.line },
  deleteHint: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted, lineHeight: 17 },
  deleteInput: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: paper.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: 'Figtree_500Medium',
    fontSize: 14,
    color: paper.ink,
  },
  deleteError: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: '#B3261E', marginTop: 8 },
  }
})
