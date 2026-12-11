import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { radius } from '@/src/constants/theme'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { createAdminMosque, fetchManagerMosques, updateAdminMosque, updateAssignedMosque } from '@/src/services/api'
import type { Mosque, MosqueTimings, PrayerName } from '@/src/types'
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

export default function MosqueFormScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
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
  const [sect, setSect] = useState('Hanafi')
  const [lat, setLat] = useState('28.6139')
  const [lng, setLng] = useState('77.2090')
  const [capacity, setCapacity] = useState('500')
  const [timings, setTimings] = useState<MosqueTimings>(DEFAULT_TIMINGS)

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
    setSect(m.sect || 'Hanafi')
    setLat(String(m.lat))
    setLng(String(m.lng))
    setCapacity(String(m.capacity || 500))
    setTimings(m.timings || DEFAULT_TIMINGS)
  }

  const save = async () => {
    if (!name.trim() || !address.trim() || !area.trim()) {
      setError(t('owner.formRequired'))
      return
    }
    setSaving(true)
    setError('')
    const payload = {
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
      nightTimings: {
        tahajjud: { start: '12:30 AM', end: '4:40 AM' },
        sehri: { start: '3:10 AM', end: '4:50 AM' },
      },
      jumaTimings: { khutba: '12:15 PM', namaz: '12:30 PM' },
      facilities: [],
      events: [],
      photos: [],
    }
    try {
      if (editing && id) {
        if (isAppAdmin(user)) await updateAdminMosque(id, payload)
        else {
          const saved = await updateAssignedMosque(id, {
            name: payload.name,
            nameHi: payload.nameHi,
            nameUr: payload.nameUr,
            nameAr: payload.nameAr,
            address: payload.address,
            addressHi: payload.addressHi,
            addressUr: payload.addressUr,
            addressAr: payload.addressAr,
            area: payload.area,
            phone: payload.phone,
            sect: payload.sect,
            lat: payload.lat,
            lng: payload.lng,
            capacity: payload.capacity,
            timings: payload.timings,
          })
          if (saved.pendingReview?.length) showToast(t('owner.pendingReview'), 'information-circle-outline')
        }
      } else await createAdminMosque(payload)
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

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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
      <Field label={t('owner.madhab')} value={sect} onChange={setSect} />
      <View style={styles.row}>
        <View style={styles.half}>
          <Field label={t('owner.lat')} value={lat} onChange={setLat} />
        </View>
        <View style={styles.half}>
          <Field label={t('owner.lng')} value={lng} onChange={setLng} />
        </View>
      </View>
      <Field label={t('owner.capacity')} value={capacity} onChange={setCapacity} />

      <Text style={styles.section}>{t('owner.quickTimes')}</Text>
      {PRAYERS.map((p) => (
        <View key={p} style={styles.timingRow}>
          <Text style={styles.prayer}>{prayerName(p)}</Text>
          <TextInput
            style={[styles.input, styles.timingInput]}
            value={timings[p].azan}
            placeholder={t('admin.azan')}
            onChangeText={(v) => setTimings({ ...timings, [p]: { ...timings[p], azan: v, start: v } })}
          />
          <TextInput
            style={[styles.input, styles.timingInput]}
            value={timings[p].jamat}
            placeholder={t('admin.namaz')}
            onChangeText={(v) => setTimings({ ...timings, [p]: { ...timings[p], jamat: v } })}
          />
        </View>
      ))}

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

const useStyles = makeStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 16, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  field: { marginBottom: 10 },
  label: {fontSize: 11, fontWeight: '700', color: colors.textMuted, marginBottom: 4 },
  input: {color: colors.textPrimary, borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surface2,
    fontSize: 14,
  },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  section: {fontWeight: '800', marginTop: 8, marginBottom: 8, color: colors.primary },
  timingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  prayer: {color: colors.textPrimary, width: 64, fontWeight: '700', fontSize: 12 },
  timingInput: {color: colors.textPrimary, flex: 1, paddingVertical: 8 },
  save: {
    marginTop: 12,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveText: {color: '#fff', fontWeight: '800' },
  error: {color: colors.accent, fontWeight: '600', marginTop: 8 },
}))
