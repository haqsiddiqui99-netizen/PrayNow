import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { AccessSwitches } from '@/src/components/AccessSwitches'
import { AdminRoleField } from '@/src/components/AdminRolePicker'
import { whatsappUrl } from '@/src/components/StaffPerson'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { addTeamMember, askForDonations, fetchTeam, removeTeamMember, updateTeamMember, type TeamMember } from '@/src/services/mosqueTeam'
import type { Mosque } from '@/src/types'
import { permissionLabel, permissionsAfter, type Permission } from '@/src/utils/adminAccess'
import { adminLoginText, makePassword } from '@/src/utils/adminLogin'
import { adminRoleLabel } from '@/src/utils/adminRoles'

type Draft = { role: string; permissions: Permission[] }
type Added = { name: string; mobile: string; role: string; password: string; existing: boolean }

const NOBODY: Draft = { role: '', permissions: [] }

/** Main admin panel in My mosque: who helps run the mosque, and what each of them can do. */
export function MosqueTeamManager({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const { t, mosqueName } = useLanguage()
  const [team, setTeam] = useState<TeamMember[] | null>(null)
  const [failed, setFailed] = useState(false)
  /** A member's id, 'new', or '' when everything is closed. */
  const [open, setOpen] = useState('')
  const [draft, setDraft] = useState<Draft>(NOBODY)
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [added, setAdded] = useState<Added | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setFailed(false)
    try {
      setTeam(await fetchTeam(mosque.id))
    } catch {
      setFailed(true)
    }
  }, [mosque.id])

  useEffect(() => {
    void load()
  }, [load])

  const show = (id: string, next: Draft = NOBODY) => {
    setOpen(id)
    setDraft(next)
    setSure(false)
    setError('')
    setName('')
    setMobile('')
    if (id) setAdded(null)
  }

  const run = async (work: () => Promise<TeamMember[]>, close = true) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setTeam(await work())
      if (close) show('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.saveFail'))
    } finally {
      setBusy(false)
    }
  }

  const add = () => {
    if (!name.trim()) return setError(t('owner.adm.nameNeeded'))
    if (mobile.replace(/\D/g, '').length < 10) return setError(t('owner.adm.mobileBad'))
    if (!draft.role) return setError(t('owner.adm.roleNeeded'))
    const person = { name: name.trim(), mobile: mobile.replace(/\D/g, '').slice(-10), role: draft.role, password: makePassword() }
    void run(async () => {
      const result = await addTeamMember(mosque.id, {
        fullName: person.name,
        mobile: person.mobile,
        role: person.role,
        password: person.password,
        permissions: draft.permissions,
      })
      setAdded({ ...person, existing: result.existingAccount })
      return result.team
    })
  }

  const share = (person: Added) => {
    const text = adminLoginText(t, {
      intro: t('owner.adm.shareIntro', { name: person.name }),
      mosques: [mosqueName(mosque)],
      role: adminRoleLabel(person.role, t),
      mobile: person.mobile,
      password: person.password,
    })
    void Linking.openURL(`${whatsappUrl(person.mobile)}?text=${encodeURIComponent(text)}`)
  }

  /** Donations stays as it was: only the app owner changes it. */
  const pickRole = (role: string, keep: Permission[] = []) =>
    setDraft((prev) => ({
      role,
      permissions: [
        ...permissionsAfter(prev.role, role, prev.permissions).filter((p) => p !== 'donations'),
        ...(keep.includes('donations') ? (['donations'] as const) : []),
      ],
    }))

  return (
    <View>
      <Text style={styles.title}>{t('team.title')}</Text>
      <Text style={styles.sub}>{t('team.sub')}</Text>

      {failed ? (
        <Pressable onPress={() => void load()} accessibilityRole="button" style={styles.plain}>
          <Text style={styles.link}>{t('common.retry')}</Text>
        </Pressable>
      ) : !team ? (
        <ActivityIndicator color={paper.ink} style={styles.loader} />
      ) : (
        team.map((person) => {
          const me = person.id === String(user?.id ?? '')
          const locked = me || person.isMain
          const isOpen = open === person.id
          const role = adminRoleLabel(person.role, t)
          return (
            <View key={person.id} style={styles.person}>
              <Pressable
                style={styles.row}
                onPress={() => show(isOpen ? '' : person.id, { role: person.role, permissions: person.permissions })}
                accessibilityRole="button"
                aria-expanded={isOpen}>
                <View style={styles.grow}>
                  <Text style={styles.name}>{me ? `${person.name} (${t('team.you')})` : person.name}</Text>
                  <Text style={styles.meta}>
                    {[person.isMain ? t('access.main') : '', role].filter(Boolean).join(' · ') || person.mobile}
                  </Text>
                  <Text style={styles.meta}>{person.permissions.map((p) => t(permissionLabel(p))).join(', ')}</Text>
                </View>
                <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={paper.faint} />
              </Pressable>
              {isOpen && locked ? (
                <>
                  <Text style={styles.hint}>{t('team.ownAccess')}</Text>
                  {person.permissions.includes('donations') ? null : person.donationsAsked ? (
                    <Text style={styles.hint}>{t('access.asked')}</Text>
                  ) : (
                    <Pressable style={styles.outline} disabled={busy} onPress={() => void run(() => askForDonations(mosque.id, person.id), false)} accessibilityRole="button">
                      <Text style={styles.outlineText}>{t('team.askDonations')}</Text>
                    </Pressable>
                  )}
                </>
              ) : null}
              {isOpen && !locked ? (
                <>
                  <AdminRoleField value={draft.role} onPick={(next) => pickRole(next, person.permissions)} />
                  <AccessSwitches
                    role={draft.role}
                    value={draft.permissions}
                    onChange={(permissions) => setDraft((prev) => ({ ...prev, permissions }))}
                    askDonations={{ asked: person.donationsAsked, onAsk: () => void run(() => askForDonations(mosque.id, person.id), false) }}
                  />
                  <Pressable
                    style={[styles.button, busy && styles.dim]}
                    disabled={busy}
                    onPress={() => (draft.role ? void run(() => updateTeamMember(mosque.id, person.id, draft)) : setError(t('owner.adm.roleNeeded')))}
                    accessibilityRole="button">
                    <Text style={styles.buttonText}>{t('admin.save')}</Text>
                  </Pressable>
                  <Pressable
                    style={styles.plain}
                    disabled={busy}
                    onPress={() => (sure ? void run(() => removeTeamMember(mosque.id, person.id)) : setSure(true))}
                    accessibilityRole="button">
                    <Text style={styles.danger}>{sure ? t('team.removeSure', { name: person.name }) : t('owner.remove')}</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          )
        })
      )}

      {added ? (
        <View style={styles.added}>
          <Text style={styles.name}>{t(added.existing ? 'team.addedExisting' : 'team.added', { name: added.name })}</Text>
          {added.existing ? null : (
            <>
              <Text style={styles.password} selectable>{added.password}</Text>
              <Pressable style={[styles.button, styles.whatsapp]} onPress={() => share(added)} accessibilityRole="button">
                <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                <Text style={[styles.buttonText, styles.white]}>{t('owner.adm.shareLogin')}</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : null}

      {open === 'new' ? (
        <View style={styles.person}>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder={t('owner.fullName')}
            accessibilityLabel={t('owner.fullName')}
            placeholderTextColor={paper.faint}
            autoComplete="off"
            maxLength={120}
          />
          <TextInput
            style={styles.input}
            value={mobile}
            onChangeText={(value) => setMobile(value.replace(/[^\d+\s]/g, ''))}
            placeholder={t('owner.mobileLogin')}
            accessibilityLabel={t('owner.mobileLogin')}
            placeholderTextColor={paper.faint}
            keyboardType="phone-pad"
            autoComplete="off"
            maxLength={16}
          />
          <AdminRoleField value={draft.role} onPick={(role) => pickRole(role)} />
          {draft.role ? (
            <AccessSwitches
              role={draft.role}
              value={draft.permissions}
              onChange={(permissions) => setDraft((prev) => ({ ...prev, permissions }))}
              askDonations={{ asked: false }}
            />
          ) : null}
          <Text style={styles.hint}>{t('team.addHint')}</Text>
          <Pressable style={[styles.button, busy && styles.dim]} disabled={busy} onPress={add} accessibilityRole="button">
            <Text style={styles.buttonText}>{t('team.add')}</Text>
          </Pressable>
          <Pressable style={styles.plain} onPress={() => show('')} accessibilityRole="button">
            <Text style={styles.link}>{t('admin.cancel')}</Text>
          </Pressable>
        </View>
      ) : team ? (
        <Pressable style={styles.outline} onPress={() => show('new')} accessibilityRole="button">
          <Ionicons name="person-add-outline" size={16} color={paper.ink} />
          <Text style={styles.outlineText}>{t('team.add')}</Text>
        </Pressable>
      ) : null}
      {error ? <Text style={styles.danger} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 25, color: paper.ink, letterSpacing: -0.3 },
    sub: { ...med, fontSize: 12, lineHeight: 16, color: paper.muted, marginTop: 2, marginBottom: 8 },
    loader: { marginVertical: 18 },
    person: { borderTopWidth: 1, borderTopColor: paper.line, paddingVertical: 10 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 4 },
    grow: { flex: 1, minWidth: 0 },
    name: { ...bold, fontSize: 14.5, lineHeight: 20, color: paper.ink },
    meta: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 1 },
    hint: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 8 },
    input: { ...med, fontSize: 15, color: paper.ink, backgroundColor: paper.page, borderWidth: 1, borderColor: paper.line, borderRadius: 14, paddingHorizontal: 14, height: 48, marginBottom: 10 },
    button: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', height: 46, marginTop: 12, borderRadius: 23, backgroundColor: paper.ink },
    buttonText: { ...bold, fontSize: 15, color: paper.onInk },
    whatsapp: { backgroundColor: '#0E6B35' },
    white: { color: '#FFFFFF' },
    outline: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 46, marginTop: 10, paddingHorizontal: 14, borderRadius: 23, borderWidth: 1, borderColor: paper.line },
    outlineText: { ...bold, fontSize: 14, color: paper.ink },
    plain: { alignSelf: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2 },
    link: { ...bold, fontSize: 13, color: paper.ink },
    danger: { ...bold, fontSize: 13, lineHeight: 18, color: mode === 'dark' ? '#FF9A8F' : '#B3261E', marginTop: 4 },
    added: { marginTop: 10, padding: 14, borderRadius: 16, backgroundColor: mode === 'dark' ? '#17382F' : '#E3F2EC' },
    password: { ...bold, fontSize: 20, letterSpacing: 1, color: paper.ink, marginTop: 8 },
    dim: { opacity: 0.6 },
  }
})
