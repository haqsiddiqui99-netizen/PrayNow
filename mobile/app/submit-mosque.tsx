import { Ionicons } from '@expo/vector-icons'
import * as Location from 'expo-location'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { PageHeader, pageBackground } from '@/src/components/PageHeader'
import { CONTACT_SELF, RequestPeople, contactPerson, type RequestPerson } from '@/src/components/RequestPeople'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { renderFacilityIcon } from '@/src/utils/facilities'
import { useLocation } from '@/src/context/LocationContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import {
  fetchMyMosqueRequests,
  submitMosqueRequest,
  type MosqueRequest,
  type MosqueRequestStatus,
  resendMosqueRequest,
  type InfoTopic,
} from '@/src/services/api'
import { TOPIC_LABEL } from '@/src/utils/requestTopics'
import {
  MAX_REQUEST_PHOTOS,
  captureMosquePhoto,
  pickMosquePhotos,
  type PickedPhoto,
} from '@/src/utils/mosquePhotos'

const FACILITIES = [
  'Wudu Area',
  'Washroom',
  'Two-wheeler parking',
  'Four-wheeler parking',
  'WiFi',
  'Wheelchair access',
  'Chairs available',
  'Drinking water',
  'Women section',
  'Library',
  'AC',
] as const

const CLOCK_PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Isha'] as const
type SlotName = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha'
type PrayerSlot = { azan: string; jamat: string }

function blankSlots(): Record<SlotName, PrayerSlot> {
  return {
    Fajr: { azan: '', jamat: '' },
    Dhuhr: { azan: '', jamat: '' },
    Asr: { azan: '', jamat: '' },
    Maghrib: { azan: '', jamat: '' },
    Isha: { azan: '', jamat: '' },
  }
}

type JumaDraft = { azan: string; khutba: string; namaz: string }
const blankJuma = (): JumaDraft => ({ azan: '', khutba: '', namaz: '' })
/** Matches the server's limit. */
const MAX_JUMA = 4
const JUMA_PARTS = ['azan', 'khutba', 'namaz'] as const

function previewClock(raw: string) {
  const digits = raw.replace(/\D/g, '').slice(0, 4)
  if (digits.length <= 2) return digits
  if (digits.length === 3) return `${digits[0]}:${digits.slice(1)}`
  return `${Number(digits.slice(0, 2))}:${digits.slice(2)}`
}

function commitClock(raw: string, period: 'AM' | 'PM') {
  const digits = raw.replace(/\D/g, '').slice(0, 4)
  if (!digits) return ''
  let hourDigits = digits
  let minuteDigits = '00'
  if (digits.length >= 3) {
    hourDigits = digits.length === 3 ? digits.slice(0, 1) : digits.slice(0, 2)
    minuteDigits = digits.slice(hourDigits.length).padEnd(2, '0').slice(0, 2)
  }
  const hour = Number(hourDigits)
  const minute = Number(minuteDigits)
  if (hour < 1 || hour > 12 || minute > 59) return ''
  return `${hour}:${String(minute).padStart(2, '0')} ${period}`
}

function partsOf(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour < 1 || hour > 12 || minute > 59) return null
  return { hour, minute, period: match[3].toUpperCase() as 'AM' | 'PM' }
}

function clockOf(hour: number, minute: number, period: 'AM' | 'PM') {
  return `${hour}:${String(minute).padStart(2, '0')} ${period}`
}

/**
 * Hours are 1–12. Typing into a box that is already full starts it again from the new digit,
 * so a time can be changed without deleting it first.
 */
function hourDigits(text: string) {
  let digits = text.replace(/\D/g, '').replace(/^0+/, '')
  if (digits.length > 2 || (digits.length === 2 && Number(digits) > 12)) digits = digits.slice(-1)
  return digits === '0' ? '' : digits
}

/** Minutes are 00–59. Like the hour, a digit typed into a full box starts it again. */
function minuteDigits(text: string) {
  let digits = text.replace(/\D/g, '')
  if (digits.length > 2 || (digits.length === 2 && Number(digits) > 59)) digits = digits.slice(-1)
  return digits.length === 1 && Number(digits) > 5 ? `0${digits}` : digits
}

