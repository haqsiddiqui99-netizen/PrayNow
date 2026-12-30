import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { AccessSwitches } from '@/src/components/AccessSwitches'
import { AdminRoleChips } from '@/src/components/AdminRolePicker'
import { whatsappUrl } from '@/src/components/StaffPerson'
import { paperColors } from '@/src/constants/theme'
import { useTheme } from '@/src/context/ThemeContext'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import {
  fetchAdminChanges,
  fetchAdminUsers,
  fetchAdminRequests,
  removeMosqueAdmin,
  reviewAdminChange,
  reviewAdminRequest,
  setMosqueAdminAccess,
  setUserPassword,
  type AdminChange,
  type AdminRequest,
  type AdminUserRow,
} from '@/src/services/api'
import type { TranslationKey } from '@/src/i18n/translations'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { adminLoginText, makePassword } from '@/src/utils/adminLogin'
import { PERMISSIONS, permissionLabel, permissionsAfter, withMain, type Permission } from '@/src/utils/adminAccess'
import { adminRoleLabel } from '@/src/utils/adminRoles'
import { pinOf, searchWords } from '@/src/utils/mosqueSearch'
import { isAppAdmin } from '@/src/utils/roles'

const ROLE_LABEL: Record<AdminRequest['roleAtMosque'], TranslationKey> = {
  imam: 'manage.roleImam',
  committee: 'manage.roleCommittee',
  muezzin: 'manage.roleMuezzin',
  other: 'manage.roleOther',
}

const PAGE = 30

function initials(name: string) {
  const parts = name.split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
}

