import { Ionicons } from '@expo/vector-icons'
import * as Location from 'expo-location'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { TimePickerField } from '@/src/components/TimePickerField'
import { FacilityToggles } from '@/src/components/FacilityToggles'
import { MadhabSelect } from '@/src/components/MadhabSelect'
import { MembersEditor } from '@/src/components/MembersEditor'
import { fromEditorMembers, toEditorMembers, type EditorMember } from '@/src/utils/members'
import { paperColors, radius } from '@/src/constants/theme'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { createAdminMosque, fetchManagerMosques, updateAdminMosque, updateAssignedMosque } from '@/src/services/api'
import type { JumaSession, Mosque, MosqueTimings, PrayerName, VenueType } from '@/src/types'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { isAppAdmin } from '@/src/utils/roles'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

const DEFAULT_TIMINGS: MosqueTimings = {
  Fajr: { start: '4:55 AM', azan: '4:55 AM', jamat: '5:10 AM', end: '5:40 AM' },
  Dhuhr: { start: '12:15 PM', azan: '12:15 PM', jamat: '12:30 PM', end: '3:30 PM' },
  Asr: { start: '3:30 PM', azan: '3:30 PM', jamat: '3:45 PM', end: '6:45 PM' },
  Maghrib: { start: '6:45 PM', azan: '6:45 PM', jamat: '6:50 PM', end: '8:00 PM' },
  Isha: { start: '8:00 PM', azan: '8:00 PM', jamat: '8:15 PM', end: '4:55 AM' },
}

const EMPTY_JUMA: JumaSession = { azan: '', khutba: '', namaz: '' }
const DEFAULT_JUMA: JumaSession = { azan: '12:15 PM', khutba: '12:30 PM', namaz: '1:00 PM' }

