import { Ionicons } from '@expo/vector-icons'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { AccessSwitches } from '@/src/components/AccessSwitches'
import { AdminRoleField } from '@/src/components/AdminRolePicker'
import { whatsappUrl } from '@/src/components/StaffPerson'
import { resolveCityByPincode, resolveSupportedCity } from '@/src/constants/cities'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { useTheme } from '@/src/context/ThemeContext'
import { AdminRowError, createMosqueAdmins, fetchAdminUsers, fetchManagerMosques, type AdminUserRow } from '@/src/services/api'
import type { Mosque } from '@/src/types'
import { adminLoginText, makePassword } from '@/src/utils/adminLogin'
import { permissionsAfter, withMain, type Permission } from '@/src/utils/adminAccess'
import { adminRoleLabel } from '@/src/utils/adminRoles'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { pinOf, searchWords } from '@/src/utils/mosqueSearch'
import { isAppAdmin } from '@/src/utils/roles'

const RESULTS_PAGE = 8
// Same limit as the server.
const MAX_ADMINS = 20
/** Keeps the 10 digits people sign in with, whether or not +91 or a leading 0 was typed. */
function tenDigits(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1)
  return digits
}

type RowErrors = { name?: string; mobile?: string; role?: string; password?: string }
type Row = { key: number; name: string; mobile: string; role: string; password: string; permissions: Permission[]; isMain: boolean; show: boolean; errors: RowErrors }
type Created = { name: string; mobile: string; role: string; password: string }

const blankRow = (key: number): Row => ({ key, name: '', mobile: '', role: '', password: '', permissions: [], isMain: false, show: false, errors: {} })