export default function ManagersScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const { t, placeName, digits } = useLanguage()
  const router = useRouter()
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [openId, setOpenId] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const scroller = useRef<ScrollView>(null)
  const offsets = useRef({ requests: 0, changes: 0 })
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [requests, setRequests] = useState<AdminRequest[]>([])
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [deciding, setDeciding] = useState('')

  const [changes, setChanges] = useState<AdminChange[]>([])
  const [removing, setRemoving] = useState<{ userId: string; mosqueId: string } | null>(null)
  const [removeReason, setRemoveReason] = useState('')
  const [editingRole, setEditingRole] = useState('')
  /** Role and switches being edited; nothing changes for the person until Save. */
  const [draft, setDraft] = useState<{ role: string; permissions: Permission[]; isMain: boolean }>({ role: '', permissions: [], isMain: false })
  const [savingRole, setSavingRole] = useState(false)
  // New login for the open admin: asks first, then holds the password until the row is closed.
  const [login, setLogin] = useState<{ userId: string; password: string } | null>(null)
  const [savingLogin, setSavingLogin] = useState(false)

  const load = useCallback(async () => {
    try {
      const [u, r, c] = await Promise.all([
        fetchAdminUsers(),
        fetchAdminRequests('pending'),
        fetchAdminChanges('pending'),
      ])
      setUsers(u.filter((x) => x.role === 'mosque_manager'))
      setRequests(r)
      setChanges(c)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.loadFail'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useFocusEffect(
    useCallback(() => {
      if (!isAppAdmin(user)) {
        router.replace('/admin')
        return
      }
      setLoading(true)
      void load()
    }, [load, user, router]),
  )

  const shown = useMemo(() => {
    const words = searchWords(deferredQuery)
    if (!words.length) return users
    return users.filter((u) => {
      const places = (u.assignments ?? []).flatMap((a) => [
        a.mosque_name,
        placeName(a.mosque_name),
        a.area,
        a.city,
        a.city ? placeName(a.city) : '',
        a.address,
        pinOf(a.address),
        adminRoleLabel(a.role_at_mosque, t),
      ])
      const text = [u.full_name, u.mobile, ...places].filter(Boolean).join(' ').toLowerCase()
      return words.every((w) => text.includes(w))
    })
  }, [users, deferredQuery, placeName, t])

  const where = (a: AdminUserRow['assignments'][number]) => {
    const places = [placeName(a.area ?? ''), placeName(a.city ?? '')].filter((v, i, all) => v && all.indexOf(v) === i)
    return [places.join(', '), pinOf(a.address)].filter(Boolean).join(' · ')
  }

  const jumpTo = (section: 'requests' | 'changes') =>
    scroller.current?.scrollTo({ y: Math.max(0, offsets.current[section] - 12), animated: true })

  const stat = (label: string, value: number, onPress?: () => void) => (
    <Pressable
      style={({ pressed }) => [styles.stat, pressed && onPress ? styles.pressed : null]}
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.statValue, onPress ? styles.statAlert : null]}>{loading && !users.length ? '–' : digits(value)}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  )

  const decide = async (request: AdminRequest, decision: 'approve' | 'reject') => {
    setDeciding(request.id)
    setError('')
    setMessage('')
    try {
      await reviewAdminRequest(request.id, decision, reasons[request.id] ?? '')
      setMessage(
        t(decision === 'approve' ? 'manage.approved' : 'manage.rejectedOk', {
          name: request.contactName || request.user.name,
          mosque: placeName(request.mosque.name),
        }),
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.saveFail'))
    } finally {
      setDeciding('')
    }
  }

  const decideChange = async (change: AdminChange, decision: 'approve' | 'reject') => {
    setDeciding(change.id)
    setError('')
    setMessage('')
    try {
      await reviewAdminChange(change.id, decision, reasons[change.id] ?? '')
      setMessage(t(decision === 'approve' ? 'role.approvedOk' : 'role.rejectedOk', { name: change.user.name }))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.saveFail'))
    } finally {
      setDeciding('')
    }
  }

  const unassign = async (person: AdminUserRow, assignment: AdminUserRow['assignments'][number]) => {
    setError('')
    setMessage('')
    try {
      await removeMosqueAdmin(assignment.mosque_id, person.id, removeReason.trim())
      setRemoving(null)
      setRemoveReason('')
      setMessage(t('owner.removed', { name: person.full_name, mosque: placeName(assignment.mosque_name) }))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.saveFail'))
    }
  }

  const saveAccess = async (
    person: AdminUserRow,
    assignment: AdminUserRow['assignments'][number],
    body: Parameters<typeof setMosqueAdminAccess>[2],
  ) => {
    setError('')
    setMessage('')
    setSavingRole(true)
    try {
      await setMosqueAdminAccess(assignment.mosque_id, person.id, body)
      setEditingRole('')
      setMessage(t('access.saved', { name: person.full_name }))
      // Choosing a new main admin also changes the previous one.
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.saveFail'))
    } finally {
      setSavingRole(false)
    }
  }

  const resetLogin = async (person: AdminUserRow) => {
    setError('')
    setMessage('')
    setSavingLogin(true)
    try {
      const password = makePassword()
      await setUserPassword(person.id, password)
      // Ignore the result if another row was opened meanwhile.
      setLogin((prev) => (prev?.userId === person.id ? { userId: person.id, password } : prev))
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.saveFail'))
    } finally {
      setSavingLogin(false)
    }
  }

  const shareLogin = (person: AdminUserRow, password: string) => {
    const mobile = person.mobile ?? ''
    const text = adminLoginText(t, {
      intro: t('owner.adm.loginIntro', { name: person.full_name }),
      mosques: (person.assignments ?? []).map((a) => {
        const role = adminRoleLabel(a.role_at_mosque, t)
        return role ? `${placeName(a.mosque_name)} (${role})` : placeName(a.mosque_name)
      }),
      mobile,
      password,
    })
    void Linking.openURL(`${whatsappUrl(mobile)}?text=${encodeURIComponent(text)}`)
  }

  return (
    <ScrollView
      ref={scroller}
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <View style={styles.inner}>
      <View style={styles.top}>
        <Text style={styles.lead}>{t('owner.adminsLead')}</Text>
        <Pressable
          style={({ pressed }) => [styles.add, pressed && styles.pressed]}
          onPress={() => router.push('/admin/manager-add')}
          accessibilityRole="button">
          <Ionicons name="add" size={18} color={paper.onInk} />
          <Text style={styles.addText}>{t('owner.adm.pageAdd')}</Text>
        </Pressable>
      </View>

      <View style={styles.stats}>
        {stat(t('owner.adm.statAdmins'), users.length)}
        {stat(t('owner.adm.statRequests'), requests.length, requests.length ? () => jumpTo('requests') : undefined)}
        {stat(t('owner.adm.statChanges'), changes.length, changes.length ? () => jumpTo('changes') : undefined)}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {message ? <Text style={styles.ok}>{message}</Text> : null}

      {requests.length ? (
        <Text
          style={styles.heading}
          onLayout={(e) => {
            offsets.current.requests = e.nativeEvent.layout.y
          }}>
          {t('manage.requestsTitle')}
        </Text>
      ) : null}
      {requests.map((r) => (
        <View key={r.id} style={styles.card}>
          <Text style={styles.name}>{r.contactName || r.user.name || '—'}</Text>
          <Pressable onPress={() => void Linking.openURL(`tel:${r.contactMobile}`)} accessibilityRole="link">
            <Text style={styles.call}>{t('manage.callPerson', { mobile: r.contactMobile || '—' })}</Text>
          </Pressable>
          {r.user.mobile && r.user.mobile !== r.contactMobile ? (
            <Text style={styles.meta}>{t('manage.accountMobile', { mobile: r.user.mobile })}</Text>
          ) : null}
          <Text style={styles.meta}>
            {placeName(r.mosque.name)} · {t(ROLE_LABEL[r.roleAtMosque] ?? 'manage.roleOther')}
          </Text>
          {r.mosque.address ? <Text style={styles.meta}>{r.mosque.address}</Text> : null}
          {r.note ? <Text style={styles.note}>“{r.note}”</Text> : null}
          {r.mosque.phone ? (
            <Pressable onPress={() => void Linking.openURL(`tel:${r.mosque.phone}`)} accessibilityRole="link">
              <Text style={styles.call}>{t('manage.callMosque', { phone: r.mosque.phone })}</Text>
            </Pressable>
          ) : (
            <Text style={styles.meta}>{t('manage.noPhone')}</Text>
          )}
          <TextInput
            style={[styles.input, styles.reason]}
            value={reasons[r.id] ?? ''}
            onChangeText={(value) => setReasons((prev) => ({ ...prev, [r.id]: value }))}
            placeholder={t('manage.reasonPh')}
            placeholderTextColor={paper.faint}
          />
          <View style={styles.decide}>
            <Pressable
              style={[styles.reject, deciding === r.id && styles.dim]}
              disabled={deciding === r.id}
              onPress={() => void decide(r, 'reject')}>
              <Text style={styles.rejectText}>{t('manage.reject')}</Text>
            </Pressable>
            <Pressable
              style={[styles.approve, deciding === r.id && styles.dim]}
              disabled={deciding === r.id}
              onPress={() => void decide(r, 'approve')}>
              <Text style={styles.saveText}>{t('manage.approve')}</Text>
            </Pressable>
          </View>
        </View>
      ))}

      {changes.length ? (
        <Text
          style={styles.heading}
          onLayout={(e) => {
            offsets.current.changes = e.nativeEvent.layout.y
          }}>
          {t('role.changesTitle')}
        </Text>
      ) : null}
      {changes.map((c) => (
        <View key={c.id} style={styles.card}>
          <Text style={styles.name}>{c.user.name || '—'}</Text>
          <Text style={styles.meta}>
            {c.kind === 'step_down'
              ? t('role.kindStep', { mosque: placeName(c.mosque?.name ?? '') })
              : t('role.kindMobile', { old: c.oldMobile || '—', new: c.newMobile })}
          </Text>
          {c.kind === 'change_mobile' ? (
            <>
              <Pressable onPress={() => void Linking.openURL(`tel:${c.oldMobile}`)} accessibilityRole="link">
                <Text style={styles.call}>{t('role.callOld', { mobile: c.oldMobile || '—' })}</Text>
              </Pressable>
              <Pressable onPress={() => void Linking.openURL(`tel:${c.newMobile}`)} accessibilityRole="link">
                <Text style={styles.call}>{t('role.callNew', { mobile: c.newMobile })}</Text>
              </Pressable>
            </>
          ) : (
            <Pressable onPress={() => void Linking.openURL(`tel:${c.user.mobile}`)} accessibilityRole="link">
              <Text style={styles.call}>{t('manage.callPerson', { mobile: c.user.mobile || '—' })}</Text>
            </Pressable>
          )}
          {c.note ? <Text style={styles.note}>“{c.note}”</Text> : null}
          <TextInput
            style={[styles.input, styles.reason]}
            value={reasons[c.id] ?? ''}
            onChangeText={(value) => setReasons((prev) => ({ ...prev, [c.id]: value }))}
            placeholder={t('manage.reasonPh')}
            placeholderTextColor={paper.faint}
          />
          <View style={styles.decide}>
            <Pressable
              style={[styles.reject, deciding === c.id && styles.dim]}
              disabled={deciding === c.id}
              onPress={() => void decideChange(c, 'reject')}>
              <Text style={styles.rejectText}>{t('manage.reject')}</Text>
            </Pressable>
            <Pressable
              style={[styles.approve, deciding === c.id && styles.dim]}
              disabled={deciding === c.id}
              onPress={() => void decideChange(c, 'approve')}>
              <Text style={styles.saveText}>{t('manage.approve')}</Text>
            </Pressable>
          </View>
        </View>
      ))}

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={paper.faint} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={(value) => {
            setQuery(value)
            setLimit(PAGE)
          }}
          placeholder={t('owner.adm.searchAdmins')}
          placeholderTextColor={paper.faint}
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel={t('owner.adm.searchAdmins')}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('admin.cancel')}>
            <Ionicons name="close-circle" size={18} color={paper.faint} />
          </Pressable>
        ) : null}
      </View>

      {loading && !users.length ? <ActivityIndicator color={paper.ink} style={styles.spinner} /> : null}
      {!loading && !error && !shown.length ? (
        <Text style={styles.empty}>{t(users.length ? 'owner.adm.noMatch' : 'owner.adm.noAdmins')}</Text>
      ) : null}

      {shown.length ? (
        <View style={styles.list}>
          {shown.slice(0, limit).map((u, i) => {
            const open = openId === u.id
            const assigned = u.assignments ?? []
            const roles = assigned
              .map((a) => adminRoleLabel(a.role_at_mosque, t))
              .filter((v, n, all) => v && all.indexOf(v) === n)
              .join(', ')
            const chat = whatsappUrl(u.mobile ?? '')
            return (
              <View key={u.id} style={i > 0 && styles.rowBorder}>
                <Pressable
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => {
                    setOpenId(open ? '' : u.id)
                    setRemoving(null)
                    setEditingRole('')
                    setLogin(null)
                  }}
                  accessibilityRole="button"
                  aria-expanded={open}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>{initials(u.full_name)}</Text>
                  </View>
                  <View style={styles.grow}>
                    <Text style={styles.name} numberOfLines={1}>{u.full_name}</Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {roles ? `${roles} · ` : ''}
                      {u.mobile || '—'}
                      {u.is_active === false ? ` · ${t('owner.adm.deactivated')}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.pill, !assigned.length && styles.pillEmpty]}>
                    <Text style={styles.pillText} numberOfLines={1}>
                      {assigned.length === 0
                        ? t('owner.noneAssigned')
                        : assigned.length === 1
                          ? placeName(assigned[0].mosque_name)
                          : t('owner.adm.manyMosques', { count: assigned.length })}
                    </Text>
                  </View>
                  <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={paper.faint} />
                </Pressable>

                {open ? (
                  <View style={styles.detail}>
                    {assigned.map((a) => {
                      const role = adminRoleLabel(a.role_at_mosque, t)
                      const choosing = editingRole === a.mosque_id
                      const confirming = removing?.userId === u.id && removing.mosqueId === a.mosque_id
                      return (
                        <View key={a.mosque_id}>
                          <View style={styles.assignRow}>
                            <Ionicons name="business-outline" size={16} color={paper.muted} />
                            <View style={styles.grow}>
                              <Text style={styles.assignName} numberOfLines={2}>{placeName(a.mosque_name)}</Text>
                              {role || a.is_main || where(a) ? (
                                <Text style={styles.meta} numberOfLines={1}>
                                  {[a.is_main ? t('access.main') : '', role, where(a)].filter(Boolean).join(' · ')}
                                </Text>
                              ) : null}
                              {a.permissions ? (
                                <Text style={styles.meta}>
                                  {a.permissions.length === PERMISSIONS.length
                                    ? t('access.full')
                                    : a.permissions.map((p) => t(permissionLabel(p))).join(', ') || t('access.none')}
                                </Text>
                              ) : null}
                            </View>
                            {!confirming ? (
                              <Pressable
                                hitSlop={8}
                                onPress={() => {
                                  setDraft({
                                    role: a.role_at_mosque ?? '',
                                    permissions: a.permissions ?? [...PERMISSIONS],
                                    isMain: Boolean(a.is_main),
                                  })
                                  setEditingRole(choosing ? '' : a.mosque_id)
                                }}
                                accessibilityRole="button"
                                aria-expanded={choosing}>
                                <Text style={styles.actionText}>
                                  {t('access.edit')}
                                </Text>
                              </Pressable>
                            ) : null}
                            {!confirming ? (
                              <Pressable
                                hitSlop={8}
                                onPress={() => {
                                  setEditingRole('')
                                  setRemoving({ userId: u.id, mosqueId: a.mosque_id })
                                  setRemoveReason('')
                                }}
                                accessibilityRole="button">
                                <Text style={styles.remove}>{t('owner.remove')}</Text>
                              </Pressable>
                            ) : null}
                          </View>
                          {a.donations_asked_at && !choosing && !confirming ? (
                            <View style={[styles.login, styles.asked, savingRole && styles.dim]} pointerEvents={savingRole ? 'none' : 'auto'}>
                              <Text style={styles.loginText}>{t('access.askedFor', { name: u.full_name })}</Text>
                              <View style={styles.decide}>
                                <Pressable style={styles.reject} onPress={() => void saveAccess(u, a, { declineDonations: true })} accessibilityRole="button">
                                  <Text style={styles.rejectText}>{t('access.decline')}</Text>
                                </Pressable>
                                <Pressable
                                  style={styles.approve}
                                  onPress={() => void saveAccess(u, a, { permissions: [...(a.permissions ?? []), 'donations'] })}
                                  accessibilityRole="button">
                                  <Text style={styles.saveText}>{t('access.give')}</Text>
                                </Pressable>
                              </View>
                            </View>
                          ) : null}
                          {choosing && !confirming ? (
                            <View style={[styles.roles, savingRole && styles.dim]} pointerEvents={savingRole ? 'none' : 'auto'}>
                              <AdminRoleChips
                                value={draft.role}
                                onPick={(next) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    role: next,
                                    permissions: prev.isMain ? withMain(prev.permissions) : permissionsAfter(prev.role, next, prev.permissions),
                                  }))
                                }
                              />
                              <AccessSwitches
                                role={draft.role}
                                value={draft.permissions}
                                onChange={(permissions) => setDraft((prev) => ({ ...prev, permissions }))}
                                isMain={draft.isMain}
                                onMain={(isMain) => setDraft((prev) => ({ ...prev, isMain }))}
                              />
                              <View style={styles.decide}>
                                <Pressable style={styles.reject} onPress={() => setEditingRole('')} accessibilityRole="button">
                                  <Text style={styles.rejectText}>{t('admin.cancel')}</Text>
                                </Pressable>
                                <Pressable
                                  style={styles.approve}
                                  onPress={() => void saveAccess(u, a, { ...draft, role: draft.role || undefined })}
                                  accessibilityRole="button">
                                  <Text style={styles.saveText}>{t('admin.save')}</Text>
                                </Pressable>
                              </View>
                            </View>
                          ) : null}
                          {confirming ? (
                            <>
                              <TextInput
                                style={[styles.input, styles.reason]}
                                value={removeReason}
                                onChangeText={setRemoveReason}
                                placeholder={t('owner.removeReasonPh')}
                                placeholderTextColor={paper.faint}
                              />
                              <View style={styles.decide}>
                                <Pressable style={styles.reject} onPress={() => setRemoving(null)}>
                                  <Text style={styles.rejectText}>{t('admin.cancel')}</Text>
                                </Pressable>
                                <Pressable style={styles.removeBtn} onPress={() => void unassign(u, a)}>
                                  <Text style={styles.removeBtnText}>{t('owner.remove')}</Text>
                                </Pressable>
                              </View>
                            </>
                          ) : null}
                        </View>
                      )
                    })}
                    <View style={styles.actions}>
                      {u.mobile ? (
                        <Pressable style={styles.action} onPress={() => void Linking.openURL(`tel:${u.mobile}`)} accessibilityRole="button">
                          <Ionicons name="call-outline" size={16} color={paper.ink} />
                          <Text style={styles.actionText}>{t('owner.adm.callBtn')}</Text>
                        </Pressable>
                      ) : null}
                      {chat ? (
                        <Pressable style={styles.action} onPress={() => void Linking.openURL(chat)} accessibilityRole="button">
                          <Ionicons name="logo-whatsapp" size={16} color={paper.ink} />
                          <Text style={styles.actionText}>{t('owner.adm.whatsapp')}</Text>
                        </Pressable>
                      ) : null}
                      {chat && u.is_active !== false && login?.userId !== u.id ? (
                        <Pressable
                          style={[styles.action, savingLogin && styles.dim]}
                          disabled={savingLogin}
                          onPress={() => setLogin({ userId: u.id, password: '' })}
                          accessibilityRole="button">
                          <Ionicons name="key-outline" size={16} color={paper.ink} />
                          <Text style={styles.actionText}>{t('owner.adm.newLogin')}</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        style={styles.action}
                        onPress={() => router.push({ pathname: '/admin/user/[id]', params: { id: u.id } })}
                        accessibilityRole="button">
                        <Ionicons name="person-outline" size={16} color={paper.ink} />
                        <Text style={styles.actionText}>{t('owner.adm.profile')}</Text>
                      </Pressable>
                    </View>
                    {login?.userId === u.id ? (
                      <View style={styles.login}>
                        <Text style={styles.loginText}>
                          {t(login.password ? 'owner.adm.newLoginReady' : 'owner.adm.newLoginAsk', { name: u.full_name })}
                        </Text>
                        {login.password ? (
                          <>
                            <Text style={styles.loginPassword} selectable>{login.password}</Text>
                            <Pressable
                              style={({ pressed }) => [styles.share, pressed && styles.pressed]}
                              onPress={() => shareLogin(u, login.password)}
                              accessibilityRole="button">
                              <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                              <Text style={styles.removeBtnText}>{t('owner.adm.shareLogin')}</Text>
                            </Pressable>
                          </>
                        ) : (
                          <View style={styles.decide}>
                            <Pressable style={styles.reject} disabled={savingLogin} onPress={() => setLogin(null)} accessibilityRole="button">
                              <Text style={styles.rejectText}>{t('admin.cancel')}</Text>
                            </Pressable>
                            <Pressable
                              style={[styles.approve, savingLogin && styles.dim]}
                              disabled={savingLogin}
                              onPress={() => void resetLogin(u)}
                              accessibilityRole="button">
                              <Text style={styles.saveText}>{t('owner.adm.newLoginSet')}</Text>
                            </Pressable>
                          </View>
                        )}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            )
          })}
          {shown.length > limit ? (
            <Pressable style={[styles.more, styles.rowBorder]} onPress={() => setLimit((n) => n + PAGE)} accessibilityRole="button">
              <Text style={styles.actionText}>{`${t('owner.showMore')} (${digits(shown.length - limit)})`}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      </View>
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const danger = dark ? '#FF9A8F' : '#B3261E'
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 48 },
    inner: { width: '100%', maxWidth: 880, alignSelf: 'center' },
    top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 14 },
    lead: { ...med, flexGrow: 1, flexShrink: 1, flexBasis: 280, fontSize: 13, color: paper.muted, lineHeight: 19, marginHorizontal: 4 },
    add: { flexGrow: 0, flexDirection: 'row', gap: 6, backgroundColor: paper.ink, borderRadius: 14, height: 46, paddingLeft: 14, paddingRight: 18, alignItems: 'center', justifyContent: 'center' },
    addText: { ...bold, fontSize: 14, color: paper.onInk },
    stats: { flexDirection: 'row', gap: 10, marginBottom: 14 },
    stat: { flex: 1, minWidth: 0, backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14 },
    statValue: { fontFamily: 'Newsreader_600SemiBold', fontSize: 30, color: paper.ink },
    statAlert: { color: dark ? '#F3C26B' : '#9A5B00' },
    statLabel: { ...med, fontSize: 12.5, color: paper.muted, marginTop: 2 },
    heading: { ...bold, color: paper.ink, fontSize: 16, marginTop: 4, marginBottom: 8, marginHorizontal: 4 },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 16, paddingHorizontal: 14, marginTop: 4, marginBottom: 10 },
    searchInput: { ...med, flex: 1, minWidth: 0, paddingVertical: 12, fontSize: 14, color: paper.ink, outlineStyle: 'none' } as never,
    spinner: { marginVertical: 20 },
    empty: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, textAlign: 'center', paddingVertical: 28, paddingHorizontal: 16 },
    list: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    pressed: { opacity: 0.7 },
    grow: { flex: 1, minWidth: 0 },
    avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: dark ? '#1C4038' : '#DCEAE5', alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...bold, fontSize: 14, color: dark ? '#A6E3D3' : '#0B5A4A' },
    pill: { maxWidth: '45%', backgroundColor: dark ? '#3D3522' : '#EFE9DA', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
    pillEmpty: { backgroundColor: paper.chip },
    pillText: { ...bold, fontSize: 12.5, color: paper.ink },
    detail: { paddingHorizontal: 14, paddingBottom: 14 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    action: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: paper.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
    actionText: { ...bold, fontSize: 13, color: paper.ink },
    login: { backgroundColor: paper.page, borderRadius: 14, padding: 14, marginTop: 12 },
    loginText: { ...med, fontSize: 13.5, lineHeight: 20, color: paper.ink },
    loginPassword: { ...bold, fontSize: 20, letterSpacing: 1, color: paper.ink, marginTop: 8 },
    share: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#0E6B35', borderRadius: 14, paddingVertical: 12, marginTop: 10 },
    more: { alignItems: 'center', paddingVertical: 14 },
    card: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 16, marginBottom: 10 },
    name: { ...bold, color: paper.ink, fontSize: 15 },
    meta: { ...med, color: paper.muted, fontSize: 12.5, marginTop: 2 },
    note: { ...med, color: paper.muted, fontSize: 13, marginTop: 6, fontStyle: 'italic' },
    call: { ...bold, color: paper.ink, fontSize: 13, marginTop: 8, textDecorationLine: 'underline' },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.page, borderWidth: 1, borderColor: paper.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 },
    reason: { marginTop: 10 },
    decide: { flexDirection: 'row', gap: 10, marginTop: 10 },
    approve: { flex: 1, backgroundColor: paper.ink, borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
    saveText: { ...bold, color: paper.onInk },
    reject: { flex: 1, borderWidth: 1, borderColor: paper.line, borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
    rejectText: { ...bold, color: paper.ink },
    dim: { opacity: 0.6 },
    roles: { paddingBottom: 12 },
    asked: { marginTop: 4, marginBottom: 10 },
    assignRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: paper.line },
    assignName: { ...med, fontSize: 14, color: paper.ink },
    remove: { ...bold, color: danger, fontSize: 13 },
    removeBtn: { flex: 1, backgroundColor: '#B3261E', borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
    removeBtnText: { ...bold, color: '#FFFFFF' },
    error: { ...bold, color: danger, marginBottom: 10, marginHorizontal: 4 },
    ok: { ...bold, color: dark ? '#6EE7A0' : '#0E6B35', marginBottom: 10, marginHorizontal: 4 },
  }
})