const isTime = (v: string) => /^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/.test(v.trim())
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export default function MosqueFormScreen() {
  const styles = useStyles()
  const { colors, mode } = useTheme()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const router = useRouter()
  const { user } = useAuth()
  const { t, prayerName } = useLanguage()
  const editing = Boolean(id)

  const [loading, setLoading] = useState(editing)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [nameHi, setNameHi] = useState('')
  const [nameUr, setNameUr] = useState('')
  const [nameAr, setNameAr] = useState('')
  const [address, setAddress] = useState('')
  const [addressHi, setAddressHi] = useState('')
  const [addressUr, setAddressUr] = useState('')
  const [addressAr, setAddressAr] = useState('')
  const [area, setArea] = useState('')
  const [phone, setPhone] = useState('')
  const [sect, setSect] = useState('')
  const [locating, setLocating] = useState(false)
  const [lat, setLat] = useState('28.6139')
  const [lng, setLng] = useState('77.2090')
  const [capacity, setCapacity] = useState('500')
  const [timings, setTimings] = useState<MosqueTimings>(DEFAULT_TIMINGS)
  const [juma, setJuma] = useState<JumaSession[]>([DEFAULT_JUMA])
  const [hasJuma, setHasJuma] = useState(true)
  const [facilities, setFacilities] = useState<string[]>([])
  const [members, setMembers] = useState<EditorMember[]>([])
  const [maghribOffset, setMaghribOffset] = useState('')
  const [venueType, setVenueType] = useState<VenueType>('mosque')
  const [taraweeh, setTaraweeh] = useState({ enabled: false, startTime: '8:45 PM', rakahs: 20, nights: 27, night: 1 })

  /** The mosque as it was opened, to save only what was changed. */
  const opened = useRef<{ mosque: Mosque; payload: ReturnType<typeof buildPayload> } | null>(null)
  const loadedMosque = useRef<Mosque | null>(null)

  useEffect(() => {
    if (!user) return
    if (!isAppAdmin(user) && !id) {
      router.replace('/admin/my-mosques')
      return
    }
    if (!id) return
    void (async () => {
      try {
        const list = await fetchManagerMosques()
        const m = list.find((x) => String(x.id) === String(id))
        if (!m) {
          setError(t('owner.notFound'))
          return
        }
        loadedMosque.current = m
        fill(m)
      } catch (e) {
        setError(e instanceof Error ? e.message : t('owner.loadFail'))
      } finally {
        setLoading(false)
      }
    })()
  }, [id, user, router, t])

  const fill = (m: Mosque) => {
    setName(m.name)
    setNameHi(m.nameHi || '')
    setNameUr(m.nameUr || '')
    setNameAr(m.nameAr || '')
    setAddress(m.address)
    setAddressHi(m.addressHi || '')
    setAddressUr(m.addressUr || '')
    setAddressAr(m.addressAr || '')
    setArea(m.area)
    setPhone(m.phone || '')
    // Left empty when none is saved, so saving another field never marks the mosque Hanafi.
    setSect(m.sect || '')
    setLat(String(m.lat))
    setLng(String(m.lng))
    setCapacity(m.capacity ? String(m.capacity) : '')
    setTimings(m.timings || DEFAULT_TIMINGS)
    setVenueType(m.venueType ?? 'mosque')
    setFacilities(m.facilities ?? [])
    setMembers(toEditorMembers(m))
    setMaghribOffset(m.maghribOffsetMinutes == null ? '' : String(m.maghribOffsetMinutes))
    if (m.taraweeh) setTaraweeh({ enabled: m.taraweeh.enabled, startTime: m.taraweeh.startTime || '8:45 PM', rakahs: m.taraweeh.rakahs || 20, nights: m.taraweeh.nights || 27, night: m.taraweeh.night || 1 })
    const sessions = m.jumaTimings?.sessions?.length
      ? m.jumaTimings.sessions
      : m.jumaTimings && (m.jumaTimings.namaz || m.jumaTimings.khutba)
        ? [{ azan: m.jumaTimings.azan || '', khutba: m.jumaTimings.khutba, namaz: m.jumaTimings.namaz }]
        : [DEFAULT_JUMA]
    const rows = sessions.map((x) => ({ azan: x.azan || '', khutba: x.khutba || '', namaz: x.namaz || '' }))
    // A mosque with every Juma time empty has no Juma prayer.
    const any = rows.some((x) => x.azan || x.khutba || x.namaz)
    setHasJuma(any)
    setJuma(any ? rows : [DEFAULT_JUMA])
  }

  const setJumaField = (index: number, key: keyof JumaSession, value: string) =>
    setJuma((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)))

  const showJuma = venueType !== 'taraweeh_only' && (hasJuma || venueType === 'juma_only')
  const taraweehOn = venueType === 'taraweeh_only' || taraweeh.enabled

  /** Everything on the form. */
  function buildPayload() {
    return {
      name: name.trim(),
      nameHi: nameHi.trim(),
      nameUr: nameUr.trim(),
      nameAr: nameAr.trim(),
      address: address.trim(),
      addressHi: addressHi.trim(),
      addressUr: addressUr.trim(),
      addressAr: addressAr.trim(),
      area: area.trim(),
      phone: phone.trim(),
      sect: sect.trim(),
      lat: Number(lat) || 28.6139,
      lng: Number(lng) || 77.2090,
      capacity: Number(capacity) || 500,
      timings,
      venueType,
      taraweeh: { ...taraweeh, enabled: taraweehOn },
      jumaTimings: {
        azan: showJuma ? juma[0]?.azan ?? '' : '',
        khutba: showJuma ? juma[0]?.khutba ?? '' : '',
        namaz: showJuma ? juma[0]?.namaz ?? '' : '',
        sessions: showJuma ? juma : [EMPTY_JUMA],
      },
      facilities,
      ...fromEditorMembers(members),
      maghribOffsetMinutes: maghribOffset === '' ? null : Math.min(45, Number(maghribOffset)),
    }
  }

  useEffect(() => {
    if (!loading && loadedMosque.current && !opened.current) {
      opened.current = { mosque: loadedMosque.current, payload: buildPayload() }
    }
  })

  /** Only the fields that differ from the opened mosque, with only the prayers whose times were changed. */
  const changedFields = (payload: ReturnType<typeof buildPayload>, before: ReturnType<typeof buildPayload>) => {
    const changes: Record<string, unknown> = {}
    for (const key of Object.keys(payload) as Array<keyof typeof payload>) {
      if (!same(payload[key], before[key])) changes[key] = payload[key]
    }
    if (changes.timings) {
      changes.timings = Object.fromEntries(
        PRAYERS.filter((p) => !same(payload.timings[p], before.timings[p])).map((p) => [p, payload.timings[p]]),
      )
    }
    return changes
  }

  /** What stops this save. On an existing mosque only the changed fields are checked, so old gaps never block it. */
  const problemWith = (payload: ReturnType<typeof buildPayload>, before: ReturnType<typeof buildPayload> | null) => {
    const needed = ['name', 'address', 'area'] as const
    if (needed.some((key) => !payload[key] && (!before || before[key]))) return t('owner.formRequired')

    const badTime = (value: string | undefined, old: string | undefined, blankOk: boolean) =>
      before && (value ?? '') === (old ?? '') ? false : value?.trim() ? !isTime(value) : !blankOk
    const daily = venueType !== 'juma_only' && venueType !== 'taraweeh_only'
    const bad =
      (daily &&
        PRAYERS.some((p) =>
          (['azan', 'jamat'] as const).some((key) => badTime(timings[p]?.[key], before?.timings[p]?.[key], Boolean(before))),
        )) ||
      (taraweehOn && badTime(taraweeh.startTime, before?.taraweeh.startTime, false)) ||
      (showJuma &&
        juma.some((row, i) =>
          (['azan', 'khutba', 'namaz'] as const).some((key) => badTime(row[key], before?.jumaTimings.sessions[i]?.[key], true)),
        ))
    return bad ? t('owner.badTime') : ''
  }

  const save = async () => {
    const before = opened.current
    if (editing && !before) {
      setError(t('owner.notFound'))
      return
    }
    const payload = buildPayload()
    const problem = problemWith(payload, before?.payload ?? null)
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    setError('')
    try {
      if (before && id) {
        const changes = changedFields(payload, before.payload)
        if (Object.keys(changes).length === 0) {
          // Nothing to save
        } else if (isAppAdmin(user)) {
          await updateAdminMosque(id, {
            // A server from before partial updates blanks these when they are left out, so they always go along.
            imams: payload.imams,
            moazzins: payload.moazzins,
            jumaTimings: before.mosque.jumaTimings ?? { azan: '', khutba: '', namaz: '', sessions: [EMPTY_JUMA] },
            capacity: before.mosque.capacity ?? 0,
            ...changes,
          })
        } else {
          const saved = await updateAssignedMosque(id, changes)
          if (saved.pendingReview?.length) showToast(t('owner.pendingReview'), 'information-circle-outline')
        }
      } else {
        await createAdminMosque({
          ...payload,
          nightTimings: {
            tahajjud: { start: '12:30 AM', end: '4:40 AM' },
            sehri: { start: '3:10 AM', end: '4:50 AM' },
          },
          events: [],
          photos: [],
        })
      }
      if (router.canGoBack()) router.back()
      else router.replace('/admin')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.saveFail'))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    )
  }

  const paper = paperColors(mode)
  const fillMyLocation = async () => {
    setLocating(true)
    try {
      const perm = await Location.requestForegroundPermissionsAsync()
      if (perm.status !== 'granted') {
        showToast(t('owner.locationDenied'))
        return
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      setLat(pos.coords.latitude.toFixed(6))
      setLng(pos.coords.longitude.toFixed(6))
    } catch {
      showToast(t('owner.locationFailed'))
    } finally {
      setLocating(false)
    }
  }
  const dailyHidden = venueType === 'juma_only' || venueType === 'taraweeh_only'

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.label}>{t('venue.type')}</Text>
      <View style={styles.venueRow}>
        {(['mosque', 'juma_only', 'taraweeh_only', 'musalla'] as VenueType[]).map((v) => {
          const on = venueType === v
          const label = v === 'mosque' ? t('venue.mosque') : v === 'juma_only' ? t('venue.jumaOnly') : v === 'taraweeh_only' ? t('venue.taraweehOnly') : t('venue.musalla')
          return (
            <Pressable key={v} onPress={() => setVenueType(v)} style={[styles.venueChip, on && styles.venueChipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[styles.venueChipText, on && styles.venueChipTextOn]}>{label}</Text>
            </Pressable>
          )
        })}
      </View>
      {venueType === 'juma_only' ? <Text style={styles.venueHint}>{t('venue.jumaOnlyHint')}</Text> : null}
      {venueType === 'taraweeh_only' ? <Text style={styles.venueHint}>{t('venue.taraweehOnlyHint')}</Text> : null}

      <Field label={`${t('addMosque.name')} (EN)`} value={name} onChange={setName} />
      <Field label={`${t('addMosque.name')} (HI)`} value={nameHi} onChange={setNameHi} />
      <Field label={`${t('addMosque.name')} (UR)`} value={nameUr} onChange={setNameUr} />
      <Field label={`${t('addMosque.name')} (AR)`} value={nameAr} onChange={setNameAr} />
      <Field label={`${t('owner.address')} (EN)`} value={address} onChange={setAddress} />
      <Field label={`${t('owner.address')} (HI)`} value={addressHi} onChange={setAddressHi} />
      <Field label={`${t('owner.address')} (UR)`} value={addressUr} onChange={setAddressUr} />
      <Field label={`${t('owner.address')} (AR)`} value={addressAr} onChange={setAddressAr} />
      <Field label={t('owner.area')} value={area} onChange={setArea} />
      <Field label={t('owner.phone')} value={phone} onChange={setPhone} />
      <MadhabSelect value={sect} onChange={setSect} />
      <View style={styles.locRow}>
        <Pressable style={styles.locBtn} onPress={fillMyLocation} disabled={locating}>
          {locating ? (
            <ActivityIndicator size="small" color={paper.ink} />
          ) : (
            <Ionicons name="locate" size={16} color={paper.ink} />
          )}
          <Text style={styles.locBtnText}>{t('addMosque.useCurrentLocation')}</Text>
        </Pressable>
        <Pressable
          style={styles.locBtn}
          onPress={() => {
            const la = Number(lat)
            const ln = Number(lng)
            if (!Number.isFinite(la) || !Number.isFinite(ln)) return
            Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${la},${ln}`)
          }}>
          <Ionicons name="map-outline" size={16} color={paper.ink} />
          <Text style={styles.locBtnText}>{t('owner.openInMaps')}</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        <View style={styles.half}>
          <Field label={t('owner.lat')} value={lat} onChange={setLat} />
        </View>
        <View style={styles.half}>
          <Field label={t('owner.lng')} value={lng} onChange={setLng} />
        </View>
      </View>
      <Field label={t('owner.capacity')} value={capacity} onChange={setCapacity} />

      {dailyHidden ? null : <Text style={styles.section}>{t('owner.quickTimes')}</Text>}
      {!dailyHidden && PRAYERS.map((p) => (
        <View key={p} style={styles.timingRow}>
          <Text style={styles.prayer}>{prayerName(p)}</Text>
          <TimePickerField
            label={`${prayerName(p)} · ${t('admin.azan')}`}
            layout="inline"
            hideLabel
            value={timings[p].azan}
            placeholder={t('admin.azan')}
            onChange={(v) => setTimings({ ...timings, [p]: { ...timings[p], azan: v, start: v } })}
          />
          <TimePickerField
            label={`${prayerName(p)} · ${t('admin.namaz')}`}
            layout="inline"
            hideLabel
            value={timings[p].jamat}
            placeholder={t('admin.namaz')}
            onChange={(v) => setTimings({ ...timings, [p]: { ...timings[p], jamat: v } })}
          />
        </View>
      ))}
      {dailyHidden ? null : (
        <View style={styles.offsetBox}>
          <Text style={styles.offsetLabel}>{prayerName('Maghrib')}</Text>
          <TextInput
            style={styles.offsetInput}
            value={maghribOffset}
            placeholder="5"
            placeholderTextColor={paper.faint}
            keyboardType="number-pad"
            maxLength={2}
            onChangeText={(v) => {
              const d = v.replace(/\D/g, '').slice(0, 2)
              setMaghribOffset(d === '' ? '' : String(Math.min(45, Number(d))))
            }}
          />
          <Text style={styles.offsetUnit}>{t('addMosque.maghribAfter')}</Text>
        </View>
      )}
      {dailyHidden ? null : <Text style={styles.venueHint}>{t('owner.maghribSunset')}</Text>}

      {venueType !== 'taraweeh_only' ? <Text style={styles.section}>{t('owner.juma')}</Text> : null}
      {venueType !== 'juma_only' && venueType !== 'taraweeh_only' ? (
      <View style={styles.jumaSwitch}>
        <Text style={styles.jumaSwitchText}>{t('owner.hasJuma')}</Text>
        <Switch value={hasJuma} onValueChange={setHasJuma} />
      </View>
      ) : null}
      {venueType !== 'taraweeh_only' && (hasJuma || venueType === 'juma_only') && juma.map((row, index) => (
        <View key={index} style={styles.jumaCard}>
          <View style={styles.jumaHead}>
            <Text style={styles.prayer}>{t('owner.jumaSitting', { n: index + 1 })}</Text>
            {juma.length > 1 ? (
              <Pressable onPress={() => setJuma((prev) => prev.filter((_, i) => i !== index))} hitSlop={8}>
                <Text style={styles.remove}>{t('owner.jumaRemove')}</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.jumaRow}>
            <TimePickerField label={t('admin.azan')} layout="third" value={row.azan} placeholder="12:15 PM" onChange={(v) => setJumaField(index, 'azan', v)} />
            <TimePickerField label={t('owner.jumaKhutba')} layout="third" value={row.khutba} placeholder="12:30 PM" onChange={(v) => setJumaField(index, 'khutba', v)} />
            <TimePickerField label={t('admin.namaz')} layout="third" value={row.namaz} placeholder="1:00 PM" onChange={(v) => setJumaField(index, 'namaz', v)} />
          </View>
        </View>
      ))}
      {venueType !== 'taraweeh_only' && (hasJuma || venueType === 'juma_only') ? (
      <Pressable style={styles.addJuma} onPress={() => setJuma((prev) => [...prev, { ...EMPTY_JUMA }])}>
        <Text style={styles.addJumaText}>+ {t('owner.jumaAdd')}</Text>
      </Pressable>
      ) : null}

      {venueType !== 'juma_only' ? (
        <>
          <Text style={styles.section}>{t('venue.taraweehTitle')}</Text>
          {venueType !== 'taraweeh_only' ? (
            <View style={styles.jumaSwitch}>
              <Text style={styles.jumaSwitchText}>{t('venue.taraweehEnable')}</Text>
              <Switch value={taraweeh.enabled} onValueChange={(v) => setTaraweeh((p) => ({ ...p, enabled: v }))} />
            </View>
          ) : null}
          {venueType === 'taraweeh_only' || taraweeh.enabled ? (
            <View style={styles.jumaCard}>
              <View style={styles.jumaRow}>
                <TimePickerField label={t('venue.startTime')} layout="third" value={taraweeh.startTime} onChange={(v) => setTaraweeh((p) => ({ ...p, startTime: v }))} />
              </View>
              <Text style={[styles.label, styles.taraweehLabel]}>{t('venue.rakahs')}</Text>
              <View style={styles.venueRow}>
                {[8, 20].map((n) => (
                  <Pressable key={n} onPress={() => setTaraweeh((p) => ({ ...p, rakahs: n }))} style={[styles.venueChip, taraweeh.rakahs === n && styles.venueChipOn]}>
                    <Text style={[styles.venueChipText, taraweeh.rakahs === n && styles.venueChipTextOn]}>{n}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[styles.label, styles.taraweehLabel]}>{t('venue.nights')}</Text>
              <View style={styles.venueRow}>
                {[10, 15, 20, 27, 29].map((n) => (
                  <Pressable key={n} onPress={() => setTaraweeh((p) => ({ ...p, nights: n }))} style={[styles.venueChip, taraweeh.nights === n && styles.venueChipOn]}>
                    <Text style={[styles.venueChipText, taraweeh.nights === n && styles.venueChipTextOn]}>{n}</Text>
                  </Pressable>
                ))}
                <TextInput
                  style={[styles.input, styles.customNights, ![10, 15, 20, 27, 29].includes(taraweeh.nights) && styles.customNightsOn]}
                  value={[10, 15, 20, 27, 29].includes(taraweeh.nights) ? '' : String(taraweeh.nights)}
                  placeholder={t('venue.customNights')}
                  placeholderTextColor={colors.textMuted}
                  keyboardType="number-pad"
                  maxLength={2}
                  onChangeText={(v) => {
                    const n = Math.min(30, Math.max(1, Number(v.replace(/\D/g, ''))))
                    if (v.replace(/\D/g, '')) setTaraweeh((p) => ({ ...p, nights: n }))
                  }}
                />
              </View>
            </View>
          ) : null}
        </>
      ) : null}

      <Text style={styles.section}>{t('filter.facilities')}</Text>
      <FacilityToggles value={facilities} onChange={setFacilities} />

      <Text style={styles.section}>{t('members.title')}</Text>
      <MembersEditor members={members} onChange={setMembers} />

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={styles.save} disabled={saving} onPress={() => void save()}>
        <Text style={styles.saveText}>
          {saving ? t('owner.saving') : editing ? t('owner.update') : t('owner.create')}
        </Text>
      </Pressable>
    </ScrollView>
  )
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  const styles = useStyles()
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} value={value} onChangeText={onChange} />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 40 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    field: { marginBottom: 10 },
    label: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: paper.ink, marginBottom: 5, marginHorizontal: 4 },
    input: {
      color: paper.ink,
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 12,
      backgroundColor: paper.card,
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
    },
    row: { flexDirection: 'row', gap: 8 },
    half: { flex: 1 },
    locRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
    locBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 999,
      backgroundColor: paper.chip,
    },
    locBtnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    section: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 12,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: paper.muted,
      marginTop: 20,
      marginBottom: 8,
      marginHorizontal: 4,
    },
    timingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
    prayer: { color: paper.ink, width: 64, fontFamily: 'Figtree_700Bold', fontSize: 13 },
    jumaCard: {
      backgroundColor: paper.card,
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 20,
      padding: 14,
      marginBottom: 12,
    },
    venueRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
    venueChip: { borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, paddingHorizontal: 14, paddingVertical: 8 },
    venueChipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    venueChipText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.muted },
    venueChipTextOn: { color: paper.onInk },
    customNights: { width: 110, paddingVertical: 8, textAlign: 'center', borderRadius: 999 },
    customNightsOn: { borderColor: paper.ink, borderWidth: 2 },
    taraweehLabel: { marginTop: 10 },
    venueHint: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted, lineHeight: 17, marginHorizontal: 4, marginBottom: 10 },
    offsetBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, marginBottom: 6 },
    offsetLabel: { color: paper.ink, width: 64, fontFamily: 'Figtree_700Bold', fontSize: 13 },
    offsetInput: {
      width: 52,
      height: 40,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.chip,
      textAlign: 'center',
      color: paper.ink,
      fontFamily: 'Figtree_700Bold',
      fontSize: 15,
      paddingVertical: 0,
    },
    offsetUnit: { flex: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 12, color: paper.muted },
    jumaSwitch: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
    jumaSwitchText: { flex: 1, color: paper.ink, fontFamily: 'Figtree_700Bold', fontSize: 13, paddingRight: 12 },
    jumaRow: { flexDirection: 'row', gap: 8 },
    jumaHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
    remove: { color: paper.muted, fontFamily: 'Figtree_700Bold', fontSize: 12 },
    addJuma: {
      borderWidth: 1,
      borderColor: paper.ink,
      borderStyle: 'dashed',
      borderRadius: 16,
      paddingVertical: 12,
      alignItems: 'center',
    },
    addJumaText: { color: paper.ink, fontFamily: 'Figtree_700Bold' },
    save: {
      marginTop: 20,
      backgroundColor: paper.ink,
      borderRadius: 999,
      paddingVertical: 14,
      alignItems: 'center',
    },
    saveText: { color: paper.onInk, fontFamily: 'Figtree_700Bold', fontSize: 14 },
    error: { color: '#B3261E', fontFamily: 'Figtree_600SemiBold', marginTop: 12, marginHorizontal: 4 },
  }
})
