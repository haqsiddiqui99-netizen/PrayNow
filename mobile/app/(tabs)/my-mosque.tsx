import { Ionicons } from '@expo/vector-icons'
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio'
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AdminRoleCard } from '@/src/components/AdminRoleCard'
import { showToast } from '@/src/components/AppToast'
import { AzanDoneNotice, GiveAgainButton, GiveAgainDialog } from '@/src/components/AzanDone'
import { GroupMessageCard, MosqueWeekCard, ReachNotesSwitch, useMosqueWeek } from '@/src/components/MosqueReachParts'
import { CertificateCard, useMyCertificate } from '@/src/components/CertificateCard'
import { GradientFill } from '@/src/components/GradientFill'
import { MadhabSelect } from '@/src/components/MadhabSelect'
import { MosqueAnnouncement } from '@/src/components/MosqueAnnouncement'
import { MineMenu, MinePageHeader, type MineRow } from '@/src/components/MineMenu'
import { ImamBox, SetupChecklist } from '@/src/components/SetupChecklist'
import { hasTimes, TimesCheckCard, timesDue } from '@/src/components/TimesCheck'
import { EidTimesManager } from '@/src/components/EidTimesManager'
import { ImamQuestionsManager } from '@/src/components/ImamQuestionsManager'
import { NikahManager } from '@/src/components/NikahManager'
import { ClassesManager } from '@/src/components/ClassesManager'
import { RamadanBoardManager, ramadanSoon } from '@/src/components/RamadanBoardManager'
import { TimeReports } from '@/src/components/TimeReports'
import { MosqueCorrectionsManager } from '@/src/components/MosqueCorrectionsManager'
import { MosqueEventsManager } from '@/src/components/MosqueEventsManager'
import { MosqueJanazaManager } from '@/src/components/MosqueJanazaManager'
import { MosqueDonationDetails, type DonationSetup } from '@/src/components/MosqueDonationDetails'
import { MosqueDonationsManager } from '@/src/components/MosqueDonationsManager'
import { MosqueTeamManager } from '@/src/components/MosqueTeamManager'
import { OnAirNotice } from '@/src/components/OnAirNotice'
import { MosqueNeedsManager } from '@/src/components/MosqueNeeds'
import { TabLiveButton } from '@/src/components/MosqueTabCard'
import { CompactTime, JumaTimeFields, PrayerTimeFields, useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { VoiceNotePlayer } from '@/src/components/VoiceNotePlayer'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useEid } from '@/src/hooks/useEid'
import { useAzanBroadcast } from '@/src/hooks/useAzanBroadcast'
import { useMosqueAnnouncement } from '@/src/hooks/useMosqueAnnouncement'
import { useLiveSession } from '@/src/hooks/useLiveAzanSession'
import {
  fetchManagerMosques,
  postMosqueAnnouncement,
  sendAzanAlert,
  updateAssignedMosque,
  updateManagerMosqueTimings,
  updateMosqueTaraweeh,
} from '@/src/services/api'
import { fetchManagerWaiting, MINE_PAGES, type ManagerWaiting, type MinePage } from '@/src/services/managerWaiting'
import type { SetupId } from '@/src/services/mosqueSetup'
import { recordingToBase64 } from '@/src/services/islamicChat'
import { refreshLiveSessions } from '@/src/store/liveAzanSessions'
import type { BroadcastPrayer, JumaSession, Mosque, MosqueTimings, PrayerName, TaraweehSettings } from '@/src/types'
import { PERMISSIONS, can, permissionLabel } from '@/src/utils/adminAccess'
import { adminRoleLabel, splitRoles } from '@/src/utils/adminRoles'
import { isRetiredFacility, renderFacilityIcon } from '@/src/utils/facilities'
import { getMosqueImams } from '@/src/utils/mosqueStaff'
import { getJumaSessions, toJumaTimingsPayload } from '@/src/utils/jumaTimings'
import { getCurrentPrayerForMosques, getLivePrayerInfo, isFriday } from '@/src/utils/prayerSchedule'
import { isMosqueAdmin } from '@/src/utils/roles'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
const TARAWEH_NIGHTS = [10, 15, 20, 27, 29] as const
const TARAWEH_RAKAHS = [8, 20] as const
const MAX_VOICE_MS = 120000
const SUGGESTED_FEATURES = [
  'Wudu Area',
  'Two-wheeler parking',
  'Four-wheeler parking',
  'Washroom',
  'Women section',
  'Wheelchair access',
  'Chairs available',
  'Drinking water',
  'AC',
]
const DEFAULT_TARAWEH: TaraweehSettings = {
  enabled: false,
  startTime: '8:45 PM',
  nights: 27,
  rakahs: 20,
  night: 1,
}

const F = {
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  heavy: 'Figtree_800ExtraBold',
  display: 'Newsreader_600SemiBold',
} as const

type FeatureRow = { name: string; enabled: boolean }

function featureRows(mosque: Mosque): FeatureRow[] {
  const options = (mosque.featureOptions?.length ? mosque.featureOptions : mosque.facilities || []).filter(
    (name) => !isRetiredFacility(name),
  )
  const enabled = new Set(mosque.facilities || [])
  const allOn = !mosque.featureOptions?.length
  return options.map((name) => ({ name, enabled: allOn || enabled.has(name) }))
}

function clockParts(value: string) {
  const match = (value || '').trim().match(/^(.*?)\s*(AM|PM)$/i)
  if (!match) return { time: value || '—', mer: '' }
  return { time: match[1], mer: match[2].toUpperCase() }
}

function prayerIcon(name: BroadcastPrayer) {
  if (name === 'Fajr') return 'cloudy-night-outline' as const
  if (name === 'Dhuhr') return 'sunny-outline' as const
  if (name === 'Asr') return 'partly-sunny-outline' as const
  if (name === 'Maghrib') return 'moon-outline' as const
  return 'moon' as const
}

