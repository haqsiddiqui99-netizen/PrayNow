import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { radius } from '@/src/constants/theme'
import { useTheme } from '@/src/context/ThemeContext'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import {
  createMosqueManager,
  fetchAdminChanges,
  fetchAdminUsers,
  fetchAdminRequests,
  fetchManagerMosques,
  removeMosqueAdmin,
  reviewAdminChange,
  reviewAdminRequest,
  type AdminChange,
  type AdminRequest,
  type AdminUserRow,
} from '@/src/services/api'
import type { TranslationKey } from '@/src/i18n/translations'
import type { Mosque } from '@/src/types'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { useRouter } from 'expo-router'
import { isAppAdmin } from '@/src/utils/roles'

const ROLE_LABEL: Record<AdminRequest['roleAtMosque'], TranslationKey> = {
  imam: 'manage.roleImam',
  committee: 'manage.roleCommittee',
  muezzin: 'manage.roleMuezzin',
  other: 'manage.roleOther',
}

export default function ManagersScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { user } = useAuth()
  const { t, placeName, mosqueName } = useLanguage()
  const router = useRouter()
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [mosques, setMosques] = useState<Mosque[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [fullName, setFullName] = useState('')
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [selectedMosqueIds, setSelectedMosqueIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [requests, setRequests] = useState<AdminRequest[]>([])
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [deciding, setDeciding] = useState('')

  const [changes, setChanges] = useState<AdminChange[]>([])
  const [removing, setRemoving] = useState<{ userId: string; mosqueId: string } | null>(null)
  const [removeReason, setRemoveReason] = useState('')

  const load = useCallback(async () => {
    try {
      const [u, m, r, c] = await Promise.all([
        fetchAdminUsers(),
        fetchManagerMosques(),
        fetchAdminRequests('pending'),
        fetchAdminChanges('pending'),
      ])
      setUsers(u.filter((x) => x.role === 'mosque_manager'))
      setMosques(m)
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

  const toggleMosque = (id: string) => {
    setSelectedMosqueIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const create = async () => {
    const digits = mobile.replace(/\D/g, '')
    if (!fullName.trim() || digits.length < 10 || password.length < 6) {
      setError(t('owner.adminsRequired'))
      return
    }
    if (!selectedMosqueIds.length) {
      setError(t('owner.assignOne'))
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      await createMosqueManager({
        fullName: fullName.trim(),
        mobile: digits,
        password,
        mosqueIds: selectedMosqueIds,
      })
      setFullName('')
      setMobile('')
      setPassword('')
      setSelectedMosqueIds([])
      setShowForm(false)
      setMessage(t('owner.adminCreated'))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.createFail'))
    } finally {
      setSaving(false)
    }
  }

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

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.lead}>{t('owner.adminsLead')}</Text>

      <Text style={styles.heading}>{t('manage.requestsTitle')}</Text>
      {requests.length === 0 && !loading ? <Text style={styles.meta}>{t('manage.requestsNone')}</Text> : null}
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

      <Text style={styles.heading}>{t('role.changesTitle')}</Text>
      {changes.length === 0 && !loading ? <Text style={styles.meta}>{t('role.changesNone')}</Text> : null}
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

      <Pressable style={styles.add} onPress={() => setShowForm((v) => !v)}>
        <Text style={styles.addText}>{showForm ? t('admin.cancel') : t('owner.addAdmin')}</Text>
      </Pressable>

      {showForm ? (
        <View style={styles.form}>
          <Text style={styles.label}>{t('owner.fullName')}</Text>
          <TextInput style={styles.input} value={fullName} onChangeText={setFullName} />
          <Text style={styles.label}>{t('owner.mobileLogin')}</Text>
          <TextInput
            style={styles.input}
            value={mobile}
            onChangeText={setMobile}
            keyboardType="phone-pad"
            placeholder={t('owner.mobilePh')}
          />
          <Text style={styles.label}>{t('owner.password')}</Text>
          <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry />
          <Text style={styles.label}>{t('owner.assignMosque')}</Text>
          {mosques.map((m) => {
            const on = selectedMosqueIds.includes(m.id)
            return (
              <Pressable key={m.id} style={styles.checkRow} onPress={() => toggleMosque(m.id)}>
                <View style={[styles.check, on && styles.checkOn]} />
                <Text style={styles.checkLabel}>{mosqueName(m)}</Text>
              </Pressable>
            )
          })}
          <Pressable style={styles.save} disabled={saving} onPress={() => void create()}>
            <Text style={styles.saveText}>{saving ? t('owner.creating') : t('owner.createAdmin')}</Text>
          </Pressable>
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {message ? <Text style={styles.ok}>{message}</Text> : null}

      {loading ? <ActivityIndicator color={colors.primary} /> : null}

      {users.map((u) => (
        <View key={u.id} style={styles.card}>
          <Text style={styles.name}>{u.full_name}</Text>
          <Text style={styles.meta}>{t('owner.mobileIs', { mobile: u.mobile || '—' })}</Text>
          {u.assignments?.length ? (
            u.assignments.map((a) => {
              const confirming = removing?.userId === u.id && removing.mosqueId === a.mosque_id
              return (
                <View key={a.mosque_id}>
                  <View style={styles.assignRow}>
                    <Text style={[styles.meta, styles.assignName]} numberOfLines={1}>
                      {placeName(a.mosque_name)}
                    </Text>
                    {!confirming ? (
                      <Pressable
                        hitSlop={8}
                        onPress={() => {
                          setRemoving({ userId: u.id, mosqueId: a.mosque_id })
                          setRemoveReason('')
                        }}
                        accessibilityRole="button">
                        <Text style={styles.remove}>{t('owner.remove')}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  {confirming ? (
                    <>
                      <TextInput
                        style={[styles.input, styles.reason]}
                        value={removeReason}
                        onChangeText={setRemoveReason}
                        placeholder={t('owner.removeReasonPh')}
                      />
                      <View style={styles.decide}>
                        <Pressable style={styles.reject} onPress={() => setRemoving(null)}>
                          <Text style={styles.rejectText}>{t('admin.cancel')}</Text>
                        </Pressable>
                        <Pressable style={styles.removeBtn} onPress={() => void unassign(u, a)}>
                          <Text style={styles.saveText}>{t('owner.remove')}</Text>
                        </Pressable>
                      </View>
                    </>
                  ) : null}
                </View>
              )
            })
          ) : (
            <Text style={styles.meta}>{t('owner.mosquesIs', { list: t('owner.noneAssigned') })}</Text>
          )}
        </View>
      ))}
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 16, paddingBottom: 40 },
  lead: {fontSize: 13, color: colors.textSecondary, marginBottom: 12, lineHeight: 18 },
  add: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 12,
  },
  addText: {color: colors.surface2, fontWeight: '800' },
  form: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12,
  },
  label: {fontSize: 11, fontWeight: '700', color: colors.textMuted, marginBottom: 4, marginTop: 8 },
  input: {color: colors.textPrimary, borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surface0,
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  check: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface0,
  },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkLabel: {color: colors.textPrimary, flex: 1, fontSize: 13, fontWeight: '600' },
  save: {
    marginTop: 12,
    backgroundColor: colors.success,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveText: {color: colors.surface2, fontWeight: '800' },
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 8,
  },
  name: {color: colors.textPrimary, fontWeight: '800', fontSize: 15 },
  meta: {color: colors.textMuted, fontSize: 12, marginTop: 4 },
  heading: { color: colors.textPrimary, fontWeight: '800', fontSize: 16, marginBottom: 8 },
  note: { color: colors.textSecondary, fontSize: 13, marginTop: 6, fontStyle: 'italic' },
  call: { color: colors.primary, fontSize: 13, fontWeight: '800', marginTop: 8 },
  reason: { marginTop: 10 },
  decide: { flexDirection: 'row', gap: 10, marginTop: 10 },
  approve: { flex: 1, backgroundColor: colors.success, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  reject: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  rejectText: { color: colors.textPrimary, fontWeight: '800' },
  dim: { opacity: 0.6 },
  assignRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  assignName: { flex: 1 },
  remove: { color: colors.accent, fontSize: 12, fontWeight: '800', marginTop: 4 },
  removeBtn: { flex: 1, backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  error: {color: colors.accent, fontWeight: '600', marginBottom: 8 },
  ok: {color: colors.success, fontWeight: '700', marginBottom: 8 },
}))
