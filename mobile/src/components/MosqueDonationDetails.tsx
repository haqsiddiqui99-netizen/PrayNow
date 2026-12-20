import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshOpenNeeds } from '@/src/hooks/useOpenNeeds'
import {
  fetchManagerDonationDetails,
  removeDonationDetails,
  saveDonationDetails,
  type DonationDetails,
  type ManagerDonationDetails,
} from '@/src/services/donations'
import { onlyDigits } from '@/src/utils/donation'
import { pickMosquePhotos } from '@/src/utils/mosquePhotos'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

export type DonationSetup = 'live' | 'waiting' | 'none'

/** Mosque admin panel: where donors send money. Filled in once; the app owner approves every change. */
export function MosqueDonationDetails({ mosqueId, onSetup }: { mosqueId: string; onSetup: (setup: DonationSetup) => void }) {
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
  const [phone, setPhone] = useState('')
  const [upiId, setUpiId] = useState('')
  const [qr, setQr] = useState<string | null>(null)
  const [newQr, setNewQr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [message, setMessage] = useState('')

  const fill = (from: DonationDetails | null) => {
    setPayeeName(from?.payeeName ?? '')
    setPhone(from?.phone ?? '')
    setUpiId(from?.upiId ?? '')
    setQr(from?.qr ?? null)
    setNewQr(false)
    setMessage('')
  }

  const show = useCallback(
    (next: ManagerDonationDetails) => {
      setSaved(next)
      setSure(false)
      const latest = next.waiting ?? next.rejected ?? next.live
      fill(latest)
      setEditing(!latest)
      onSetup(next.live ? 'live' : next.waiting ? 'waiting' : 'none')
    },
    [onSetup],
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

  const save = async () => {
    if (busy) return
    if (!payeeName.trim()) return setMessage(t('donate.needPayee'))
    if (phone && phone.length !== 10) return setMessage(t('donate.badPhone'))
    if (!phone && !upiId.trim() && !qr) return setMessage(t('donate.needWay'))
    setBusy(true)
    setMessage('')
    try {
      show(
        await saveDonationDetails(mosqueId, {
          payeeName: payeeName.trim(),
          phone,
          upiId: upiId.trim(),
          qr: newQr && qr ? qr : undefined,
          keepQr: Boolean(qr) && !newQr,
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

  const status = !saved
    ? null
    : saved.waiting
      ? { icon: 'time-outline' as const, text: t('donate.waitingOk'), more: saved.live ? t('donate.waitingOld') : '', tone: styles.gold }
      : saved.rejected
        ? { icon: 'alert-circle-outline' as const, text: t('donate.rejected'), more: saved.live ? t('donate.live') : '', tone: styles.gold }
        : saved.live
          ? { icon: 'checkmark-circle-outline' as const, text: t('donate.live'), more: '', tone: styles.green }
          : null

  return (
    <View>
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

          {editing ? (
            <>
              <TextInput
                style={styles.input}
                value={payeeName}
                onChangeText={setPayeeName}
                placeholder={t('donate.name')}
                accessibilityLabel={t('donate.name')}
                placeholderTextColor={muted}
                maxLength={120}
              />
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={(text) => setPhone(onlyDigits(text.replace(/^\s*\+?91(?=\s*\d{10}\s*$)/, ''), 10))}
                placeholder={t('donate.number')}
                accessibilityLabel={t('donate.number')}
                placeholderTextColor={muted}
                keyboardType="phone-pad"
              />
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
                  {phone ? <Text style={styles.statusMore}>{digits(phone)}</Text> : null}
                  {upiId ? <Text style={styles.statusMore}>{upiId}</Text> : null}
                </View>
                <Pressable onPress={() => setEditing(true)} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.link}>{t('donate.change')}</Text>
                </Pressable>
              </View>
              <Pressable onPress={() => void stop()} disabled={busy} accessibilityRole="button" style={styles.plain}>
                <Text style={styles.danger}>{sure ? t('donate.stopSure') : t('donate.stop')}</Text>
              </Pressable>
            </>
          )}
        </>
      )}
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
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
    plain: { alignSelf: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2 },
    danger: { fontFamily: F.semi, fontSize: 13, color: dark ? '#FF9A8F' : '#B3261E' },
    dim: { opacity: 0.6 },
    message: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink, marginTop: 10 },
  }
})