function formatMs(ms: number) {
  const total = Math.floor(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function Switch({ on, onPress, label }: { on: boolean; onPress: () => void; label: string }) {
  const styles = useStyles()
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={[styles.sw, on && styles.swOn]}>
      <View style={[styles.swKnob, on && styles.swKnobOn]} />
    </Pressable>
  )
}

function Panel({ children }: { children: React.ReactNode }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const dark = mode === 'dark'
  return (
    <View style={styles.panel}>
      <GradientFill colors={dark ? ['#18213D', '#121930'] : ['#FBFBFC', '#F2F3F6']} vertical />
      {children}
    </View>
  )
}

export default function MyMosqueTab() {
  const styles = useStyles()
  const [donationSetup, setDonationSetup] = useState<DonationSetup>('none')
  const { mode, colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const { prayerName, placeName, mosqueName, t, facilityName, digits } = useLanguage()
  const muted = mode === 'dark' ? '#BDC7E3' : '#5A6676'
  const ink = mode === 'dark' ? '#EEF1FA' : '#0F1F2E'
  const onInk = mode === 'dark' ? '#0F1F2E' : '#FFFFFF'

  const router = useRouter()
  const navigation = useNavigation()
  const params = useLocalSearchParams<{ open?: string }>()
  const { data: moon } = useEid()
  const scroller = useRef<ScrollView>(null)
  const target = useRef<SetupId | null>(null)
  /** The page open from the menu, or null for the menu itself. */
  const [open, setOpen] = useState<MinePage | null>(null)
  const [visit, setVisit] = useState(0)
  const [waiting, setWaiting] = useState<ManagerWaiting>({})

  const [mosque, setMosque] = useState<Mosque | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => new Date())

  const [alertOn, setAlertOn] = useState(false)
  const [alertNote, setAlertNote] = useState('')

  const [timings, setTimings] = useState<MosqueTimings | null>(null)
  const [maghribOffset, setMaghribOffset] = useState('')
  const [jumaSessions, setJumaSessions] = useState<JumaSession[]>([{ azan: '', khutba: '', namaz: '' }])
  const [taraweeh, setTaraweeh] = useState<TaraweehSettings>(DEFAULT_TARAWEH)
  const [editing, setEditing] = useState(false)
  const [savingTimes, setSavingTimes] = useState(false)
  const [timesNote, setTimesNote] = useState('')

  const [features, setFeatures] = useState<FeatureRow[]>([])
  const [featureDraft, setFeatureDraft] = useState('')
  const [featureNote, setFeatureNote] = useState('')
  const [schoolNote, setSchoolNote] = useState('')

  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [voiceUri, setVoiceUri] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [recordMs, setRecordMs] = useState(0)
  const [sending, setSending] = useState(false)
  const [messageNote, setMessageNote] = useState('')
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const recordTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const recordStarted = useRef(0)

  const { certificate, reload: reloadCertificate } = useMyCertificate(mosque ? String(mosque.id) : undefined, open)
  const { week, setNotes } = useMosqueWeek(mosque ? String(mosque.id) : undefined)
  const broadcast = useAzanBroadcast(mosque?.id, can(mosque, 'azan'))
  const announcement = useMosqueAnnouncement(can(mosque, 'messages') ? mosque?.id : undefined, broadcast.live)
  const listeners = useLiveSession(mosque?.id || '')?.listeners ?? 0

  const applyMosque = useCallback((next: Mosque) => {
    // Saving returns the mosque without this person's access, which must not open anything.
    setMosque((prev) => ({ ...next, myAccess: next.myAccess ?? (prev?.id === next.id ? prev.myAccess : undefined) }))
    setTimings(next.timings)
    setMaghribOffset(next.maghribOffsetMinutes == null ? '' : String(next.maghribOffsetMinutes))
    setJumaSessions(getJumaSessions(next.jumaTimings, next.timings?.Dhuhr?.azan || ''))
    setTaraweeh({ ...DEFAULT_TARAWEH, ...next.taraweeh })
    setFeatures(featureRows(next))
  }, [])

  const mosqueId = mosque?.id
  const loadWaiting = useCallback(async () => {
    if (!mosqueId) return
    try {
      setWaiting(await fetchManagerWaiting(mosqueId))
    } catch {
      // The menu works without the numbers.
    }
  }, [mosqueId])

  const load = useCallback(async () => {
    setError('')
    try {
      const [list] = await Promise.all([fetchManagerMosques(), refreshLiveSessions()])
      const next = Array.isArray(list) ? list.filter(Boolean) : []
      if (next[0]) applyMosque(next[0])
      else setMosque(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('admin.loadFail'))
    } finally {
      setLoading(false)
    }
  }, [applyMosque])

  useFocusEffect(
    useCallback(() => {
      if (!isMosqueAdmin(user)) return undefined
      void load()
      void broadcast.syncLive()
      void announcement.reload()
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') void refreshLiveSessions()
      }, 5000)
      return () => clearInterval(timer)
    }, [announcement.reload, broadcast.syncLive, load, user]),
  )

  // Asked again when a page opens or closes: something there may have been answered.
  useFocusEffect(
    useCallback(() => {
      void loadWaiting()
    }, [loadWaiting, open]),
  )

  // A notification can open its page straight away.
  useEffect(() => {
    const wanted = MINE_PAGES.find((id) => id === params.open)
    if (!params.open) return
    if (wanted) {
      setOpen(wanted)
      // The page may be open already, without the new request.
      setVisit((n) => n + 1)
    }
    router.setParams({ open: undefined })
  }, [params.open, router])

  useEffect(() => {
    if (!target.current) scroller.current?.scrollTo({ y: 0, animated: false })
  }, [open])

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!broadcast.live) setAlertOn(false)
  }, [broadcast.live])

  useEffect(
    () => () => {
      if (recordTimer.current) clearInterval(recordTimer.current)
    },
    [],
  )

  const focus: PrayerName = getCurrentPrayerForMosques(now)?.name ?? getLivePrayerInfo(now).next.name
  const selected = focus as BroadcastPrayer

  // A note about one prayer's alert must not stay for the next.
  useEffect(() => setAlertNote(''), [selected])

  const selectedTimes = (() => {
    if (!timings) return { azan: '—', jamat: '—' }
    if (selected === 'Taraweeh') return { azan: taraweeh.startTime, jamat: taraweeh.startTime }
    const friday = selected === 'Dhuhr' && isFriday(now)
    return {
      azan: friday && jumaSessions[0]?.azan ? jumaSessions[0].azan : timings[selected]?.azan || '—',
      jamat: friday && jumaSessions[0]?.namaz ? jumaSessions[0].namaz : timings[selected]?.jamat || '—',
    }
  })()
  // While an azan is on air, that is the news; what was done before it can wait.
  const quiet = !broadcast.live && !broadcast.other
  const azanGiven = quiet ? broadcast.givenFor(selected) : null
  const azanAlerted = quiet && !azanGiven ? broadcast.alertedFor(selected) : null
  const azanClock = clockParts(selectedTimes.azan)
  const jamatClock = clockParts(selectedTimes.jamat)

  const toggleAlert = async () => {
    if (!mosque) return
    if (alertOn) {
      setAlertOn(false)
      setAlertNote('')
      return
    }
    setAlertOn(true)
    setAlertNote(t('admin.alerting'))
    try {
      const result = await sendAzanAlert(mosque.id, selected, prayerName(selected))
      await broadcast.loadDone()
      setAlertOn(false)
      // The "already alerted" note takes the hint's place, so the count shows as a toast.
      setAlertNote('')
      showToast(result.notified === 1 ? t('admin.toldOne') : t('admin.toldMany', { count: result.notified }))
    } catch (e) {
      setAlertOn(false)
      setAlertNote(e instanceof Error ? e.message : t('admin.alertFail'))
      // Another admin may have sent it a moment ago; then the note says who.
      void broadcast.loadDone()
    }
  }

  const startRecording = async () => {
    setMessageNote('')
    const permission = await requestRecordingPermissionsAsync()
    if (!permission.granted) {
      setMessageNote(t('admin.micAllow'))
      return
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      recorder.record()
      setVoiceUri(null)
      setRecording(true)
      setRecordMs(0)
      recordStarted.current = Date.now()
      recordTimer.current = setInterval(() => {
        const elapsed = Date.now() - recordStarted.current
        setRecordMs(elapsed)
        if (elapsed >= MAX_VOICE_MS) void stopRecording()
      }, 250)
    } catch {
      setMessageNote(t('admin.micFail'))
    }
  }

  const stopRecording = async () => {
    if (recordTimer.current) {
      clearInterval(recordTimer.current)
      recordTimer.current = null
    }
    setRecording(false)
    try {
      if (recorder.isRecording || recorder.getStatus().isRecording) await recorder.stop()
      setVoiceUri(recorder.uri ?? null)
    } catch {
      setMessageNote(t('admin.recordFail'))
    } finally {
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
    }
  }

  const openPage = (next: MinePage) => {
    Keyboard.dismiss()
    setOpen(next)
  }
  const closePage = () => {
    Keyboard.dismiss()
    target.current = null
    if (recording) void stopRecording()
    setOpen(null)
  }
  /** Opens the page where a missing detail is added, at the right box. */
  const addMissing = (id: SetupId) => {
    if (id === 'times' || id === 'juma') {
      setEditing(true)
      setTimesNote('')
      openPage('times')
      return
    }
    target.current = id
    openPage('details')
    // Boxes above it may still load and push it down; after that the page stays where the person scrolls.
    setTimeout(() => {
      if (target.current === id) target.current = null
    }, 1500)
  }
  const placeAt = (id: SetupId) => (event: LayoutChangeEvent) => {
    if (target.current === id) scroller.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - insets.top), animated: false })
  }
  const goBack = useRef(closePage)
  goBack.current = closePage

  // The phone's back button, and a second tap on the tab, lead to the menu.
  useFocusEffect(
    useCallback(() => {
      if (open === null) return undefined
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        goBack.current()
        return true
      })
      const tabs = navigation as unknown as { addListener: (type: 'tabPress', fn: () => void) => () => void }
      const stop = tabs.addListener('tabPress', () => goBack.current())
      return () => {
        back.remove()
        stop()
      }
    }, [navigation, open]),
  )

  const sendMessage = async () => {
    if (!mosque) return
    if (!title.trim() && !message.trim() && !voiceUri) {
      setMessageNote(t('admin.needMessage'))
      return
    }
    setSending(true)
    setMessageNote('')
    try {
      const voice = voiceUri ? await recordingToBase64(voiceUri) : null
      const result = await postMosqueAnnouncement(mosque.id, {
        title: title.trim(),
        body: message.trim(),
        ...(voice ? { audioBase64: voice.audioBase64, mime: voice.mime } : {}),
      })
      setTitle('')
      setMessage('')
      setVoiceUri(null)
      setMessageNote(result.notified === 1 ? t('admin.sentOne') : t('admin.sentMany', { count: result.notified }))
    } catch (e) {
      setMessageNote(e instanceof Error ? e.message : t('admin.sendFail'))
    } finally {
      setSending(false)
    }
  }

  const cancelEdit = () => {
    if (mosque) applyMosque(mosque)
    setEditing(false)
    setTimesNote('')
  }

  const saveTimes = async () => {
    if (!mosque || !timings) return
    setSavingTimes(true)
    setTimesNote('')
    try {
      const nextTaraweeh = { ...taraweeh, night: Math.min(taraweeh.nights, Math.max(1, taraweeh.night)) }
      await updateMosqueTaraweeh(mosque.id, nextTaraweeh)
      const saved = await updateManagerMosqueTimings(mosque.id, {
        timings,
        maghribOffsetMinutes: maghribOffset === '' ? null : Number(maghribOffset),
        jumaTimings: toJumaTimingsPayload(jumaSessions),
      })
      applyMosque({ ...saved, taraweeh: nextTaraweeh })
      setEditing(false)
      setTimesNote(t('admin.savedNote'))
      void reloadCertificate()
    } catch (e) {
      setTimesNote(e instanceof Error ? e.message : t('admin.timesFail'))
    } finally {
      setSavingTimes(false)
    }
  }

  const saveTyped = useSaveAfterTyping(() => void saveTimes())

  const setTime = (prayer: PrayerName, slot: 'azan' | 'jamat', next: string) =>
    setTimings((prev) =>
      prev && { ...prev, [prayer]: { ...prev[prayer], [slot]: next, ...(slot === 'azan' ? { start: next } : null) } },
    )

  const saveFeatures = async (next: FeatureRow[], changeNote: string) => {
    if (!mosque) return
    const previous = features
    setFeatures(next)
    try {
      const saved = await updateAssignedMosque(mosque.id, {
        facilities: next.filter((row) => row.enabled).map((row) => row.name),
        featureOptions: next.map((row) => row.name),
      })
      // Merge only the feature fields: swapping the whole mosque re-renders every panel and flashes the screen.
      setMosque((prev) => (prev ? { ...prev, facilities: saved.facilities, featureOptions: saved.featureOptions } : saved))
      const rows = featureRows(saved)
      setFeatures((current) => (JSON.stringify(current) === JSON.stringify(rows) ? current : rows))
      setFeatureNote(changeNote)
    } catch (e) {
      setFeatures(previous)
      setFeatureNote(e instanceof Error ? e.message : t('admin.featureFail'))
    }
  }

  const saveSchool = async (sect: string) => {
    if (!mosque) return
    const previous = mosque.sect
    setSchoolNote('')
    setMosque((prev) => (prev ? { ...prev, sect } : prev))
    try {
      await updateAssignedMosque(mosque.id, { sect })
      setSchoolNote(t('maslak.saved'))
    } catch (e) {
      setMosque((prev) => (prev ? { ...prev, sect: previous } : prev))
      setSchoolNote(e instanceof Error && e.message ? e.message : t('maslak.saveFail'))
    }
  }

  const addFeature = (name: string) => {
    const trimmed = name.trim()
    if (!trimmed || features.some((row) => row.name.toLowerCase() === trimmed.toLowerCase())) return
    setFeatureDraft('')
    void saveFeatures([...features, { name: trimmed, enabled: true }], t('admin.featureAdded', { name: facilityName(trimmed) }))
  }

  if (!isMosqueAdmin(user)) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>{t('admin.notAdmin')}</Text>
      </View>
    )
  }

  const suggestions = SUGGESTED_FEATURES.filter(
    (name) => !features.some((row) => row.name.toLowerCase() === name.toLowerCase()),
  )

  const mayAzan = can(mosque, 'azan')
  const mayMessage = can(mosque, 'messages')
  const mayTimes = can(mosque, 'times')
  const mayBoard = can(mosque, 'board')
  const mayDonations = can(mosque, 'donations')
  const isMain = Boolean(mosque?.myAccess?.isMain)
  const myRole = adminRoleLabel(mosque?.myAccess?.role, t)
  // Questions to the imam are for the imam alone, not for the mosque's other admins.
  const isImam = splitRoles(mosque?.myAccess?.role).includes('imam')
  const closed = PERMISSIONS.filter((p) => !can(mosque, p))

  // Only what this person may do. The numbers come from the server; due times are known here.
  const rows: MineRow[] = [
    { id: 'times' as const, label: 'mine.times' as const, icon: 'time-outline' as const, show: mayTimes, count: mosque && (timesDue(mosque) || (certificate?.due && certificate.days > 0 && hasTimes(mosque))) ? 1 : 0 },
    {
      id: 'news' as const,
      label: !mayBoard ? ('admin.message' as const) : mayMessage ? ('mine.news' as const) : ('mine.notices' as const),
      icon: 'megaphone-outline' as const,
      show: mayMessage || mayBoard,
      count: 0,
    },
    { id: 'classes' as const, label: 'class.manage' as const, icon: 'school-outline' as const, show: mayBoard, count: waiting.classes ?? 0 },
    { id: 'ask' as const, label: 'imam.questions' as const, icon: 'chatbubble-ellipses-outline' as const, show: isImam, count: waiting.ask ?? 0 },
    { id: 'nikah' as const, label: 'nikah.word' as const, icon: 'heart-outline' as const, show: mayBoard, count: waiting.nikah ?? 0 },
    { id: 'ramadan' as const, label: 'board.title' as const, icon: 'moon-outline' as const, show: mayBoard && ramadanSoon(moon?.ramadan), count: waiting.ramadan ?? 0 },
    {
      id: 'donations' as const,
      label: mayBoard ? ('mine.donations' as const) : ('mine.donationsOnly' as const),
      icon: 'wallet-outline' as const,
      // Without Donations, only for someone asked to confirm the account.
      show: mayDonations || mayBoard || waiting.confirmAccount === true,
      count: waiting.donations ?? 0,
    },
    {
      id: 'details' as const,
      label: isMain ? ('mine.detailsTeam' as const) : ('mine.details' as const),
      icon: 'business-outline' as const,
      show: mayBoard || mayTimes || isMain,
      count: waiting.details ?? 0,
    },
  ].filter((row) => row.show)
  const shown = rows.find((row) => row.id === open)
  const page = shown?.id ?? null

  return (
    <ScrollView
      ref={scroller}
      style={styles.page}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: insets.bottom + 110 }}>
      {loading && !mosque ? <ActivityIndicator color={ink} style={{ marginTop: 40 }} /> : null}
      {!loading && !mosque ? <Text style={styles.muted}>{t('admin.noneLogin')}</Text> : null}
      {error ? <Text style={styles.warn}>{error}</Text> : null}

      {mosque && timings ? (
        <>
          {page && shown ? (
            <MinePageHeader label={shown.label} mosqueName={mosqueName(mosque)} onBack={closePage} />
          ) : (
          <View style={styles.header}>
            <Text style={styles.kicker}>{t('admin.yours')}</Text>
            <Text style={styles.name} numberOfLines={2}>
              {mosqueName(mosque)}
            </Text>
            {isMain || myRole ? (
              <Text style={styles.sectionSub}>{isMain ? t('access.youAreMain') : t('access.youAre', { role: myRole })}</Text>
            ) : null}
          </View>
          )}

          {/* The microphone can still be on while another page is open. */}
          {page && (broadcast.live || announcement.phase === 'live' || announcement.phase === 'starting') ? (
            <Pressable onPress={closePage} accessibilityRole="button" style={styles.onAir}>
              <View style={styles.recDot} />
              <Text style={styles.onAirText}>{t('mine.onAir')}</Text>
            </Pressable>
          ) : null}

          {page === null ? (
            <>
          <MosqueWeekCard week={week} Box={Panel} />
          {/* Azan */}
          {mayAzan || mayMessage ? (
          <Panel>
            <View style={styles.pTop}>
              <View style={[styles.pIcon, broadcast.live && styles.pIconLive]}>
                <Ionicons name={prayerIcon(selected)} size={18} color={broadcast.live ? '#C2321F' : mode === 'dark' ? '#EEF1FA' : '#0F1F2E'} />
              </View>
              <View style={styles.pTitle}>
                <Text style={styles.pName} numberOfLines={1}>
                  {prayerName(selected)}
                </Text>
                <Text style={styles.pSub} numberOfLines={1}>
                  {digits(azanClock.time)}
                  {azanClock.mer ? ` ${azanClock.mer}` : ''} {t('mosque.azan')} · {digits(jamatClock.time)}
                  {jamatClock.mer ? ` ${jamatClock.mer}` : ''} {t('mosque.namaz')}
                </Text>
              </View>
              {mayAzan && !azanGiven && !azanAlerted ? (
              <View style={[styles.alertPill, alertOn && styles.alertPillOn]}>
                <Ionicons
                  name={alertOn ? 'notifications' : 'notifications-outline'}
                  size={14}
                  color={alertOn ? ink : muted}
                />
                <Text style={[styles.alertText, alertOn && styles.alertTextOn]}>{(alertOn ? t('admin.stateOn') : t('admin.stateOff')).toUpperCase()}</Text>
                <Switch on={alertOn} onPress={() => void toggleAlert()} label={t('admin.alertSwitch')} />
              </View>
              ) : null}
            </View>
            {mayAzan && azanGiven ? <AzanDoneNotice done={azanGiven} kind="given" /> : null}
            {mayAzan && azanAlerted ? <AzanDoneNotice done={azanAlerted} kind="alerted" /> : null}
            {mayAzan && !azanGiven && !azanAlerted ? (
              <Text style={styles.hint}>
                {alertNote || t('admin.alertHint')}
              </Text>
            ) : null}
            {broadcast.other ? <OnAirNotice onAir={broadcast.other} /> : null}

            {/* One microphone: no azan button while the announcement uses it. */}
            {mayAzan && azanGiven && announcement.phase === 'idle' ? (
              <GiveAgainButton disabled={broadcast.busy} onPress={() => void broadcast.onStart(selected)} />
            ) : mayAzan && !broadcast.other && announcement.phase === 'idle' ? (
            <View style={styles.liveWrap}>
              <TabLiveButton
                isPlaying={broadcast.live}
                listeners={listeners}
                azanTime={selectedTimes.azan}
                countdown
                title={broadcast.busy ? t('admin.wait') : broadcast.stopsIn != null ? digits(t('cast.stopsIn', { count: broadcast.stopsIn })) : broadcast.live ? t('admin.live') : t('admin.startAzan', { name: prayerName(selected) })}
                icon={broadcast.live ? 'stop' : 'mic'}
                actionLabel={broadcast.live ? t('admin.stopLive') : t('admin.startAzan', { name: prayerName(selected) })}
                onPress={() => {
                  if (broadcast.busy) return
                  void (broadcast.live ? broadcast.onStop() : broadcast.onStart(selected))
                }}
              />
            </View>
            ) : null}
            <GiveAgainDialog done={broadcast.askAgain} onCancel={broadcast.cancelAgain} onConfirm={broadcast.confirmAgain} />
            {announcement.phase === 'idle' && (broadcast.live || broadcast.hint) ? (
              <Text style={styles.hint}>{broadcast.live ? t('cast.autoNote') : broadcast.hint}</Text>
            ) : null}
            {broadcast.error ? <Text style={styles.warn}>{broadcast.error}</Text> : null}
            {broadcast.busy || !mayMessage ? null : (
              <MosqueAnnouncement control={announcement} azanLive={broadcast.live || broadcast.other !== null} listeners={listeners} />
            )}
          </Panel>
          ) : null}

              <GroupMessageCard key={`group-${mosque.id}`} mosque={mosque} Box={Panel} />

              {waiting.setup?.some((item) => !item.done) ? (
                <Panel>
                  <SetupChecklist
                    mosqueId={mosque.id}
                    items={waiting.setup}
                    onAdd={addMissing}
                    onChanged={() => void loadWaiting()}
                  />
                </Panel>
              ) : null}

              {rows.length ? (
                <Panel>
                  <MineMenu rows={rows} onOpen={openPage} />
                </Panel>
              ) : null}
              {mayTimes && hasTimes(mosque) ? (
                <CertificateCard certificate={certificate} mosqueName={mosqueName(mosque)} onCheck={() => openPage('times')} Box={Panel} />
              ) : null}
              {week && week.notes !== null ? (
                <ReachNotesSwitch key={`notes-${mosque.id}`} mosqueId={String(mosque.id)} on={week.notes} onChanged={setNotes} Box={Panel} />
              ) : null}
          {closed.length ? (
            <Text style={[styles.hint, styles.closed]}>
              {t('access.notShown', { list: closed.map((p) => t(permissionLabel(p))).join(', ') })}
            </Text>
          ) : null}
          {user?.role === 'mosque_manager' ? <AdminRoleCard mosque={mosque} /> : null}
            </>
          ) : null}

          {page === 'times' ? (
            <Fragment key={visit}>
          {mayTimes && !editing ? (
            <TimesCheckCard
              key={`check-${mosque.id}`}
              mosque={mosque}
              ask={certificate?.due === true}
              onChecked={(timesCheckedAt) => {
                setMosque((prev) => (prev ? { ...prev, timesCheckedAt } : prev))
                void reloadCertificate()
              }}
              Box={Panel}
            />
          ) : null}

          {/* Prayer times */}
          {mayTimes ? (
          <Panel>
            <View style={styles.sectionHead}>
              <View style={styles.sectionTitleWrap}>
                <Text style={styles.sectionTitle}>{t('admin.prayerTimes')}</Text>
                <Text style={styles.sectionSub}>
                  {editing ? t('addMosque.timingsHint') : t('admin.todaySee')}
                </Text>
              </View>
              {editing ? (
                <View style={styles.editActions}>
                  <Pressable onPress={cancelEdit} hitSlop={6}>
                    <Text style={styles.cancelText}>{t('admin.cancel')}</Text>
                  </Pressable>
                  <Pressable style={styles.editBtn} disabled={savingTimes} onPress={saveTyped}>
                    <Ionicons name="checkmark" size={14} color={onInk} />
                    <Text style={styles.editBtnText}>{savingTimes ? t('admin.saving') : t('admin.save')}</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable style={styles.editBtn} onPress={() => setEditing(true)}>
                  <Ionicons name="create-outline" size={14} color={onInk} />
                  <Text style={styles.editBtnText}>{t('admin.edit')}</Text>
                </Pressable>
              )}
            </View>

            {editing ? (
              <View style={styles.timesEdit}>
                <PrayerTimeFields
                  timings={timings}
                  onTime={setTime}
                  maghribOffset={maghribOffset}
                  onMaghribOffset={setMaghribOffset}
                />
                <View style={styles.jumaEdit}>
                  <JumaTimeFields sessions={jumaSessions} onChange={setJumaSessions} />
                </View>
              </View>
            ) : (
              <>
                <View style={styles.rowHead}>
                  <Text style={styles.rowHeadName}>{t('admin.prayer')}</Text>
                  <Text style={styles.rowHeadTime}>{t('admin.azan')}</Text>
                  <Text style={styles.rowHeadTime}>{t('admin.namaz')}</Text>
                </View>
                {PRAYERS.map((name) => {
                  const active = name === focus
                  // A mosque that follows sunset has no typed Maghrib time, so show today's.
                  const today = name === 'Maghrib' ? mosque?.maghribToday : undefined
                  return (
                    <View key={name} style={styles.row}>
                      <Text style={[styles.rowName, active && styles.rowNow]} numberOfLines={1}>
                        {prayerName(name)}
                      </Text>
                      <Text style={[styles.rowTime, active && styles.rowNow]}>{today?.azan || timings[name].azan || '—'}</Text>
                      <Text style={[styles.rowTime, active && styles.rowNow]}>{today?.jamat || timings[name].jamat || '—'}</Text>
                    </View>
                  )
                })}

                <View style={styles.subHead}>
                  <Text style={styles.rowHeadName}>{t('admin.friday')}</Text>
                  <Text style={styles.jumaHead}>{t('admin.azan')}</Text>
                  <Text style={styles.jumaHead}>{t('admin.khutba')}</Text>
                  <Text style={styles.jumaHead}>{t('admin.namaz')}</Text>
                </View>
                {jumaSessions.map((session, index) => (
                  <View key={`juma-${index}`} style={styles.row}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {jumaSessions.length > 1 ? `Juma ${index + 1}` : 'Juma'}
                    </Text>
                    <Text style={styles.jumaTime}>{session.azan || '—'}</Text>
                    <Text style={styles.jumaTime}>{session.khutba || '—'}</Text>
                    <Text style={styles.jumaTime}>{session.namaz || '—'}</Text>
                  </View>
                ))}
              </>
            )}

            <View style={styles.subHead}>
              <Text style={styles.rowHeadName}>{t('admin.taraweeh')}</Text>
              {editing ? (
                <Switch
                  on={taraweeh.enabled}
                  onPress={() => setTaraweeh((prev) => ({ ...prev, enabled: !prev.enabled }))}
                  label={t('admin.taraweehSwitch')}
                />
              ) : null}
            </View>
            {!editing ? (
              <View style={styles.row}>
                <Text style={styles.rowName}>
                  {taraweeh.enabled
                    ? t('admin.nightLine', { night: taraweeh.night, nights: taraweeh.nights, rakahs: taraweeh.rakahs })
                    : t('admin.notRunning')}
                </Text>
                <Text style={styles.rowTime}>{taraweeh.enabled ? taraweeh.startTime : ''}</Text>
              </View>
            ) : taraweeh.enabled ? (
              <View style={styles.taraweehEdit}>
                <View style={styles.row}>
                  <Text style={[styles.rowName, styles.rowNameEdit]} numberOfLines={1}>
                    {t('admin.starts')}
                  </Text>
                  <View style={styles.editCells}>
                    <CompactTime
                      required
                      periodHint="PM"
                      label={t('admin.taraweehStart')}
                      value={taraweeh.startTime}
                      onChange={(startTime) => setTaraweeh((prev) => ({ ...prev, startTime }))}
                    />
                  </View>
                </View>
                <Text style={styles.fieldLabel}>{t('admin.nights')}</Text>
                <View style={styles.wrapRow}>
                  {TARAWEH_NIGHTS.map((nights) => (
                    <Pressable
                      key={nights}
                      style={[styles.chip, taraweeh.nights === nights && styles.chipOn]}
                      onPress={() => setTaraweeh((prev) => ({ ...prev, nights, night: Math.min(prev.night, nights) }))}>
                      <Text style={[styles.chipText, taraweeh.nights === nights && styles.chipTextOn]}>{digits(nights)}</Text>
                    </Pressable>
                  ))}
                  <TextInput
                    style={[styles.chip, { minWidth: 96, paddingVertical: 8, textAlign: 'center', color: colors.textPrimary }, ![10, 15, 20, 27, 29].includes(taraweeh.nights) && { borderWidth: 2, borderColor: colors.textPrimary }]}
                    value={[10, 15, 20, 27, 29].includes(taraweeh.nights) ? '' : String(taraweeh.nights)}
                    placeholder={t('venue.customNights')}
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={2}
                    onChangeText={(v) => {
                      const digitsOnly = v.replace(/\D/g, '')
                      if (!digitsOnly) return
                      const n = Math.min(30, Math.max(1, Number(digitsOnly)))
                      setTaraweeh((prev) => ({ ...prev, nights: n, night: Math.min(prev.night, n) }))
                    }}
                  />
                </View>
                <Text style={styles.fieldLabel}>{t('admin.rakahs')}</Text>
                <View style={styles.wrapRow}>
                  {TARAWEH_RAKAHS.map((rakahs) => (
                    <Pressable
                      key={rakahs}
                      style={[styles.chip, taraweeh.rakahs === rakahs && styles.chipOn]}
                      onPress={() => setTaraweeh((prev) => ({ ...prev, rakahs }))}>
                      <Text style={[styles.chipText, taraweeh.rakahs === rakahs && styles.chipTextOn]}>{digits(rakahs)}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.stepRow}>
                  <Text style={styles.rowName}>{t('admin.tonight')}</Text>
                  <Pressable
                    style={styles.step}
                    onPress={() => setTaraweeh((prev) => ({ ...prev, night: Math.max(1, prev.night - 1) }))}>
                    <Ionicons name="remove" size={16} color={ink} />
                  </Pressable>
                  <Text style={styles.stepValue}>
                    {digits(taraweeh.night)} / {digits(taraweeh.nights)}
                  </Text>
                  <Pressable
                    style={styles.step}
                    onPress={() => setTaraweeh((prev) => ({ ...prev, night: Math.min(prev.nights, prev.night + 1) }))}>
                    <Ionicons name="add" size={16} color={ink} />
                  </Pressable>
                </View>
              </View>
            ) : null}
            {timesNote ? <Text style={styles.ok}>{timesNote}</Text> : null}
          </Panel>
          ) : null}

          {mayTimes ? <EidTimesManager key={`eid-${mosque.id}`} mosqueId={mosque.id} Box={Panel} /> : null}
            </Fragment>
          ) : null}

          {page === 'news' ? (
            <Fragment key={visit}>
          {/* Message followers */}
          {mayMessage ? (
          <Panel>
            <View style={styles.sectionHead}>
              <View style={styles.sectionTitleWrap}>
                <Text style={styles.sectionTitle}>{t('admin.message')}</Text>
                <Text style={styles.sectionSub}>{t('admin.messageSub')}</Text>
              </View>
            </View>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder={t('admin.titlePh')}
              placeholderTextColor={muted}
            />
            <TextInput
              style={[styles.input, styles.inputMulti]}
              value={message}
              onChangeText={setMessage}
              placeholder={t('admin.noticePh')}
              placeholderTextColor={muted}
              multiline
            />

            {recording ? (
              <Pressable style={[styles.voiceRow, styles.voiceRowLive]} onPress={() => void stopRecording()}>
                <View style={styles.recDot} />
                <Text style={styles.voiceLive}>{t('admin.recording', { time: formatMs(recordMs) })}</Text>
                <Text style={styles.voiceStop}>{t('admin.tapStop')}</Text>
              </Pressable>
            ) : voiceUri ? (
              <View style={styles.voicePreview}>
                <View style={{ flex: 1 }}>
                  <VoiceNotePlayer source={voiceUri} />
                </View>
                <Pressable hitSlop={8} onPress={() => setVoiceUri(null)} accessibilityLabel={t('admin.removeVoice')}>
                  <Ionicons name="trash-outline" size={18} color="#C2321F" />
                </Pressable>
              </View>
            ) : (
              <Pressable style={styles.voiceRow} onPress={() => void startRecording()}>
                <View style={styles.micKnob}>
                  <Ionicons name="mic" size={16} color={onInk} />
                </View>
                <Text style={styles.voiceText}>{t('admin.voice')}</Text>
                <Text style={styles.voiceLimit}>{t('admin.voiceHint')}</Text>
              </Pressable>
            )}

            <Pressable
              style={[styles.sendBtn, (sending || recording) && styles.btnDim]}
              disabled={sending || recording}
              onPress={() => void sendMessage()}>
              <Ionicons name="paper-plane" size={16} color={onInk} />
              <Text style={styles.sendText}>{sending ? t('admin.sending') : t('admin.send')}</Text>
            </Pressable>
            {messageNote ? <Text style={styles.ok}>{messageNote}</Text> : null}
          </Panel>
          ) : null}

          {mayBoard ? (
            <Panel>
              <MosqueJanazaManager mosque={mosque} />
            </Panel>
          ) : null}

          {mayBoard ? (
            <Panel>
              <MosqueEventsManager mosqueId={mosque.id} />
            </Panel>
          ) : null}
            </Fragment>
          ) : null}

          {page === 'classes' ? (
            <Fragment key={visit}>
          {mayBoard ? <ClassesManager key={`classes-${mosque.id}`} mosqueId={mosque.id} Box={Panel} /> : null}
            </Fragment>
          ) : null}

          {page === 'nikah' ? (
            <Fragment key={visit}>
          {mayBoard ? <NikahManager key={`nikah-${mosque.id}`} mosqueId={mosque.id} Box={Panel} /> : null}
            </Fragment>
          ) : null}

          {page === 'ask' ? (
            <Fragment key={visit}>
          {isImam ? <ImamQuestionsManager key={`imam-${mosque.id}`} mosqueId={String(mosque.id)} Box={Panel} /> : null}
            </Fragment>
          ) : null}

          {page === 'ramadan' ? (
            <Fragment key={visit}>
          {mayBoard ? <RamadanBoardManager key={`ramadan-${mosque.id}`} mosqueId={mosque.id} Box={Panel} /> : null}
            </Fragment>
          ) : null}

          {page === 'donations' ? (
            <Fragment key={visit}>
          {mayDonations ? <MosqueDonationsManager key={`donations-${mosque.id}`} mosqueId={mosque.id} Box={Panel} /> : null}

          {/* Without Donations, this appears only when they are asked to confirm the account. */}
          <MosqueDonationDetails key={mosque.id} mosqueId={mosque.id} onSetup={setDonationSetup} mayEdit={mayDonations} Box={Panel} />

          {mayBoard ? (
            <Panel>
              <MosqueNeedsManager mosqueId={mosque.id} donationSetup={donationSetup} />
            </Panel>
          ) : null}
            </Fragment>
          ) : null}

          {page === 'details' ? (
            <Fragment key={visit}>
          {mayTimes ? <TimeReports mosqueId={mosque.id} onUsed={() => void load()} /> : null}
          {mayBoard || mayTimes ? (
            <Panel>
              <MosqueCorrectionsManager
                mosqueId={mosque.id}
                onSchoolApproved={(sect) => setMosque((prev) => (prev ? { ...prev, sect } : prev))}
              />
            </Panel>
          ) : null}

          {/* School or group */}
          {mayBoard ? (
          <>
          <View onLayout={placeAt('school')}>
          <Panel>
            <View style={styles.sectionHead}>
              <View style={styles.sectionTitleWrap}>
                <Text style={styles.sectionTitle}>{t('owner.madhab')}</Text>
                <Text style={styles.sectionSub}>{t('maslak.panelSub')}</Text>
              </View>
            </View>
            <MadhabSelect value={mosque.sect || ''} onChange={(value) => void saveSchool(value)} hideLabel />
            {schoolNote ? <Text style={styles.ok}>{schoolNote}</Text> : null}
          </Panel>
          </View>

          {/* Features */}
          <View onLayout={placeAt('facilities')}>
          <Panel>
            <View style={styles.sectionHead}>
              <View style={styles.sectionTitleWrap}>
                <Text style={styles.sectionTitle}>{t('admin.features')}</Text>
                <Text style={styles.sectionSub}>{t('admin.featuresSub')}</Text>
              </View>
            </View>
            {features.map((row) => (
              <View key={row.name} style={styles.featureRow}>
                <View style={[styles.featureIcon, !row.enabled && styles.featureIconOff]}>
                  {renderFacilityIcon(row.name, 16, row.enabled ? ink : muted)}
                </View>
                <View style={styles.featureCopy}>
                  <Text style={[styles.featureName, !row.enabled && styles.featureNameOff]} numberOfLines={1}>
                    {facilityName(row.name)}
                  </Text>
                  <Text style={styles.featureState}>{row.enabled ? t('admin.available') : t('admin.unavailable')}</Text>
                </View>
                <Switch
                  on={row.enabled}
                  label={t('admin.featureSwitch', { name: facilityName(row.name) })}
                  onPress={() =>
                    void saveFeatures(
                      features.map((item) => (item.name === row.name ? { ...item, enabled: !item.enabled } : item)),
                      t('admin.featureToggled', { name: facilityName(row.name), state: row.enabled ? t('admin.stateOff') : t('admin.stateOn') }),
                    )
                  }
                />
                <Pressable
                  hitSlop={8}
                  style={styles.trash}
                  accessibilityLabel={t('admin.deleteFeature', { name: facilityName(row.name) })}
                  onPress={() =>
                    void saveFeatures(
                      features.filter((item) => item.name !== row.name),
                      t('admin.removed', { name: facilityName(row.name) }),
                    )
                  }>
                  <Ionicons name="trash-outline" size={17} color="#C2321F" />
                </Pressable>
              </View>
            ))}
            {suggestions.length ? (
              <View style={[styles.wrapRow, { marginTop: 12 }]}>
                {suggestions.map((name) => (
                  <Pressable key={name} style={styles.addChip} onPress={() => addFeature(name)}>
                    <Ionicons name="add" size={13} color={ink} />
                    <Text style={styles.addChipText}>{facilityName(name)}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.addRow}>
              <TextInput
                style={[styles.input, styles.addInput]}
                value={featureDraft}
                onChangeText={setFeatureDraft}
                placeholder={t('admin.addFeature')}
                placeholderTextColor={muted}
                onSubmitEditing={() => addFeature(featureDraft)}
                returnKeyType="done"
              />
              <Pressable style={styles.addBtn} onPress={() => addFeature(featureDraft)}>
                <Ionicons name="add" size={18} color={onInk} />
              </Pressable>
            </View>
            {featureNote ? <Text style={styles.ok}>{featureNote}</Text> : null}
          </Panel>
          </View>

          {getMosqueImams(mosque).length === 0 ? (
            <View onLayout={placeAt('imam')}>
              <Panel>
                <ImamBox
                  mosqueId={mosque.id}
                  onSaved={({ imam, imamDetails, imams }) => setMosque((prev) => (prev ? { ...prev, imam, imamDetails, imams } : prev))}
                />
              </Panel>
            </View>
          ) : null}
          </>
          ) : null}
          {isMain ? (
            <Panel>
              <MosqueTeamManager key={`team-${mosque.id}`} mosque={mosque} />
            </Panel>
          ) : null}
            </Fragment>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const onInk = dark ? '#0F1F2E' : '#FFFFFF'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  const chipInk = dark ? '#EEF1FA' : '#0F1F2E'
  const tile = dark ? '#1A2340' : '#FFFFFF'
  const line = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,31,46,0.09)'
  return {
    page: { flex: 1, backgroundColor: dark ? '#141B31' : '#FFFFFF' },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: dark ? '#141B31' : '#FFFFFF',
      padding: 24,
    },
    header: { paddingHorizontal: 18, paddingBottom: 6 },
    kicker: { fontFamily: F.semi, fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase', color: muted },
    name: { fontFamily: F.display, fontSize: 28, lineHeight: 33, color: ink, letterSpacing: -0.4, marginTop: 2 },
    panel: {
      marginHorizontal: 10,
      marginTop: 10,
      paddingTop: 14,
      paddingHorizontal: 16,
      paddingBottom: 14,
      borderRadius: 26,
      borderWidth: 1,
      borderColor: line,
      overflow: 'hidden',
    },
    pTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    pIcon: {
      width: 40,
      height: 40,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: chip,
    },
    pIconLive: { backgroundColor: dark ? '#3A2422' : '#FDECEA' },
    pTitle: { flex: 1, minWidth: 0 },
    pName: { fontFamily: F.display, fontSize: 24, lineHeight: 28, color: ink, letterSpacing: -0.3 },
    pSub: { fontFamily: F.medium, fontSize: 12, color: muted, marginTop: 1 },
    alertPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 4,
      paddingLeft: 9,
      paddingRight: 4,
      borderRadius: 999,
      backgroundColor: chip,
    },
    alertPillOn: { backgroundColor: dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,31,46,0.1)' },
    alertText: { fontFamily: F.heavy, fontSize: 11, letterSpacing: 0.6, color: muted },
    alertTextOn: { color: ink },
    sw: { width: 34, height: 20, borderRadius: 10, backgroundColor: 'rgba(91,113,112,0.35)', padding: 2 },
    swOn: { backgroundColor: ink },
    swKnob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#FFFFFF' },
    swKnobOn: { marginLeft: 14, backgroundColor: onInk },
    hint: { fontFamily: F.medium, fontSize: 12, lineHeight: 17, color: muted, marginTop: 10 },
    closed: { marginHorizontal: 18 },
    onAir: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, marginHorizontal: 10, marginTop: 10, paddingHorizontal: 16, borderRadius: 23, backgroundColor: chip },
    onAirText: { fontFamily: F.bold, flex: 1, fontSize: 14, color: ink },
    chips: { gap: 8, paddingTop: 12 },
    wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: chip },
    chipOn: { backgroundColor: ink },
    chipText: { fontFamily: F.semi, fontSize: 13, color: chipInk },
    chipTextOn: { color: onInk },
    liveWrap: { marginTop: 14 },
    sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
    sectionTitleWrap: { flex: 1, minWidth: 0 },
    sectionTitle: { fontFamily: F.display, fontSize: 21, lineHeight: 25, color: ink, letterSpacing: -0.3 },
    sectionSub: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 2 },
    input: {
      position: 'relative',
      marginTop: 8,
      backgroundColor: tile,
      borderWidth: 1,
      borderColor: line,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontFamily: F.medium,
      fontSize: 14,
      color: ink,
    },
    inputMulti: { minHeight: 78, textAlignVertical: 'top' },
    voiceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 10,
      paddingVertical: 6,
      paddingLeft: 6,
      paddingRight: 14,
      borderRadius: 999,
      backgroundColor: chip,
    },
    voiceRowLive: { backgroundColor: dark ? '#3A2422' : '#FDECEA', paddingLeft: 14, paddingVertical: 12 },
    micKnob: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: ink,
      alignItems: 'center',
      justifyContent: 'center',
    },
    voiceText: { flex: 1, fontFamily: F.semi, fontSize: 13, color: chipInk },
    voiceLimit: { fontFamily: F.medium, fontSize: 11, color: muted },
    recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF4D3D' },
    voiceLive: { flex: 1, fontFamily: F.bold, fontSize: 13, color: '#C2321F' },
    voiceStop: { fontFamily: F.semi, fontSize: 12, color: '#C2321F' },
    voicePreview: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    sendBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginTop: 12,
      paddingVertical: 13,
      borderRadius: 999,
      backgroundColor: ink,
    },
    btnDim: { opacity: 0.6 },
    sendText: { fontFamily: F.bold, fontSize: 15, color: onInk },
    editBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 999,
      backgroundColor: ink,
    },
    editBtnText: { fontFamily: F.bold, fontSize: 13, color: onInk },
    editActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    cancelText: { fontFamily: F.semi, fontSize: 13, color: muted },
    rowHead: { flexDirection: 'row', paddingTop: 8, paddingBottom: 2, paddingHorizontal: 4 },
    rowHeadName: {
      flex: 1,
      fontFamily: F.semi,
      fontSize: 10,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: muted,
    },
    rowHeadTime: {
      width: 88,
      textAlign: 'right',
      fontFamily: F.semi,
      fontSize: 10,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: muted,
    },
    subHead: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 6,
      paddingTop: 12,
      paddingBottom: 2,
      paddingHorizontal: 4,
      borderTopWidth: 1,
      borderTopColor: line,
    },
    jumaHead: {
      width: 72,
      textAlign: 'right',
      fontFamily: F.semi,
      fontSize: 10,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: muted,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 10,
      paddingHorizontal: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: line,
    },
    rowName: { flex: 1, fontFamily: F.semi, fontSize: 14, color: ink },
    rowTime: { width: 88, textAlign: 'right', fontFamily: F.medium, fontSize: 14, color: muted },
    rowNow: { color: '#9A5B00', fontFamily: F.bold },
    jumaTime: { width: 72, textAlign: 'right', fontFamily: F.medium, fontSize: 12, color: muted },
    // The time boxes share what the name leaves, so the name is never pushed out on a phone.
    editCells: { flex: 1, maxWidth: 260, minWidth: 0, flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginLeft: 'auto' },
    timesEdit: { paddingHorizontal: 4, paddingTop: 4 },
    jumaEdit: { marginTop: 14, paddingTop: 6, borderTopWidth: 1, borderTopColor: line },
    rowNameEdit: { flex: 0, flexShrink: 0, minWidth: 64, maxWidth: '40%', marginRight: 8 },
    taraweehEdit: { paddingBottom: 4 },
    fieldLabel: { fontFamily: F.semi, fontSize: 12, color: muted, marginTop: 10, marginBottom: 6, paddingHorizontal: 4 },
    stepRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, paddingHorizontal: 4 },
    step: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: chip,
    },
    stepValue: { fontFamily: F.bold, fontSize: 14, color: ink, minWidth: 48, textAlign: 'center' },
    featureRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: line,
    },
    featureIcon: {
      width: 34,
      height: 34,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: chip,
    },
    featureIconOff: { backgroundColor: chip },
    featureCopy: { flex: 1, minWidth: 0 },
    featureName: { fontFamily: F.semi, fontSize: 14, color: ink },
    featureNameOff: { color: muted, textDecorationLine: 'line-through' },
    featureState: { fontFamily: F.medium, fontSize: 11, color: muted, marginTop: 1 },
    trash: { padding: 4 },
    addChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 6,
      paddingLeft: 9,
      paddingRight: 11,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: dark ? 'rgba(169,180,245,0.4)' : 'rgba(27,94,82,0.35)',
    },
    addChipText: { fontFamily: F.semi, fontSize: 12.5, color: chipInk },
    addRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
    addInput: { flex: 1 },
    addBtn: {
      marginTop: 8,
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: ink,
    },
    ok: { fontFamily: F.semi, fontSize: 12, color: ink, marginTop: 10, textAlign: 'center' },
    warn: { fontFamily: F.semi, fontSize: 12, color: '#C2321F', marginTop: 10, textAlign: 'center' },
    muted: { fontFamily: F.medium, color: muted, marginTop: 24, lineHeight: 20, textAlign: 'center' },
  }
})
