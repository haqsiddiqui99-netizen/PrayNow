import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshOpenNeeds } from '@/src/hooks/useOpenNeeds'
import {
  confirmDonationDetails,
  fetchManagerDonationDetails,
  removeDonationDetails,
  saveDonationDetails,
  type DonationDetails,
  type ManagerDonationDetails,
} from '@/src/services/donations'
import { adminRoleLabel } from '@/src/utils/adminRoles'
import { pickMosquePhotos } from '@/src/utils/mosquePhotos'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

export type DonationSetup = 'live' | 'waiting' | 'none'

type Props = {
  mosqueId: string
  onSetup: (setup: DonationSetup) => void
  /** False for an admin without Donations: they only see the question when asked to confirm the account. */
  mayEdit?: boolean
  Box: ComponentType<{ children: ReactNode }>
}

/** Mosque admin panel: where donors send money. Filled in once; the app owner approves every change. */
export function MosqueDonationDetails({ mosqueId, onSetup, mayEdit = true, Box }: Props) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, digits } = useLanguage()
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const onInk = dark ? '#0F1F2E' : '#FFFFFF'

  const [saved, setSaved] = useState<ManagerDonationDetails | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [payeeName, setPayeeName] = useState('')
  const [upiId, setUpiId] = useState('')
  const [qr, setQr] = useState<string | null>(null)
  const [newQr, setNewQr] = useState(false)
  const [proof, setProof] = useState<string | null>(null)
  const [confirmerId, setConfirmerId] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [message, setMessage] = useState('')

  const fill = (from: DonationDetails | null) => {
    setPayeeName(from?.payeeName ?? '')
    setUpiId(from?.upiId ?? '')
    setQr(from?.qr ?? null)
    setNewQr(false)
    setProof(null)
    setMessage('')
  }

  const show = useCallback(
    (next: ManagerDonationDetails) => {
      setSaved(next)
      setSure(false)
      const latest = next.waiting ?? next.rejected ?? next.live
      fill(latest)
      setConfirmerId(next.others?.length === 1 ? next.others[0].id : '')
      setEditing(mayEdit && !latest)
      onSetup(next.setup ? next.setup : next.live && !next.live.paused ? 'live' : next.waiting ? 'waiting' : 'none')
    },
    [mayEdit, onSetup],
  )

  const load = useCallback(async () => {
    setFailed(false)
    try {
      show(await fetchManagerDonationDetails(mosqueId))
    } catch {
      setFailed(true)
    }
  }, [mosqueId, show])

  useEffect(() => {
    void load()
  }, [load])

  const pickQr = async () => {
    setMessage('')
    try {
      const [photo] = await pickMosquePhotos(1)
      if (!photo) return
      setQr(photo.dataUrl)
      setNewQr(true)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('needs.saveFail'))
    }
  }

  const pickProof = async () => {
    setMessage('')
    try {
      const [photo] = await pickMosquePhotos(1)
      if (photo) setProof(photo.dataUrl)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('needs.saveFail'))
    }
  }

  const others = saved?.others ?? []
  // The same attempt keeps its proof; a change to an approved account needs a new one.
  const keepProof = !proof && Boolean((saved?.waiting ?? saved?.rejected)?.hasProof)

  const answer = async (agree: boolean) => {
    if (busy || !saved?.waiting) return
    setBusy(true)
    setMessage('')
    try {
      show(await confirmDonationDetails(mosqueId, saved.waiting.id, agree))
      showToast(t(agree ? 'donate.confirmed' : 'donate.answered'), 'checkmark-circle')
    } catch (err) {
      const text = err instanceof Error ? err.message : t('needs.saveFail')
      await load()
      setMessage(text)
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (busy) return
    if (!payeeName.trim()) return setMessage(t('donate.needPayee'))
    if (!upiId.trim() && !qr) return setMessage(t('donate.needWay'))
    if (!proof && !keepProof) return setMessage(t('donate.needProof'))
    if (others.length && !confirmerId) return setMessage(t('donate.needSecond'))
    setBusy(true)
    setMessage('')
    try {
      show(
        await saveDonationDetails(mosqueId, {
          payeeName: payeeName.trim(),
          upiId: upiId.trim(),
          qr: newQr && qr ? qr : undefined,
          keepQr: Boolean(qr) && !newQr,
          proof: proof ?? undefined,
          keepProof,
          confirmerId: confirmerId || undefined,
        }),
      )
      showToast(t('donate.saved'), 'checkmark-circle')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('needs.saveFail'))
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    if (!sure) {
      setSure(true)
      return
    }
    setBusy(true)
    try {
      show(await removeDonationDetails(mosqueId))
      void refreshOpenNeeds(true)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('needs.saveFail'))
    } finally {
      setBusy(false)
    }
  }

  const waiting = saved?.waiting
  const secondLine = !waiting
    ? ''
    : waiting.confirmed
      ? t('donate.secondDone', { name: waiting.confirmedName })
      : waiting.confirmerName
        ? t('donate.secondWait', { name: waiting.confirmerName })
        : ''
  const liveLine = saved?.live ? (saved.live.paused ? t('donate.paused') : t('donate.waitingOld')) : ''
  const status = !saved
    ? null
    : saved.waiting
      ? { icon: 'time-outline' as const, text: t('donate.waitingOk'), more: [secondLine, liveLine].filter(Boolean).join('\n'), tone: styles.gold }
      : saved.rejected
        ? { icon: 'alert-circle-outline' as const, text: t('donate.rejected'), more: saved.live ? t(saved.live.paused ? 'donate.paused' : 'donate.live') : '', tone: styles.gold }
        : saved.live?.paused
          ? { icon: 'pause-circle-outline' as const, text: t('donate.paused'), more: '', tone: styles.gold }
        : saved.live && !saved.live.checked
          ? { icon: 'alert-circle-outline' as const, text: t('donate.live'), more: t('donate.proofMissing'), tone: styles.gold }
        : saved.live
          ? { icon: 'checkmark-circle-outline' as const, text: t('donate.live'), more: '', tone: styles.green }
          : null

  const shown = saved ? (saved.waiting ?? saved.rejected ?? saved.live) : null

  if (!mayEdit && !waiting?.canConfirm) return null

  return (
    <Box>
      <Text style={styles.title}>{t('donate.details')}</Text>
      <Text style={styles.sub}>{t('donate.detailsSub')}</Text>

      {failed ? (
        <Pressable onPress={() => void load()} accessibilityRole="button" style={styles.field}>
          <Text style={styles.value}>{t('donate.loadFail')}</Text>
          <Text style={styles.link}>{t('common.retry')}</Text>
        </Pressable>
      ) : !saved ? (
        <ActivityIndicator color={ink} style={styles.loader} />
      ) : (
        <>
          {status ? (
            <View style={[styles.status, status.tone]}>
              <Ionicons name={status.icon} size={17} color={ink} />
              <View style={styles.flex}>
                <Text style={styles.statusText}>{status.text}</Text>
                {status.more ? <Text style={styles.statusMore}>{status.more}</Text> : null}
              </View>
            </View>
          ) : null}

          {waiting?.canConfirm && !editing ? (
            <View style={styles.ask}>
              <Text style={styles.value}>{t('donate.confirmAsk', { name: waiting.senderName })}</Text>
              <View style={styles.answers}>
                <Pressable style={[styles.button, styles.answer, busy && styles.dim]} disabled={busy} onPress={() => void answer(true)} accessibilityRole="button">
                  <Text style={styles.buttonText}>{t('donate.confirmYes')}</Text>
                </Pressable>
                <Pressable style={[styles.button, styles.answer, styles.no, busy && styles.dim]} disabled={busy} onPress={() => void answer(false)} accessibilityRole="button">
                  <Text style={[styles.buttonText, styles.noText]}>{t('donate.confirmNo')}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {editing ? (
            <>
              <View style={[styles.status, styles.gold]}>
                <Ionicons name="business-outline" size={17} color={ink} />
                <Text style={[styles.statusText, styles.flex]}>{t('donate.notPersonal')}</Text>
              </View>
              <TextInput
                style={styles.input}
                value={payeeName}
                onChangeText={setPayeeName}
                placeholder={t('donate.name')}
                accessibilityLabel={t('donate.name')}
                placeholderTextColor={muted}
                maxLength={120}
              />
              <Text style={styles.hint}>{t('donate.nameHint')}</Text>
              <TextInput
                style={styles.input}
                value={upiId}
                onChangeText={setUpiId}
                placeholder={t('donate.upiOptional')}
                accessibilityLabel={t('donate.upiId')}
                placeholderTextColor={muted}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={120}
              />
              <Pressable onPress={() => void pickQr()} accessibilityRole="button" style={({ pressed }) => [styles.field, pressed && styles.dim]}>
                {qr ? <Image source={{ uri: qr }} style={styles.qr} resizeMode="contain" /> : <Ionicons name="qr-code-outline" size={18} color={ink} />}
                <Text style={[styles.value, styles.flex]}>{qr ? t('donate.qrAdded') : t('donate.addQr')}</Text>
                {qr ? (
                  <>
                    <Text style={styles.link}>{t('donate.change')}</Text>
                    <Pressable
                      onPress={() => {
                        setQr(null)
                        setNewQr(false)
                      }}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={t('common.delete')}>
                      <Ionicons name="close" size={18} color={muted} />
                    </Pressable>
                  </>
                ) : (
                  <Ionicons name="add" size={18} color={ink} />
                )}
              </Pressable>
              <Pressable onPress={() => void pickProof()} accessibilityRole="button" style={({ pressed }) => [styles.field, pressed && styles.dim]}>
                {proof ? <Image source={{ uri: proof }} style={styles.qr} resizeMode="cover" /> : <Ionicons name="document-text-outline" size={18} color={ink} />}
                <Text style={[styles.value, styles.flex]}>{proof || keepProof ? t('donate.proofAdded') : t('donate.proof')}</Text>
                {proof || keepProof ? <Text style={styles.link}>{t('donate.change')}</Text> : <Ionicons name="add" size={18} color={ink} />}
              </Pressable>
              <Text style={styles.hint}>{t('donate.proofHint')}</Text>
              {others.length ? (
                <>
                  <Text style={[styles.statusText, styles.second]}>{t('donate.second')}</Text>
                  <View style={styles.people} accessibilityRole="radiogroup">
                    {others.map((person) => {
                      const on = person.id === confirmerId
                      const role = adminRoleLabel(person.role, t)
                      return (
                        <Pressable
                          key={person.id}
                          onPress={() => setConfirmerId(person.id)}
                          accessibilityRole="radio"
                          aria-checked={on}
                          style={[styles.person, on && styles.personOn]}>
                          <Text style={[styles.personText, on && styles.personTextOn]}>{role ? `${person.name} · ${role}` : person.name}</Text>
                        </Pressable>
                      )
                    })}
                  </View>
                </>
              ) : (
                <Text style={styles.hint}>{t('donate.secondAlone')}</Text>
              )}
              <Pressable style={[styles.button, busy && styles.dim]} disabled={busy} onPress={() => void save()} accessibilityRole="button">
                {busy ? <ActivityIndicator color={onInk} /> : <Text style={styles.buttonText}>{t('donate.save')}</Text>}
              </Pressable>
              {saved.waiting || saved.rejected || saved.live ? (
                <Pressable onPress={() => show(saved)} accessibilityRole="button" style={styles.plain}>
                  <Text style={styles.link}>{t('mosque.cancel')}</Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <>
              <View style={styles.field}>
                {qr ? <Image source={{ uri: qr }} style={styles.qr} resizeMode="contain" /> : null}
                <View style={styles.flex}>
                  <Text style={styles.value}>{payeeName}</Text>
                  {shown?.phone ? <Text style={styles.statusMore}>{digits(shown.phone)}</Text> : null}
                  {upiId ? <Text style={styles.statusMore}>{upiId}</Text> : null}
                </View>
                {mayEdit ? (
                  <Pressable onPress={() => setEditing(true)} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.link}>{t('donate.change')}</Text>
                  </Pressable>
                ) : null}
              </View>
              {mayEdit ? (
                <Pressable onPress={() => void stop()} disabled={busy} accessibilityRole="button" style={styles.plain}>
                  <Text style={styles.danger}>{sure ? t('donate.stopSure') : t('donate.stop')}</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </>
      )}
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </Box>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  return {
    flex: { flex: 1, minWidth: 0 },
    title: { fontFamily: F.display, fontSize: 21, lineHeight: 25, color: ink, letterSpacing: -0.3 },
    sub: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 2 },
    loader: { marginVertical: 18 },
    status: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14 },
    gold: { backgroundColor: dark ? '#3D3420' : '#FBF2DF' },
    green: { backgroundColor: dark ? '#17382F' : '#E3F2EC' },
    statusText: { fontFamily: F.semi, fontSize: 13, lineHeight: 18, color: ink },
    statusMore: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: muted },
    input: { marginTop: 10, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14, backgroundColor: chip, fontFamily: F.medium, fontSize: 14, color: ink },
    field: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14, backgroundColor: chip },
    value: { fontFamily: F.semi, fontSize: 14, color: ink },
    link: { fontFamily: F.bold, fontSize: 13, color: ink },
    qr: { width: 52, height: 52, borderRadius: 8, backgroundColor: '#FFFFFF' },
    button: { alignItems: 'center', justifyContent: 'center', height: 46, marginTop: 14, borderRadius: 23, backgroundColor: ink },
    buttonText: { fontFamily: F.bold, fontSize: 15, color: dark ? '#0F1F2E' : '#FFFFFF' },
    hint: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 5, marginHorizontal: 4 },
    second: { marginTop: 14, marginHorizontal: 4 },
    people: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    person: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: chip },
    personOn: { backgroundColor: ink },
    personText: { fontFamily: F.semi, fontSize: 13, color: ink },
    personTextOn: { color: dark ? '#0F1F2E' : '#FFFFFF' },
    ask: { marginTop: 10, padding: 14, borderRadius: 14, backgroundColor: chip },
    answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    answer: { flexGrow: 1, flexBasis: 130, paddingHorizontal: 12, marginTop: 10 },
    no: { backgroundColor: 'transparent', borderWidth: 1, borderColor: muted },
    noText: { color: ink },
    plain: { alignSelf: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2 },
    danger: { fontFamily: F.semi, fontSize: 13, color: dark ? '#FF9A8F' : '#B3261E' },
    dim: { opacity: 0.6 },
    message: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink, marginTop: 10 },
  }
})