export default function AddMosqueAdminScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { mosqueId } = useLocalSearchParams<{ mosqueId?: string }>()
  const { user } = useAuth()
  const { t, digits, mosqueName, placeName } = useLanguage()

  const [rows, setRows] = useState<Row[]>(() => [blankRow(0)])
  const nextKey = useRef(1)
  const [mosques, setMosques] = useState<Mosque[] | null>(null)
  const [selected, setSelected] = useState<Mosque[]>([])
  const [people, setPeople] = useState<AdminUserRow[]>([])
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [city, setCity] = useState('')
  const [limit, setLimit] = useState(RESULTS_PAGE)
  const [mosqueError, setMosqueError] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [created, setCreated] = useState<Created[] | null>(null)

  useEffect(() => {
    let active = true
    fetchManagerMosques()
      .then((list) => {
        if (!active) return
        setMosques(list)
        // Opened for one mosque, so that one is chosen already.
        const wanted = list.find((m) => String(m.id) === mosqueId)
        if (wanted) setSelected((now) => (now.length ? now : [wanted]))
      })
      .catch((e) => {
        if (!active) return
        setMosques([])
        setFormError(e instanceof Error ? e.message : t('owner.loadFail'))
      })
    // Only used to show who is already an admin, so the form works without it.
    fetchAdminUsers()
      .then((list) => active && setPeople(list))
      .catch(() => undefined)
    return () => {
      active = false
    }
    // Load once; switching language must not refetch the whole list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const indexed = useMemo(
    () =>
      (mosques ?? []).map((m) => {
        const pin = pinOf(m.address)
        const names = [m.name, m.nameHi, m.nameUr, m.nameAr, m.area, m.city]
        const local = [placeName(m.area), placeName(m.city ?? '')]
        return { m, pin, text: [...names, ...local, m.address, pin].filter(Boolean).join(' ').toLowerCase() }
      }),
    [mosques, placeName],
  )

  const cities = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of mosques ?? []) if (m.city) counts.set(m.city, (counts.get(m.city) ?? 0) + 1)
    return [...counts].sort((a, b) => b[1] - a[1])
  }, [mosques])

  const matches = useMemo(() => {
    const words = searchWords(deferredQuery)
    if (!words.length && !city) return { rows: [], exact: 0, pinCity: '' }
    const chosen = new Set(selected.map((m) => m.id))
    const open = indexed.filter((row) => !chosen.has(row.m.id) && (!city || row.m.city === city))
    const exact = open.filter((row) => words.every((w) => row.text.includes(w)))
    // Most mosques have no PIN saved, so a full PIN also offers those in the PIN's city.
    const pinCity = words.length === 1 && /^\d{6}$/.test(words[0]) ? resolveCityByPincode(words[0]) : null
    const nearby = pinCity ? open.filter((row) => !row.pin && resolveSupportedCity(row.m.city)?.id === pinCity.id) : []
    return { rows: [...exact, ...nearby], exact: exact.length, pinCity: nearby.length && pinCity ? pinCity.name : '' }
  }, [deferredQuery, indexed, selected, city])

  if (!isAppAdmin(user)) return <Redirect href="/admin" />

  const updateRow = (key: number, patch: Partial<Omit<Row, 'key' | 'errors'>>) => {
    setFormError('')
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row
        const errors = { ...row.errors }
        for (const field of ['name', 'mobile', 'role', 'password'] as const) if (field in patch) delete errors[field]
        return { ...row, ...patch, errors }
      }),
    )
  }

  const create = async () => {
    // Sign-in trims the password, so save it trimmed too.
    const clean = rows.map((row) => ({ name: row.name.trim(), mobile: tenDigits(row.mobile), role: row.role, password: row.password.trim() }))
    const checked = rows.map((row, i) => {
      const { name, mobile, role, password } = clean[i]
      const errors: RowErrors = {}
      if (!name) errors.name = t('owner.adm.nameNeeded')
      if (mobile.length !== 10) errors.mobile = t('owner.adm.mobileBad')
      else if (clean.findIndex((c) => c.mobile === mobile) !== i) errors.mobile = t('owner.adm.mobileTwice')
      if (!role) errors.role = t('owner.adm.roleNeeded')
      if (password.length < 6) errors.password = t('owner.adm.passwordBad')
      return { ...row, errors }
    })
    setRows(checked)
    setMosqueError(selected.length ? '' : t('owner.assignOne'))
    setFormError('')
    if (!selected.length || checked.some((row) => Object.keys(row.errors).length)) return

    setSaving(true)
    try {
      await createMosqueAdmins(
        selected.map((m) => m.id),
        clean.map((c, i) => ({
          fullName: c.name,
          mobile: c.mobile,
          password: c.password,
          role: c.role,
          permissions: rows[i].permissions,
          isMain: rows[i].isMain,
        })),
      )
      setCreated(clean as Created[])
    } catch (e) {
      if (e instanceof AdminRowError) {
        const { index, field, message } = e
        setRows((prev) => prev.map((row, i) => (i === index ? { ...row, errors: { ...row.errors, [field]: message } } : row)))
      } else {
        setFormError(e instanceof Error ? e.message : t('owner.createFail'))
      }
    } finally {
      setSaving(false)
    }
  }

  const addRow = () => setRows((prev) => [...prev, blankRow(nextKey.current++)])

  const done = () => (router.canGoBack() ? router.back() : router.replace('/admin/managers'))

  if (created) {
    const loginText = (person: Created) =>
      adminLoginText(t, {
        intro: t('owner.adm.shareIntro', { name: person.name }),
        mosques: selected.map((m) => mosqueName(m)),
        role: adminRoleLabel(person.role, t),
        mobile: person.mobile,
        password: person.password,
      })

    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <View style={styles.inner}>
          <View style={[styles.panel, styles.center]}>
            <View style={styles.tick}>
              <Ionicons name="checkmark" size={28} color={paper.onInk} />
            </View>
            <Text style={styles.doneTitle}>
              {created.length === 1
                ? t('owner.adm.ready', { name: created[0].name })
                : t('owner.adm.readyMany', { count: created.length })}
            </Text>
            <Text style={styles.doneHint}>{selected.map((m) => mosqueName(m)).join(', ')}</Text>
            <Text style={styles.doneHint}>{t('owner.adm.readyHint')}</Text>
          </View>
          {created.map((person) => (
            <View key={person.mobile} style={styles.panel}>
              <Text style={styles.stepTitle}>{person.name}</Text>
              <View style={styles.details}>
                <Detail label={t('owner.adm.role')} value={adminRoleLabel(person.role, t)} />
                <Detail label={t('owner.mobileLogin')} value={person.mobile} />
                <Detail label={t('owner.password')} value={person.password} />
              </View>
              <Pressable
                style={({ pressed }) => [styles.primary, styles.whatsapp, pressed && styles.pressed]}
                onPress={() =>
                  void Linking.openURL(`${whatsappUrl(person.mobile)}?text=${encodeURIComponent(loginText(person))}`)
                }
                accessibilityRole="button">
                <Ionicons name="logo-whatsapp" size={19} color="#FFFFFF" />
                <Text style={[styles.primaryText, styles.whatsappText]}>{t('owner.adm.shareLogin')}</Text>
              </Pressable>
            </View>
          ))}
          <Pressable style={styles.secondary} onPress={done} accessibilityRole="button">
            <Text style={styles.secondaryText}>{t('owner.adm.done')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    )
  }

  const current = selected
    .map((m) => ({
      mosque: m,
      admins: people.flatMap((person) =>
        (person.assignments ?? [])
          .filter((a) => a.public_mosque_id === String(m.id))
          .map((a) => {
            const role = adminRoleLabel(a.role_at_mosque, t)
            return role ? `${person.full_name} (${role})` : person.full_name
          }),
      ),
    }))
    .filter((entry) => entry.admins.length)

  const where = (m: Mosque) => [placeName(m.area), placeName(m.city ?? '')].filter((v, i, all) => v && all.indexOf(v) === i).join(', ')

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.inner}>
        <Text style={styles.lead}>{t('owner.adminsLead')}</Text>

        <View style={styles.panel}>
          <StepTitle n={1} title={t('owner.adm.step1')} />
          {selected.length ? (
            <View style={styles.chips}>
              {selected.map((m) => (
                <View key={m.id} style={styles.chip}>
                  <Text style={styles.chipText} numberOfLines={1}>
                    {[mosqueName(m), where(m)].filter(Boolean).join(' · ')}
                  </Text>
                  <Pressable
                    onPress={() => setSelected((prev) => prev.filter((x) => x.id !== m.id))}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={t('owner.adm.removeMosque', { mosque: mosqueName(m) })}>
                    <Ionicons name="close" size={16} color={paper.ink} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          {current.map(({ mosque, admins }) => (
            <View key={mosque.id} style={styles.current}>
              <Text style={styles.label}>{t('owner.adm.alreadyHere', { mosque: mosqueName(mosque) })}</Text>
              <Text style={styles.currentNames}>{admins.join(', ')}</Text>
            </View>
          ))}
          <View style={[styles.input, styles.inputRow, mosqueError ? styles.inputBad : null]}>
            <Ionicons name="search" size={18} color={paper.faint} />
            <TextInput
              style={styles.inputInner}
              value={query}
              onChangeText={(v) => {
                setQuery(v)
                setLimit(RESULTS_PAGE)
              }}
              placeholder={t('owner.adm.mosqueSearchPh')}
              placeholderTextColor={paper.faint}
              autoCorrect={false}
              autoComplete="off"
              accessibilityLabel={t('owner.adm.mosqueSearchPh')}
            />
            {mosques === null ? <ActivityIndicator size="small" color={paper.muted} /> : null}
            {query ? (
              <Pressable
                onPress={() => {
                  setQuery('')
                  setLimit(RESULTS_PAGE)
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t('owner.adm.clearSearch')}>
                <Ionicons name="close-circle" size={18} color={paper.faint} />
              </Pressable>
            ) : null}
          </View>
          {cities.length > 1 ? (
            <View style={styles.cities}>
              {cities.map(([name, count]) => {
                const on = city === name
                return (
                  <Pressable
                    key={name}
                    style={({ pressed }) => [styles.city, on && styles.cityOn, pressed && styles.pressed]}
                    onPress={() => {
                      setCity(on ? '' : name)
                      setLimit(RESULTS_PAGE)
                    }}
                    accessibilityRole="button"
                    aria-pressed={on}>
                    <Text style={[styles.cityText, on && styles.cityTextOn]}>{`${placeName(name)} ${digits(count)}`}</Text>
                  </Pressable>
                )
              })}
            </View>
          ) : null}
          {mosqueError ? <Text style={styles.fieldError}>{mosqueError}</Text> : null}
          {(deferredQuery.trim() || city) && mosques !== null ? (
            <View style={styles.results}>
              {matches.rows.slice(0, limit).map(({ m, pin }, i) => (
                <Fragment key={m.id}>
                  {matches.pinCity && i === matches.exact ? (
                    <Text style={[styles.resultNote, styles.resultGroup, i > 0 && styles.rowBorder]}>
                      {t('owner.adm.pinNearby', { city: placeName(matches.pinCity) })}
                    </Text>
                  ) : null}
                  <Pressable
                    style={({ pressed }) => [styles.result, i > 0 && styles.rowBorder, pressed && styles.pressed]}
                    onPress={() => {
                      setSelected((prev) => [...prev, m])
                      setQuery('')
                      setLimit(RESULTS_PAGE)
                      setMosqueError('')
                    }}
                    accessibilityRole="button">
                    <View style={styles.grow}>
                      <Text style={styles.resultName} numberOfLines={1}>{mosqueName(m)}</Text>
                      <Text style={styles.resultMeta} numberOfLines={1}>{[where(m), pin].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <Ionicons name="add-circle-outline" size={20} color={paper.ink} />
                  </Pressable>
                </Fragment>
              ))}
              {matches.rows.length > limit ? (
                <Pressable
                  style={({ pressed }) => [styles.more, styles.rowBorder, pressed && styles.pressed]}
                  onPress={() => setLimit((n) => n + RESULTS_PAGE * 3)}
                  accessibilityRole="button">
                  <Text style={styles.secondaryText}>{`${t('owner.showMore')} (${digits(matches.rows.length - limit)})`}</Text>
                </Pressable>
              ) : null}
              {matches.rows.length === 0 ? <Text style={styles.resultNote}>{t('owner.adm.mosqueNone')}</Text> : null}
            </View>
          ) : null}
        </View>

        <View style={styles.panel}>
          <StepTitle n={2} title={t('owner.adm.step2')} />
          <Text style={styles.rowsHint}>{t('owner.adm.adminsHint')}</Text>
          {rows.map((row, i) => (
            <View key={row.key} style={styles.adminRow}>
              {rows.length > 1 ? (
                <View style={styles.adminRowTop}>
                  <Text style={styles.adminRowTitle}>{t('owner.adm.adminN', { n: i + 1 })}</Text>
                  <Pressable
                    onPress={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('owner.remove')}: ${t('owner.adm.adminN', { n: i + 1 })}`}>
                    <Text style={styles.removeRow}>{t('owner.remove')}</Text>
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.fields}>
                <Field label={t('owner.fullName')} error={row.errors.name}>
                  <TextInput
                    style={[styles.input, row.errors.name ? styles.inputBad : null]}
                    value={row.name}
                    onChangeText={(name) => updateRow(row.key, { name })}
                    placeholder={t('owner.adm.namePh')}
                    placeholderTextColor={paper.faint}
                    autoComplete="off"
                    accessibilityLabel={t('owner.fullName')}
                  />
                </Field>
                <Field label={t('owner.mobileLogin')} error={row.errors.mobile}>
                  <View style={[styles.input, styles.inputRow, row.errors.mobile ? styles.inputBad : null]}>
                    <Text style={styles.prefix}>+91</Text>
                    <TextInput
                      style={styles.inputInner}
                      value={row.mobile}
                      onChangeText={(mobile) => updateRow(row.key, { mobile })}
                      keyboardType="phone-pad"
                      placeholder={t('owner.mobilePh')}
                      placeholderTextColor={paper.faint}
                      autoComplete="off"
                      maxLength={16}
                      accessibilityLabel={t('owner.mobileLogin')}
                    />
                  </View>
                </Field>
                <Field label={t('owner.adm.role')} error={row.errors.role}>
                  <AdminRoleField value={row.role} bad={Boolean(row.errors.role)} onPick={(role) =>
                    updateRow(row.key, { role, permissions: row.isMain ? withMain(row.permissions) : permissionsAfter(row.role, role, row.permissions) })
                  } />
                </Field>
                <Field label={t('owner.password')} error={row.errors.password}>
                  <View style={[styles.input, styles.inputRow, row.errors.password ? styles.inputBad : null]}>
                    <TextInput
                      style={styles.inputInner}
                      value={row.password}
                      onChangeText={(password) => updateRow(row.key, { password })}
                      secureTextEntry={!row.show}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      accessibilityLabel={t('owner.password')}
                    />
                    <Pressable
                      onPress={() => updateRow(row.key, { show: !row.show })}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={row.show ? t('auth.hidePassword') : t('auth.showPassword')}>
                      <Ionicons name={row.show ? 'eye-off-outline' : 'eye-outline'} size={19} color={paper.muted} />
                    </Pressable>
                    <Pressable
                      onPress={() => updateRow(row.key, { password: makePassword(), show: true })}
                      hitSlop={8}
                      accessibilityRole="button">
                      <Text style={styles.generate}>{t('owner.adm.generate')}</Text>
                    </Pressable>
                  </View>
                </Field>
              </View>
              {row.role ? (
                <AccessSwitches
                  role={row.role}
                  value={row.permissions}
                  onChange={(permissions) => updateRow(row.key, { permissions })}
                  isMain={row.isMain}
                  onMain={(isMain) =>
                    // A mosque has one main admin.
                    setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, isMain } : isMain ? { ...r, isMain: false } : r)))
                  }
                />
              ) : null}
            </View>
          ))}
          {rows.length < MAX_ADMINS ? (
            <Pressable style={({ pressed }) => [styles.addRow, pressed && styles.pressed]} onPress={addRow} accessibilityRole="button">
              <Ionicons name="add" size={18} color={paper.ink} />
              <Text style={styles.secondaryText}>{t('owner.adm.addRow')}</Text>
            </Pressable>
          ) : null}
          <Text style={styles.hint}>{t('owner.adm.passwordHint')}</Text>
        </View>

        {formError ? <Text style={styles.formError}>{formError}</Text> : null}
        <Pressable
          style={({ pressed }) => [styles.primary, (pressed || saving) && styles.pressed]}
          disabled={saving}
          onPress={() => void create()}
          accessibilityRole="button">
          <Text style={styles.primaryText}>{saving
              ? t('owner.creating')
              : rows.length > 1
                ? t('owner.adm.createMany', { count: rows.length })
                : t('owner.createAdmin')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}

function StepTitle({ n, title }: { n: number; title: string }) {
  const styles = useStyles()
  const { digits } = useLanguage()
  return (
    <View style={styles.step}>
      <View style={styles.stepNo}>
        <Text style={styles.stepNoText}>{digits(n)}</Text>
      </View>
      <Text style={styles.stepTitle}>{title}</Text>
    </View>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const styles = useStyles()
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  const styles = useStyles()
  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue} selectable>{value}</Text>
    </View>
  )
}

const useStyles = makeAdminStyles(({ mode }) => {
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const danger = mode === 'dark' ? '#FF9A8F' : '#B3261E'
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 48 },
    inner: { width: '100%', maxWidth: 640, alignSelf: 'center' },
    lead: { ...med, fontSize: 13, color: paper.muted, lineHeight: 19, marginBottom: 14, marginHorizontal: 4 },
    panel: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 16, marginBottom: 12 },
    step: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    stepNo: { width: 26, height: 26, borderRadius: 13, backgroundColor: paper.ink, alignItems: 'center', justifyContent: 'center' },
    stepNoText: { ...bold, fontSize: 13, color: paper.onInk },
    stepTitle: { ...bold, fontSize: 16, color: paper.ink },
    fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    field: { flexGrow: 1, flexBasis: 240, minWidth: 0 },
    label: { ...bold, fontSize: 12.5, color: paper.muted, marginBottom: 6 },
    input: { ...med, fontSize: 15, color: paper.ink, backgroundColor: paper.page, borderWidth: 1, borderColor: paper.line, borderRadius: 14, paddingHorizontal: 14, height: 48 },
    inputBad: { borderColor: danger },
    inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    inputInner: { ...med, flex: 1, minWidth: 0, height: '100%', fontSize: 15, color: paper.ink, outlineStyle: 'none' } as never,
    prefix: { ...bold, fontSize: 15, color: paper.muted },
    hint: { ...med, fontSize: 12.5, color: paper.muted, lineHeight: 18, marginTop: 8 },
    fieldError: { ...bold, fontSize: 12.5, color: danger, marginTop: 6 },
    formError: { ...bold, fontSize: 13.5, color: danger, marginBottom: 10, marginHorizontal: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%', backgroundColor: mode === 'dark' ? '#3D3522' : '#EFE9DA', borderRadius: 999, paddingLeft: 14, paddingRight: 10, paddingVertical: 8 },
    chipText: { ...bold, flexShrink: 1, fontSize: 13, color: paper.ink },
    cities: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    city: { borderWidth: 1, borderColor: paper.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
    cityOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    cityText: { ...bold, fontSize: 12.5, color: paper.muted },
    cityTextOn: { color: paper.onInk },
    resultGroup: { backgroundColor: paper.page },
    more: { alignItems: 'center', paddingVertical: 13 },
    results: { borderWidth: 1, borderColor: paper.line, borderRadius: 14, marginTop: 8, overflow: 'hidden' },
    result: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
    resultName: { ...bold, fontSize: 14, color: paper.ink },
    resultMeta: { ...med, fontSize: 12.5, color: paper.muted, marginTop: 1 },
    resultNote: { ...med, fontSize: 12.5, color: paper.muted, paddingHorizontal: 14, paddingVertical: 12 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    grow: { flex: 1, minWidth: 0 },
    rowsHint: { ...med, fontSize: 13, lineHeight: 19, color: paper.muted, marginBottom: 12 },
    adminRow: { borderWidth: 1, borderColor: paper.line, borderRadius: 16, padding: 14, marginBottom: 10 },
    adminRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
    adminRowTitle: { ...bold, fontSize: 14, color: paper.ink },
    removeRow: { ...bold, fontSize: 13, color: danger },
    generate: { ...bold, fontSize: 13, color: paper.ink, textDecorationLine: 'underline' },
    addRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 48, borderWidth: 1, borderStyle: 'dashed', borderColor: paper.faint, borderRadius: 14 },
    current: { backgroundColor: paper.page, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 10 },
    currentNames: { ...med, fontSize: 13.5, lineHeight: 20, color: paper.ink },
    primary: { flexDirection: 'row', gap: 8, backgroundColor: paper.ink, borderRadius: 16, minHeight: 50, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
    primaryText: { ...bold, fontSize: 15, color: paper.onInk },
    whatsapp: { backgroundColor: '#0E6B35', alignSelf: 'stretch' },
    whatsappText: { color: '#FFFFFF' },
    secondary: { borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, borderRadius: 14, height: 48, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
    secondaryText: { ...bold, fontSize: 14, color: paper.ink },
    pressed: { opacity: 0.7 },
    center: { alignItems: 'center', paddingVertical: 24 },
    tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: paper.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
    doneTitle: { fontFamily: 'Newsreader_600SemiBold', fontSize: 24, color: paper.ink, textAlign: 'center' },
    doneHint: { ...med, fontSize: 13.5, lineHeight: 20, color: paper.muted, textAlign: 'center', marginTop: 6, maxWidth: 420 },
    details: { alignSelf: 'stretch', backgroundColor: paper.page, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6, marginVertical: 12 },
    detail: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 8 },
    detailLabel: { ...med, fontSize: 13.5, color: paper.muted },
    detailValue: { ...bold, flexShrink: 1, fontSize: 14.5, color: paper.ink, textAlign: 'right' },
  }
})