function CompactTime({
  value,
  onChange,
  periodHint,
}: {
  value: string
  onChange: (next: string) => void
  periodHint: 'AM' | 'PM'
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const ink = inkColor(mode)
  const parsed = partsOf(value)
  const [hourText, setHourText] = useState(parsed ? String(parsed.hour) : '')
  const [minuteText, setMinuteText] = useState(parsed ? String(parsed.minute).padStart(2, '0') : '')
  const [period, setPeriod] = useState<'AM' | 'PM'>(parsed?.period ?? periodHint)
  const placeholder = mode === 'dark' ? '#8F9BC0' : '#9AA3AE'

  useEffect(() => {
    const next = partsOf(value)
    setHourText(next ? String(next.hour) : '')
    setMinuteText(next ? String(next.minute).padStart(2, '0') : '')
    if (next) setPeriod(next.period)
  }, [value])

  const revert = () => {
    const saved = partsOf(value)
    setHourText(saved ? String(saved.hour) : '')
    setMinuteText(saved ? String(saved.minute).padStart(2, '0') : '')
  }

  const finish = (nextHour: string, nextMinute: string, nextPeriod: 'AM' | 'PM') => {
    const hour = hourDigits(nextHour)
    // An hour alone means on the hour: "5" is 5:00.
    const minute = hour && !nextMinute ? '00' : minuteDigits(nextMinute)
    setHourText(hour)
    setMinuteText(minute)
    if (!hour && !minute) {
      onChange('')
      return
    }
    const hourNumber = Number(hour)
    const minuteNumber = minute === '' ? NaN : Number(minute)
    if (hourNumber >= 1 && hourNumber <= 12 && minuteNumber >= 0 && minuteNumber <= 59) {
      onChange(clockOf(hourNumber, minuteNumber, nextPeriod))
      return
    }
    revert()
  }

  return (
    <View style={styles.compact}>
      <TextInput
        value={hourText}
        onChangeText={(text) => {
          const next = hourDigits(text)
          setHourText(next)
          if (next && minuteText.length === 2) finish(next, minuteText, period)
        }}
        onBlur={() => finish(hourText, minuteText, period)}
        selectTextOnFocus
        keyboardType="number-pad"
        placeholder="5"
        placeholderTextColor={placeholder}
        style={[styles.compactHour, { color: ink }]}
      />
      <Text style={[styles.compactColon, { color: ink }]}>:</Text>
      <TextInput
        value={minuteText}
        onChangeText={(text) => {
          const next = minuteDigits(text)
          setMinuteText(next)
          // Saved as soon as it is complete, so sending straight from this box keeps the time.
          if (hourText && next.length === 2) finish(hourText, next, period)
        }}
        onBlur={() => finish(hourText, minuteText, period)}
        selectTextOnFocus
        keyboardType="number-pad"
        placeholder="00"
        placeholderTextColor={placeholder}
        style={[styles.compactMinute, { color: ink }]}
      />
      <Pressable
        hitSlop={6}
        onPress={() => {
          const next = period === 'AM' ? 'PM' : 'AM'
          setPeriod(next)
          if (hourText) finish(hourText, minuteText, next)
        }}
        style={styles.compactPeriod}>
        <Text style={[styles.compactPeriodText, { color: ink }]}>{period}</Text>
      </Pressable>
    </View>
  )
}

function TimeChip({
  value,
  onChange,
  periodHint,
  onLive,
}: {
  value: string
  onChange: (next: string) => void
  periodHint: 'AM' | 'PM'
  onLive: (shown: string, period: 'AM' | 'PM') => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const ink = inkColor(mode)
  const parsed = value.match(/^(.*?)\s+(AM|PM)$/i)
  const [draft, setDraft] = useState(parsed ? parsed[1] : '')
  const [period, setPeriod] = useState<'AM' | 'PM'>(parsed ? (parsed[2].toUpperCase() as 'AM' | 'PM') : periodHint)

  useEffect(() => {
    const next = value.match(/^(.*?)\s+(AM|PM)$/i)
    setDraft(next ? next[1] : '')
    if (next) setPeriod(next[2].toUpperCase() as 'AM' | 'PM')
  }, [value])

  const publish = (shown: string, nextPeriod: 'AM' | 'PM', force: boolean) => {
    onLive(shown, nextPeriod)
    const digits = shown.replace(/\D/g, '')
    if (!digits) {
      onChange('')
      return
    }
    if (!force && digits.length < 3) return
    const committed = commitClock(shown, nextPeriod)
    if (committed) {
      onChange(committed)
      if (force) setDraft(committed.replace(new RegExp(` ${nextPeriod}$`), ''))
      return
    }
    if (force) {
      onLive('', nextPeriod)
      setDraft('')
      onChange('')
    }
  }

  return (
    <View style={styles.timeChip}>
      <TextInput
        value={draft}
        onChangeText={(text) => {
          const shown = previewClock(text)
          setDraft(shown)
          publish(shown, period, false)
        }}
        onBlur={() => publish(draft, period, true)}
        selectTextOnFocus
        keyboardType="number-pad"
        placeholder="5:12"
        placeholderTextColor={mode === 'dark' ? '#8F9BC0' : '#9AA3AE'}
        style={[styles.timeInput, { color: ink }]}
      />
      <Pressable
        onPress={() => {
          const next = period === 'AM' ? 'PM' : 'AM'
          setPeriod(next)
          publish(draft, next, draft.replace(/\D/g, '').length > 0)
        }}
        hitSlop={8}
        style={styles.periodBtn}>
        <Text style={[styles.periodText, { color: ink }]}>{period}</Text>
      </Pressable>
    </View>
  )
}

type SectionKey = 'mosque' | 'people' | 'times' | 'extras'

export default function SubmitMosqueScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const ink = inkColor(mode)
  const { t, facilityName, prayerName } = useLanguage()
  const { user } = useAuth()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { location } = useLocation()

  const [open, setOpen] = useState<Record<SectionKey, boolean>>({ mosque: true, people: true, times: false, extras: false })
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [area, setArea] = useState('')
  const [city, setCity] = useState(location.city || '')
  const [pinCode, setPinCode] = useState('')
  const [latText, setLatText] = useState('')
  const [lngText, setLngText] = useState('')
  const [locating, setLocating] = useState(false)
  const [people, setPeople] = useState<RequestPerson[]>([])
  const [contact, setContact] = useState(CONTACT_SELF)
  // Null until edited, so the account's own details fill in once they have loaded.
  const [myName, setMyName] = useState<string | null>(null)
  const [myMobile, setMyMobile] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [facilities, setFacilities] = useState<string[]>([])
  const [slots, setSlots] = useState(blankSlots)
  const [maghribOffset, setMaghribOffset] = useState('')
  const [jumas, setJumas] = useState<JumaDraft[]>([blankJuma()])
  const [photos, setPhotos] = useState<PickedPhoto[]>([])
  const live = useRef<Record<string, { shown: string; period: 'AM' | 'PM' }>>({})

  const [busyPhotos, setBusyPhotos] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [mine, setMine] = useState<MosqueRequest[]>([])
  /** The request being updated after the app admin asked for more details; null for a new request. */
  const [editing, setEditing] = useState<MosqueRequest | null>(null)
  const [sentUpdate, setSentUpdate] = useState(false)
  const scrollRef = useRef<ScrollView>(null)

  const loadMine = useCallback(async () => {
    if (!user) return
    try {
      setMine(await fetchMyMosqueRequests())
    } catch {
      // The form still works if the history cannot be fetched.
    }
  }, [user])

  useEffect(() => {
    void loadMine()
  }, [loadMine])

  const sentPhotos = editing?.photoUrls.length ?? 0
  const remaining = MAX_REQUEST_PHOTOS - sentPhotos - photos.length
  const asked = new Set<InfoTopic>(editing?.infoRequest?.topics ?? [])
  const senderName = myName ?? user?.name ?? ''
  const senderMobile = myMobile ?? user?.mobile ?? ''
  const listed = people.filter((p) => p.name.trim())
  const chosen = contactPerson(people, contact)

  const addPhotos = async (source: 'gallery' | 'camera') => {
    setBusyPhotos(true)
    setError('')
    try {
      if (source === 'camera') {
        const shot = await captureMosquePhoto()
        if (shot) setPhotos((prev) => [...prev, shot].slice(0, MAX_REQUEST_PHOTOS))
      } else {
        const picked = await pickMosquePhotos(remaining)
        if (picked.length) setPhotos((prev) => [...prev, ...picked].slice(0, MAX_REQUEST_PHOTOS))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not attach that photo')
    } finally {
      setBusyPhotos(false)
    }
  }

  const fillMyLocation = async () => {
    setLocating(true)
    try {
      const permission = await Location.requestForegroundPermissionsAsync()
      if (permission.status !== 'granted') {
        showToast(t('owner.locationDenied'))
        return
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      setLatText(position.coords.latitude.toFixed(6))
      setLngText(position.coords.longitude.toFixed(6))
    } catch {
      showToast(t('owner.locationFailed'))
    } finally {
      setLocating(false)
    }
  }

  /** Shows the message and opens the section it is about. */
  const fail = (section: SectionKey, message: string) => {
    setOpen((prev) => ({ ...prev, [section]: true }))
    setError(message)
  }

  const submit = async () => {
    if (!name.trim() || !address.trim()) return fail('mosque', t('addMosque.requiredError'))
    const latNum = latText.trim() === '' ? null : Number(latText)
    const lngNum = lngText.trim() === '' ? null : Number(lngText)
    if (
      (latNum !== null && (!Number.isFinite(latNum) || Math.abs(latNum) > 90)) ||
      (lngNum !== null && (!Number.isFinite(lngNum) || Math.abs(lngNum) > 180)) ||
      (latNum === null) !== (lngNum === null)
    ) {
      return fail('mosque', t('addMosque.coordsInvalid'))
    }
    if (pinCode && pinCode.length !== 6) return fail('mosque', t('addMosque.pinInvalid'))

    const contactName = (chosen?.name ?? senderName).trim()
    const contactMobile = (chosen?.mobile ?? senderMobile).trim()
    const contactDigits = contactMobile.replace(/\D/g, '').length
    if (!contactName || contactDigits < 10 || contactDigits > 15) {
      return fail('people', chosen ? t('addMosque.contactNeedsMobile', { name: contactName }) : t('addMosque.contactRequired'))
    }

    const taken = (id: string, fallback: string) => {
      const item = live.current[id]
      if (!item) return fallback
      const digits = item.shown.replace(/\D/g, '')
      if (!digits) return ''
      return commitClock(item.shown, item.period) || null
    }
    const maghribJamat = taken('Maghrib.jamat', slots.Maghrib.jamat)
    if (maghribJamat == null) return fail('times', t('addMosque.timeInvalid'))
    const offsetDigits = maghribOffset.replace(/\D/g, '')
    const offset = offsetDigits === '' ? null : Math.min(45, Number(offsetDigits))

    const withRole = (match: (role: string) => boolean) =>
      listed.filter((p) => match(p.role)).map((p) => ({ role: p.role, name: p.name.trim(), mobile: p.mobile.trim() }))

    setSubmitting(true)
    setError('')
    try {
      const body = {
        name: name.trim(),
        address: address.trim(),
        area: area.trim(),
        city: city.trim(),
        lat: latNum,
        lng: lngNum,
        pinCode,
        ownerName: contactName,
        ownerMobile: contactMobile,
        ownerEmail: '',
        contactRole: chosen?.role ?? CONTACT_SELF,
        notes: notes.trim(),
        facilities,
        timings: { ...slots, Maghrib: { ...slots.Maghrib, jamat: maghribJamat } },
        nightTimings: { sehriEnd: '', iftar: '' },
        maghribOffsetMinutes: offset,
        jumaSessions: jumas.filter((j) => j.azan || j.khutba || j.namaz),
        imams: withRole((role) => role === 'imam'),
        moazzins: withRole((role) => role === 'moazzin'),
        committee: withRole((role) => role !== 'imam' && role !== 'moazzin'),
        photos: photos.map((photo) => photo.dataUrl),
      }
      if (editing) await resendMosqueRequest(editing.id, body)
      else await submitMosqueRequest(body)
      setSentUpdate(Boolean(editing))
      setEditing(null)
      setSubmitted(true)
      scrollRef.current?.scrollTo({ y: 0, animated: true })
      await loadMine()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to submit request')
    } finally {
      setSubmitting(false)
    }
  }

  const reset = () => {
    setOpen({ mosque: true, people: true, times: false, extras: false })
    setName('')
    setAddress('')
    setArea('')
    setPinCode('')
    setLatText('')
    setLngText('')
    setPeople([])
    setContact(CONTACT_SELF)
    setNotes('')
    setFacilities([])
    setSlots(blankSlots())
    setMaghribOffset('')
    setJumas([blankJuma()])
    live.current = {}
    setPhotos([])
    setSubmitted(false)
    setSentUpdate(false)
    setEditing(null)
    setError('')
  }

  /** Fills the form with a request the app admin sent back, and opens the parts that were asked for. */
  const startUpdate = (request: MosqueRequest) => {
    const topics = new Set(request.infoRequest?.topics ?? [])
    const listedPeople: RequestPerson[] = [
      ...(request.imams ?? []).map((p) => ({ ...p, role: 'imam' })),
      ...(request.moazzins ?? []).map((p) => ({ ...p, role: 'moazzin' })),
      ...(request.committee ?? []).map((p) => ({ ...p, role: p.role || 'member' })),
    ].map((p, index) => ({ id: `sent-${index}`, role: p.role, name: p.name || '', mobile: p.mobile || '' }))
    const contactMatch =
      request.contactRole && request.contactRole !== CONTACT_SELF
        ? listedPeople.find((p) => p.role === request.contactRole && p.name.trim() === request.ownerName.trim())
        : undefined
    const nextSlots = blankSlots()
    for (const prayer of Object.keys(nextSlots) as SlotName[]) {
      const slot = request.timings?.[prayer]
      nextSlots[prayer] = { azan: slot?.azan || '', jamat: slot?.jamat || '' }
    }
    setName(request.name)
    setAddress(request.address)
    setArea(request.area)
    setCity(request.city)
    setPinCode(request.pinCode ?? '')
    setLatText(request.lat == null ? '' : String(request.lat))
    setLngText(request.lng == null ? '' : String(request.lng))
    setPeople(listedPeople)
    setContact(contactMatch?.id ?? CONTACT_SELF)
    if (!contactMatch) {
      setMyName(request.ownerName)
      setMyMobile(request.ownerMobile)
    }
    setNotes(request.notes)
    setFacilities(request.facilities ?? [])
    setSlots(nextSlots)
    setMaghribOffset(request.maghribOffsetMinutes == null ? '' : String(request.maghribOffsetMinutes))
    const sentJuma = (request.jumaSessions ?? []).map((j) => ({ azan: j.azan || '', khutba: j.khutba || '', namaz: j.namaz || '' }))
    setJumas(sentJuma.length ? sentJuma : [blankJuma()])
    live.current = {}
    setPhotos([])
    setOpen({
      mosque: topics.has('location') || topics.has('other'),
      people: topics.has('people'),
      times: topics.has('timings'),
      extras: topics.has('photos') || topics.has('other'),
    })
    setEditing(request)
    setSubmitted(false)
    setSentUpdate(false)
    setError('')
    scrollRef.current?.scrollTo({ y: 0, animated: true })
  }

  if (!user) {
    return (
      <View style={styles.page}>
        <PageHeader title={t('addMosque.title')} topInset={insets.top} />
        <View style={styles.gate}>
          <Ionicons name="lock-closed-outline" size={34} color={ink} />
          <Text style={styles.gateTitle}>{t('addMosque.signInTitle')}</Text>
          <Text style={styles.gateBody}>{t('addMosque.signInBody')}</Text>
          <Pressable style={styles.primaryBtn} onPress={() => router.replace('/login')}>
            <Text style={styles.primaryBtnText}>{t('addMosque.signInCta')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const SECTION_TOPICS: Record<SectionKey, InfoTopic[]> = {
    mosque: ['location'],
    people: ['people'],
    times: ['timings'],
    extras: ['photos'],
  }
  const section = (key: SectionKey) => ({
    asked: SECTION_TOPICS[key].some((topic) => asked.has(topic)),
    open: open[key],
    onToggle: () => setOpen((prev) => ({ ...prev, [key]: !prev[key] })),
  })
  const timesText = [
    ...(Object.keys(slots) as SlotName[])
      .filter((prayer) => slots[prayer].jamat || slots[prayer].azan)
      .map((prayer) => `${prayerName(prayer)} ${slots[prayer].jamat || slots[prayer].azan}`),
    ...jumas
      .filter((j) => j.namaz || j.khutba || j.azan)
      .map((j) => `${prayerName('Juma')} ${j.namaz || j.khutba || j.azan}`),
  ].join(' · ')
  const extrasText = [
    photos.length + sentPhotos
      ? `${t('addMosque.sectionPhotos')} ${t('addMosque.photoCount', { count: photos.length + sentPhotos, max: MAX_REQUEST_PHOTOS })}`
      : '',
    ...facilities.map((item) => facilityName(item)),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.page}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
      keyboardShouldPersistTaps="handled">
      <View style={styles.inner}>
        <View style={styles.headerBleed}>
          <PageHeader title={t('addMosque.title')} topInset={insets.top} />
        </View>
        {submitted ? (
          <View style={styles.successCard}>
            <Ionicons name="checkmark-circle" size={30} color={ink} />
            <Text style={styles.successTitle}>{sentUpdate ? t('addMosque.updateTitle') : t('addMosque.successTitle')}</Text>
            <Text style={styles.successBody}>{sentUpdate ? t('addMosque.updateBody') : t('addMosque.successBody')}</Text>
            <Pressable style={styles.primaryBtn} onPress={reset}>
              <Text style={styles.primaryBtnText}>{t('addMosque.addAnother')}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {editing ? (
              <View style={styles.askCard}>
                <View style={styles.askHead}>
                  <Text style={styles.askTitle} numberOfLines={2}>
                    {`${t('addMosque.updating')}: ${editing.name}`}
                  </Text>
                  <Pressable onPress={reset} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.askCancel}>{t('addMosque.cancelUpdate')}</Text>
                  </Pressable>
                </View>
                <AskedText request={editing} />
              </View>
            ) : (
              <Text style={styles.lead}>{t('addMosque.subtitle')}</Text>
            )}

            <Section
              icon="business-outline"
              title={t('addMosque.sectionMosque')}
              summary={[name.trim(), address.trim()].filter(Boolean).join(', ')}
              done={Boolean(name.trim() && address.trim())}
              {...section('mosque')}>
              <Field label={t('addMosque.name')} placeholder={t('addMosque.namePlaceholder')} value={name} onChange={setName} required />
              <Field
                label={t('addMosque.address')}
                placeholder={t('addMosque.addressPlaceholder')}
                value={address}
                onChange={setAddress}
                multiline
                required
              />
              <View style={styles.row}>
                <View style={styles.half}>
                  <Field label={t('addMosque.area')} value={area} onChange={setArea} />
                </View>
                <View style={styles.half}>
                  <Field label={t('addMosque.city')} value={city} onChange={setCity} />
                </View>
              </View>
              <Field
                label={t('addMosque.pinCode')}
                value={pinCode}
                onChange={(v) => setPinCode(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                placeholder="110001"
              />
              <Pressable style={styles.locationBtn} onPress={() => void fillMyLocation()} disabled={locating} accessibilityRole="button">
                {locating ? <ActivityIndicator size="small" color={ink} /> : <Ionicons name="locate" size={16} color={ink} />}
                <Text style={styles.locationBtnText}>{t('addMosque.useCurrentLocation')}</Text>
              </Pressable>
              <Text style={[styles.hint, styles.hintGap]}>{t('addMosque.coordsNone')}</Text>
              <View style={styles.row}>
                <View style={styles.half}>
                  <Field label={t('owner.lat')} value={latText} onChange={setLatText} keyboardType="numbers-and-punctuation" placeholder="28.61390" />
                </View>
                <View style={styles.half}>
                  <Field label={t('owner.lng')} value={lngText} onChange={setLngText} keyboardType="numbers-and-punctuation" placeholder="77.20900" />
                </View>
              </View>
            </Section>

            <Section
              icon="people-outline"
              title={t('addMosque.sectionPeople')}
              summary={listed.length ? listed.map((p) => p.name.trim()).join(', ') : t('addMosque.peopleHint')}
              {...section('people')}>
              <RequestPeople people={people} onChange={setPeople} contact={contact} onContact={setContact} />
              {chosen ? (
                <Text style={[styles.hint, styles.contactNote]}>
                  {chosen.mobile.trim()
                    ? t('addMosque.contactWill', { name: chosen.name.trim() })
                    : t('addMosque.contactNeedsMobile', { name: chosen.name.trim() })}
                </Text>
              ) : (
                <View style={styles.contactFields}>
                  <Field label={t('addMosque.contactName')} value={senderName} onChange={setMyName} required />
                  <Field label={t('addMosque.contactMobile')} value={senderMobile} onChange={setMyMobile} keyboardType="phone-pad" required />
                  <Text style={styles.hint}>{t('addMosque.contactPrivate')}</Text>
                </View>
              )}
            </Section>

            <Section
              icon="time-outline"
              title={t('addMosque.sectionTimings')}
              summary={timesText || t('addMosque.optional')}
              {...section('times')}>
              <Text style={styles.hint}>{t('addMosque.timingsHint')}</Text>
              <View style={styles.slotRow}>
                <View style={styles.slotName} />
                <Text style={styles.slotHead}>{t('mosque.azan')}</Text>
                <Text style={styles.slotHead}>{t('mosque.jamat')}</Text>
              </View>
              {CLOCK_PRAYERS.map((prayer) => (
                <View key={prayer} style={styles.slotRow}>
                  <Text style={styles.slotName}>{prayerName(prayer)}</Text>
                  <View style={styles.slotCell}>
                    <CompactTime
                      value={slots[prayer].azan}
                      periodHint={prayer === 'Fajr' ? 'AM' : 'PM'}
                      onChange={(next) => setSlots((prev) => ({ ...prev, [prayer]: { ...prev[prayer], azan: next } }))}
                    />
                  </View>
                  <View style={styles.slotCell}>
                    <CompactTime
                      value={slots[prayer].jamat}
                      periodHint={prayer === 'Fajr' ? 'AM' : 'PM'}
                      onChange={(next) => setSlots((prev) => ({ ...prev, [prayer]: { ...prev[prayer], jamat: next } }))}
                    />
                  </View>
                </View>
              ))}
              <View style={styles.timeRow}>
                <Text style={styles.maghribName}>{prayerName('Maghrib')}</Text>
                <View style={styles.offsetCell}>
                  <TextInput
                    value={maghribOffset}
                    onChangeText={(text) => {
                      const digits = text.replace(/\D/g, '').slice(0, 2)
                      setMaghribOffset(digits === '' ? '' : String(Math.min(45, Number(digits))))
                    }}
                    keyboardType="number-pad"
                    placeholder="5"
                    placeholderTextColor={mode === 'dark' ? '#8F9BC0' : '#9AA3AE'}
                    style={[styles.offsetInput, { color: ink }]}
                  />
                  <Text style={styles.offsetUnit}>{t('addMosque.maghribAfter')}</Text>
                </View>
                <TimeChip
                  value={slots.Maghrib.jamat}
                  periodHint="PM"
                  onChange={(next) => setSlots((prev) => ({ ...prev, Maghrib: { ...prev.Maghrib, jamat: next } }))}
                  onLive={(shown, period) => {
                    live.current['Maghrib.jamat'] = { shown, period }
                  }}
                />
              </View>
              <Text style={styles.hint}>{t('addMosque.maghribHint')}</Text>

              <View style={styles.jumaWrap}>
                {jumas.map((juma, index) => {
                  const label = jumas.length > 1 ? `${prayerName('Juma')} ${index + 1}` : prayerName('Juma')
                  return (
                    <View key={index} style={[styles.jumaBlock, index > 0 && styles.jumaBlockBorder]}>
                      <View style={styles.jumaHead}>
                        <Text style={styles.timeName}>{label}</Text>
                        {jumas.length > 1 ? (
                          <Pressable
                            onPress={() => setJumas((prev) => prev.filter((_, i) => i !== index))}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={t('addMosque.removeJuma', { name: label })}
                            style={styles.jumaRemove}>
                            <Ionicons name="close" size={16} color={ink} />
                          </Pressable>
                        ) : null}
                      </View>
                      <View style={styles.jumaCells}>
                        {JUMA_PARTS.map((part) => (
                          <View key={part} style={styles.jumaCell}>
                            <Text style={styles.jumaCellHead}>
                              {part === 'azan' ? t('mosque.azan') : part === 'khutba' ? t('mosque.khutbah') : t('mosque.namaz')}
                            </Text>
                            <CompactTime
                              value={juma[part]}
                              periodHint="PM"
                              onChange={(next) =>
                                setJumas((prev) => prev.map((j, i) => (i === index ? { ...j, [part]: next } : j)))
                              }
                            />
                          </View>
                        ))}
                      </View>
                    </View>
                  )
                })}
                {jumas.length < MAX_JUMA ? (
                  <Pressable
                    onPress={() => setJumas((prev) => [...prev, blankJuma()])}
                    accessibilityRole="button"
                    style={styles.jumaAdd}>
                    <Ionicons name="add" size={16} color={ink} />
                    <Text style={styles.jumaAddText}>{t('addMosque.addJuma')}</Text>
                  </Pressable>
                ) : null}
                <Text style={styles.hint}>{t('addMosque.jumaHint')}</Text>
              </View>
            </Section>

            <Section
              icon="camera-outline"
              title={t('addMosque.sectionExtras')}
              summary={extrasText || t('addMosque.optional')}
              {...section('extras')}>
              <Text style={styles.hint}>{t('addMosque.photosHint', { max: MAX_REQUEST_PHOTOS })}</Text>
              {sentPhotos ? <Text style={styles.hint}>{t('addMosque.photosAlready', { count: sentPhotos })}</Text> : null}
              <View style={styles.photoActions}>
                <Pressable
                  style={[styles.photoBtn, remaining <= 0 && styles.photoBtnDisabled]}
                  disabled={remaining <= 0 || busyPhotos}
                  onPress={() => void addPhotos('gallery')}>
                  <Ionicons name="images-outline" size={16} color={ink} />
                  <Text style={styles.photoBtnText}>{t('addMosque.gallery')}</Text>
                </Pressable>
                <Pressable
                  style={[styles.photoBtn, remaining <= 0 && styles.photoBtnDisabled]}
                  disabled={remaining <= 0 || busyPhotos}
                  onPress={() => void addPhotos('camera')}>
                  <Ionicons name="camera-outline" size={16} color={ink} />
                  <Text style={styles.photoBtnText}>{t('addMosque.camera')}</Text>
                </Pressable>
                {busyPhotos ? <ActivityIndicator color={ink} /> : null}
                <Text style={styles.photoCount}>
                  {t('addMosque.photoCount', { count: photos.length, max: MAX_REQUEST_PHOTOS })}
                </Text>
              </View>
              {photos.length > 0 ? (
                <View style={styles.thumbRow}>
                  {photos.map((photo, index) => (
                    <View key={photo.uri} style={styles.thumbWrap}>
                      <Image source={{ uri: photo.uri }} style={styles.thumb} />
                      <Pressable
                        style={styles.thumbRemove}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={t('addMosque.removePhoto')}
                        onPress={() => setPhotos((prev) => prev.filter((_, i) => i !== index))}>
                        <Ionicons name="close" size={12} color={mode === 'dark' ? '#0F1F2E' : '#fff'} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : null}

              <Text style={[styles.label, styles.facilityLabel]}>{t('filter.facilities')}</Text>
              <View style={styles.facilityWrap}>
                {FACILITIES.map((item) => {
                  const on = facilities.includes(item)
                  return (
                    <Pressable
                      key={item}
                      onPress={() => setFacilities((prev) => (prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]))}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={facilityName(item)}
                      style={({ pressed }) => [styles.facility, pressed && styles.facilityPressed]}>
                      <View style={styles.facilityIcon}>{renderFacilityIcon(item, 17, ink)}</View>
                      <Text style={styles.facilityText}>{facilityName(item)}</Text>
                      <View style={[styles.switch, on && styles.switchOn]}>
                        <View style={[styles.knob, on && styles.knobOn]} />
                      </View>
                    </Pressable>
                  )
                })}
              </View>
              <Field
                label={t('addMosque.notes')}
                placeholder={t('addMosque.notesPlaceholder')}
                value={notes}
                onChange={setNotes}
                multiline
              />
            </Section>

            {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
            <Pressable
              style={[styles.primaryBtn, submitting && styles.primaryBtnBusy]}
              disabled={submitting}
              onPress={() => void submit()}>
              <Text style={styles.primaryBtnText}>
                {submitting ? t('addMosque.submitting') : editing ? t('addMosque.sendUpdate') : t('addMosque.submit')}
              </Text>
            </Pressable>
          </>
        )}

        {mine.length > 0 ? <Text style={styles.section}>{t('addMosque.myRequests')}</Text> : null}
        {mine.map((request) => (
          <View key={request.id} style={styles.requestCard}>
            <View style={styles.requestHead}>
              <Text style={styles.requestName} numberOfLines={1}>
                {request.name}
              </Text>
              <StatusPill status={request.status} />
            </View>
            <Text style={styles.requestMeta} numberOfLines={2}>
              {request.address}
            </Text>
            {request.status === 'needs_info' ? (
              <>
                <View style={styles.askMessage}>
                  <AskedText request={request} />
                </View>
                {editing?.id === request.id ? null : (
                  <Pressable style={styles.primaryBtn} onPress={() => startUpdate(request)} accessibilityRole="button">
                    <Text style={styles.primaryBtnText}>{t('addMosque.updateRequest')}</Text>
                  </Pressable>
                )}
              </>
            ) : request.reviewNote ? (
              <Text style={styles.requestNote}>{request.reviewNote}</Text>
            ) : null}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

/** A card that opens and closes. Closed content stays mounted, so half-typed times are kept. */
function Section({
  icon,
  title,
  summary,
  done = false,
  asked = false,
  open,
  onToggle,
  children,
}: {
  icon: ComponentProps<typeof Ionicons>['name']
  title: string
  /** Shown under the title while the card is closed. */
  summary: string
  done?: boolean
  /** The app admin asked for this part: outlined, with a label. */
  asked?: boolean
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const ink = inkColor(mode)
  const { t } = useLanguage()
  return (
    <View style={[styles.card, asked && styles.cardAsked]}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.cardHead}>
        <View style={styles.cardIcon}>
          <Ionicons name={icon} size={18} color={ink} />
        </View>
        <View style={styles.cardText}>
          <Text style={styles.cardTitle}>{title}</Text>
          {!open && summary ? <Text style={styles.cardSummary} numberOfLines={1}>{summary}</Text> : null}
        </View>
        {asked ? <Text style={styles.askedTag}>{t('addMosque.askedTag')}</Text> : null}
        {done && !open ? <Ionicons name="checkmark-circle" size={20} color={mode === 'dark' ? '#7FD6B4' : '#1F6B57'} /> : null}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={ink} />
      </Pressable>
      <View style={open ? styles.cardBody : styles.hidden}>{children}</View>
    </View>
  )
}

/** What the app admin asked for, and their message. */
function AskedText({ request }: { request: MosqueRequest }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const info = request.infoRequest
  if (!info) return null
  const list = info.topics.map((topic) => t(TOPIC_LABEL[topic])).join(', ')
  return (
    <>
      {list ? (
        <Text style={styles.askText}>
          <Text style={styles.askStrong}>{t('addMosque.teamAsks')} </Text>
          {list}
        </Text>
      ) : null}
      {info.note ? <Text style={styles.askNote}>“{info.note}”</Text> : null}
    </>
  )
}

function StatusPill({ status }: { status: MosqueRequestStatus }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const label =
    status === 'approved'
      ? t('addMosque.statusApproved')
      : status === 'rejected'
        ? t('addMosque.statusRejected')
        : status === 'needs_info'
          ? t('addMosque.statusNeedsInfo')
          : t('addMosque.statusPending')
  return (
    <Text
      style={[
        styles.statusPill,
        status === 'approved' && styles.statusApproved,
        status === 'rejected' && styles.statusRejected,
        status === 'needs_info' && styles.statusNeedsInfo,
      ]}>
      {label}
    </Text>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  multiline = false,
  required = false,
  keyboardType,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  placeholder?: string
  multiline?: boolean
  required?: boolean
  keyboardType?: KeyboardTypeOptions
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.requiredMark}> *</Text> : null}
      </Text>
      <TextInput
        style={[styles.input, multiline && styles.inputMultiline]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={mode === 'dark' ? '#8F9BC0' : '#9AA3AE'}
        multiline={multiline}
        keyboardType={keyboardType}
      />
    </View>
  )
}

function inkColor(mode: string) {
  return mode === 'dark' ? '#EEF1FA' : '#0F1F2E'
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = inkColor(mode)
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const card = dark ? '#141B31' : '#FFFFFF'
  const line = dark ? '#27304E' : '#E3E8EF'
  const chip = dark ? '#1E2745' : '#F3F1EC'
  const alert = dark ? '#F2A7A0' : '#B3261E'
  return {
    page: { flex: 1, backgroundColor: pageBackground(mode) },
    content: { paddingHorizontal: 12 },
    inner: { width: '100%', maxWidth: 680, alignSelf: 'center' },
    hidden: { display: 'none' },
    card: { backgroundColor: card, borderWidth: 1, borderColor: line, borderRadius: 20, marginTop: 10 },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
    cardIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: chip },
    cardText: { flex: 1, minWidth: 0 },
    cardTitle: { fontFamily: 'Figtree_700Bold', fontSize: 15.5, color: ink },
    cardSummary: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, color: muted, marginTop: 1 },
    cardBody: { paddingHorizontal: 14, paddingBottom: 14 },
    contactFields: { marginTop: 12 },
    contactNote: { marginTop: 8 },
    hintGap: { marginBottom: 10 },
    headerBleed: { marginHorizontal: -12, marginBottom: 4 },
    gate: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
    gateTitle: { fontFamily: 'Newsreader_600SemiBold', fontSize: 22, color: ink, marginTop: 4 },
    gateBody: { fontFamily: 'Figtree_500Medium', fontSize: 13, color: muted, textAlign: 'center', lineHeight: 19 },
    lead: { fontFamily: 'Figtree_500Medium', fontSize: 13, color: muted, lineHeight: 19, marginHorizontal: 4, marginBottom: 4 },
    section: {
      fontFamily: 'Figtree_700Bold',
      fontSize: 12,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: muted,
      marginTop: 18,
      marginBottom: 8,
      marginHorizontal: 4,
    },
    field: { marginBottom: 10 },
    label: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: ink, marginBottom: 5, marginHorizontal: 4 },
    requiredMark: { color: alert },
    input: {
      borderWidth: 1,
      borderColor: line,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      backgroundColor: dark ? '#0F152A' : '#F7F5F1',
      color: ink,
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
    },
    inputMultiline: { minHeight: 76, textAlignVertical: 'top' },
    row: { flexDirection: 'row', gap: 8 },
    half: { flex: 1 },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: muted, lineHeight: 17, marginHorizontal: 4 },
    locationBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 999,
      backgroundColor: chip,
      marginBottom: 6,
    },
    locationBtnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: ink },
    photoActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
    photoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 999,
      backgroundColor: chip,
    },
    photoBtnDisabled: { opacity: 0.45 },
    photoBtnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: ink },
    photoCount: { marginLeft: 'auto', marginRight: 4, fontFamily: 'Figtree_700Bold', fontSize: 12, color: muted },
    thumbRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    thumbWrap: { position: 'relative' },
    thumb: { width: 72, height: 72, borderRadius: 14, backgroundColor: chip },
    slotRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5 },
    slotName: { width: 64, fontFamily: 'Figtree_700Bold', fontSize: 13, color: ink },
    slotCell: { flex: 1 },
    slotHead: {
      flex: 1,
      fontFamily: 'Figtree_700Bold',
      fontSize: 11,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: muted,
    },
    compact: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      height: 36,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: line,
      backgroundColor: dark ? '#0F152A' : '#F7F5F1',
      paddingLeft: 6,
    },
    compactHour: { width: 26, padding: 0, textAlign: 'center', fontFamily: 'Figtree_700Bold', fontSize: 15 },
    compactMinute: { width: 26, padding: 0, textAlign: 'center', fontFamily: 'Figtree_700Bold', fontSize: 15 },
    compactColon: { fontFamily: 'Figtree_700Bold', fontSize: 15 },
    compactPeriod: { paddingHorizontal: 7, paddingVertical: 8 },
    compactPeriodText: { fontFamily: 'Figtree_700Bold', fontSize: 12 },
    timeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: 6 },
    maghribName: { width: 72, fontFamily: 'Figtree_700Bold', fontSize: 13, color: ink },
    timeName: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: ink },
    jumaWrap: { marginTop: 14, paddingTop: 6, borderTopWidth: 1, borderTopColor: line },
    jumaBlock: { paddingVertical: 8 },
    jumaBlockBorder: { borderTopWidth: 1, borderTopColor: line },
    jumaHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
    jumaRemove: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#1E2745' : '#EFECE6' },
    // Three times in a row; on a narrow phone the last one moves to the next line.
    jumaCells: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 8, marginTop: 6 },
    jumaCell: { gap: 4 },
    jumaCellHead: { fontFamily: 'Figtree_700Bold', fontSize: 10.5, letterSpacing: 0.6, textTransform: 'uppercase', color: muted },
    jumaAdd: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 6,
      marginBottom: 8,
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: line,
    },
    jumaAddText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: ink },
    timeChip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      height: 40,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: line,
      backgroundColor: dark ? '#0F152A' : '#F7F5F1',
      paddingLeft: 8,
    },
    timeInput: { flex: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 14, paddingVertical: 0 },
    periodBtn: { paddingHorizontal: 8, paddingVertical: 8 },
    periodText: { fontFamily: 'Figtree_700Bold', fontSize: 12 },
    offsetCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
    offsetInput: {
      width: 42,
      height: 40,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: line,
      backgroundColor: dark ? '#0F152A' : '#F7F5F1',
      textAlign: 'center',
      fontFamily: 'Figtree_700Bold',
      fontSize: 15,
      paddingVertical: 0,
    },
    offsetUnit: { flex: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 11, color: muted, lineHeight: 13 },
    facilityLabel: { marginTop: 16 },
    // Rows with switches: two columns when the form is wide, one on a phone. The -1 hides the first rows' top lines.
    facilityWrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, marginTop: -1, marginBottom: 14, overflow: 'hidden' },
    facility: {
      flexGrow: 1,
      flexBasis: 240,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 9,
      paddingHorizontal: 4,
      borderTopWidth: 1,
      borderTopColor: line,
    },
    facilityPressed: { opacity: 0.7 },
    facilityIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: chip },
    facilityText: { flex: 1, minWidth: 0, fontFamily: 'Figtree_600SemiBold', fontSize: 14, color: ink },
    switch: { width: 42, height: 24, borderRadius: 12, padding: 3, backgroundColor: dark ? '#2A3352' : '#D9DEE4' },
    switchOn: { backgroundColor: ink },
    knob: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFFFFF' },
    knobOn: { marginLeft: 18, backgroundColor: dark ? '#0F152A' : '#FFFFFF' },
    thumbRemove: {
      position: 'absolute',
      top: -5,
      right: -5,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: ink,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryBtn: {
      marginTop: 16,
      backgroundColor: ink,
      borderRadius: 999,
      paddingVertical: 14,
      paddingHorizontal: 20,
      alignItems: 'center',
    },
    primaryBtnBusy: { opacity: 0.7 },
    primaryBtnText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: dark ? '#0F1F2E' : '#FFFFFF' },
    error: { fontFamily: 'Figtree_600SemiBold', color: alert, fontSize: 12.5, marginTop: 12, lineHeight: 18, marginHorizontal: 4 },
    successCard: {
      alignItems: 'center',
      gap: 6,
      padding: 20,
      borderRadius: 20,
      backgroundColor: card,
      borderWidth: 1,
      borderColor: line,
    },
    successTitle: { fontFamily: 'Newsreader_600SemiBold', fontSize: 22, color: ink },
    successBody: { fontFamily: 'Figtree_500Medium', fontSize: 13, color: muted, textAlign: 'center', lineHeight: 18 },
    requestCard: {
      backgroundColor: card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: line,
      padding: 14,
      marginBottom: 8,
    },
    requestHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    requestName: { flex: 1, fontFamily: 'Figtree_700Bold', fontSize: 15, color: ink },
    requestMeta: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, color: muted, marginTop: 2, lineHeight: 17 },
    requestNote: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, color: ink, marginTop: 6, fontStyle: 'italic' },
    statusPill: {
      overflow: 'hidden',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      fontFamily: 'Figtree_700Bold',
      fontSize: 11,
      color: ink,
      backgroundColor: chip,
    },
    statusApproved: { color: dark ? '#0F1F2E' : '#FFFFFF', backgroundColor: ink },
    statusRejected: { color: alert, backgroundColor: dark ? '#3A1F1D' : '#FBE9E7' },
    statusNeedsInfo: { color: dark ? '#F2C97A' : '#70470A', backgroundColor: dark ? '#40310F' : '#FBEDD3' },
    cardAsked: { borderWidth: 2, borderColor: dark ? '#C98D2E' : '#E1A43B', backgroundColor: dark ? '#221C10' : '#FFF8EC' },
    askedTag: { fontFamily: 'Figtree_700Bold', fontSize: 11.5, color: dark ? '#F2C97A' : '#8A5A12' },
    askCard: {
      marginTop: 10,
      padding: 14,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: dark ? '#5A4416' : '#F1D9A6',
      backgroundColor: dark ? '#221C10' : '#FFF8EC',
    },
    askHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 6 },
    askTitle: { flex: 1, minWidth: 0, fontFamily: 'Figtree_700Bold', fontSize: 15, color: ink },
    askCancel: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: dark ? '#F2C97A' : '#8A5A12' },
    askMessage: {
      marginTop: 10,
      padding: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: dark ? '#5A4416' : '#F1D9A6',
      backgroundColor: dark ? '#221C10' : '#FFF8EC',
    },
    askText: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 19, color: ink },
    askStrong: { fontFamily: 'Figtree_700Bold' },
    askNote: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 19, color: ink, marginTop: 4, fontStyle: 'italic' },
  }
})
