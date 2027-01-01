import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { userInitials } from '@/src/components/UserMenu.utils'
import { HEADER_BUTTON_HEIGHT } from '@/src/constants/layout'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useInbox } from '@/src/context/InboxContext'
import { useEventWhen } from '@/src/hooks/useMosqueEvents'
import { confirmAction } from '@/src/utils/confirm'
import { updateMyName, type AppNotification } from '@/src/services/api'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'

export { userInitials } from '@/src/components/UserMenu.utils'

const MENU_TOP = 96
/** Room for the profile, the Notifications row, "mark all read" and Sign out around the list. */
const MENU_REST = 230
/** iOS can't show the message window until the menu has finished closing. */
const IOS_CLOSE_MS = 400

/**
 * Header account control: name, notifications (a list that opens inside the menu), sign in and sign out. Appearance, language,
 * changing the password and deleting the account are on the More page.
 */
export function UserMenu() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { user, isGuest, logout, adoptSession } = useAuth()
  const { t, digits } = useLanguage()
  const { unreadCount, notifications, loading, reload, markAllRead, remove, clearAll, openNotification } = useInbox()
  const when = useEventWhen()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const listHeight = Math.max(140, Math.min(380, height - MENU_TOP - MENU_REST - insets.bottom))
  const unread = user ? unreadCount : 0
  const [open, setOpen] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [nameError, setNameError] = useState('')
  const [listError, setListError] = useState(false)

  const close = () => {
    setOpen(false)
    setListOpen(false)
    setListError(false)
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
    if (!listOpen) void reload()
    setListOpen(!listOpen)
  }

  const onRemove = async (id: string) => setListError(!(await remove(id)))
  const onClear = async () => {
    if (await confirmAction(t('inbox.clearAll'), t('inbox.clearAsk'), t('inbox.clearAll'), t('admin.cancel'))) setListError(!(await clearAll()))
  }

  /** The message opens in its own window, as it does from a pop-up. */
  const onMessage = (item: AppNotification) => {
    close()
    if (Platform.OS === 'ios') setTimeout(() => openNotification(item), IOS_CLOSE_MS)
    else openNotification(item)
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
          <Pressable style={[styles.panel, listOpen && styles.panelWide]} onPress={(event) => event.stopPropagation()}>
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
              accessibilityState={{ expanded: listOpen }}
              accessibilityLabel={unread > 0 ? `${t('more.notifications')}, ${t('inbox.unread', { count: unread })}` : t('more.notifications')}>
              <Ionicons name="notifications-outline" size={18} color={paper.ink} />
              <Text style={styles.menuText}>{t('more.notifications')}</Text>
              {unread > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unread > 99 ? `${digits(99)}+` : digits(unread)}</Text>
                </View>
              ) : null}
              <Ionicons name={listOpen ? 'chevron-up' : 'chevron-down'} size={16} color={paper.muted} />
            </Pressable>

            {listOpen ? (
              <View style={styles.listBox}>
                {user && notifications.length ? (
                  <View style={styles.listActions}>
                    {unread > 0 ? (
                      <Pressable onPress={() => void markAllRead()} accessibilityRole="button" style={({ pressed }) => [styles.listAction, pressed && styles.rowPressed]}>
                        <Text style={styles.listActionText}>{t('inbox.markAll')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable onPress={() => void onClear()} accessibilityRole="button" style={({ pressed }) => [styles.listAction, styles.listActionEnd, pressed && styles.rowPressed]}>
                      <Ionicons name="trash-outline" size={14} color={paper.ink} />
                      <Text style={styles.listActionText}>{t('inbox.clearAll')}</Text>
                    </Pressable>
                  </View>
                ) : null}
                {listError ? <Text style={styles.listError}>{t('ann.fail')}</Text> : null}
                {user && notifications.length ? (
                  <ScrollView style={{ maxHeight: listHeight }} nestedScrollEnabled>
                    {notifications.map((item, index) => (
                      <View key={item.id} style={[styles.messageRow, index > 0 && styles.messageLine]}>
                        <Pressable
                          onPress={() => onMessage(item)}
                          accessibilityRole="button"
                          style={({ pressed }) => [styles.message, pressed && styles.rowPressed]}>
                          <View style={[styles.messageDot, item.read && styles.messageDotRead]} />
                          <View style={styles.messageText}>
                            <Text style={[styles.messageTitle, item.read && styles.messageTitleRead]} numberOfLines={2}>
                              {item.announcement ? t(item.read || !item.voiceNotePath ? 'ann.title' : 'ann.missed') : item.title}
                            </Text>
                            {item.body && !item.announcement && !(item.voiceNotePath && item.body === 'Voice note') ? (
                              <Text style={styles.messageSub} numberOfLines={1}>
                                {item.body.replace(/\s*\n\s*/g, ' · ')}
                              </Text>
                            ) : null}
                            <Text style={styles.messageMeta} numberOfLines={1}>
                              {[when(new Date(item.createdAt)), item.mosqueName].filter(Boolean).join(' · ')}
                            </Text>
                          </View>
                        </Pressable>
                        <Pressable
                          onPress={() => void onRemove(item.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('ann.remove')}, ${item.announcement ? t('ann.title') : item.title}`}
                          style={({ pressed }) => [styles.messageDelete, pressed && styles.rowPressed]}>
                          <Ionicons name="trash-outline" size={17} color={paper.muted} />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                ) : user && loading ? (
                  <ActivityIndicator color={paper.ink} style={styles.listLoading} />
                ) : (
                  <Text style={styles.listEmpty}>{t(user ? 'inbox.empty' : 'inbox.signInTitle')}</Text>
                )}
              </View>
            ) : null}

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
    paddingTop: MENU_TOP,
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
  panelWide: { width: 330 },
  listBox: { borderBottomWidth: 1, borderBottomColor: paper.line },
  listActions: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: 1, borderBottomColor: paper.line },
  listAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14 },
  listActionEnd: { marginLeft: 'auto' },
  listError: { paddingHorizontal: 14, paddingTop: 10, fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, lineHeight: 17, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
  listActionText: { fontFamily: 'Figtree_700Bold', fontSize: 12, color: paper.ink },
  messageRow: { flexDirection: 'row' },
  message: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 11, paddingLeft: 14, paddingRight: 4 },
  messageDelete: { width: 46, alignItems: 'center', justifyContent: 'center' },
  messageLine: { borderTopWidth: 1, borderTopColor: paper.line },
  messageDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5, backgroundColor: '#D93A2B' },
  messageDotRead: { backgroundColor: 'transparent' },
  messageText: { flex: 1, minWidth: 0, gap: 2 },
  messageTitle: { fontFamily: 'Figtree_700Bold', fontSize: 13.5, lineHeight: 18, color: paper.ink },
  messageTitleRead: { fontFamily: 'Figtree_600SemiBold' },
  messageSub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.ink },
  messageMeta: { fontFamily: 'Figtree_500Medium', fontSize: 11.5, lineHeight: 15, color: paper.muted },
  listLoading: { marginVertical: 22 },
  listEmpty: { padding: 16, fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: paper.muted },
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
