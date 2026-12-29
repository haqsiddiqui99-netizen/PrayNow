import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import {
  fetchDonationDetails,
  qrUrl,
  reportDonation,
  reportDonationAccount,
  resendDonation,
  type Donation,
  type PublicDonationDetails,
} from '@/src/services/donations'
import { canOpenUpi, copyText, onlyDigits, openUpiApp, rupees } from '@/src/utils/donation'
import { pickMosquePhotos, type PickedPhoto } from '@/src/utils/mosquePhotos'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

type Props = {
  mosqueId: string
  mosqueName: string
  needId: string
  needTitle: string
  /** A donation the mosque could not find; opens the form with it filled in. */
  fix?: Donation
  onClose: () => void
  onSent?: (donation: Donation) => void
}

/**
 * Paying a mosque and telling it about the payment. The money goes straight to the mosque in the
 * donor's own UPI app. Mount it to open it, so every visit starts fresh.
 */
export function DonateSheet({ mosqueId, mosqueName, needId, needTitle, fix, onClose, onSent }: Props) {
  const styles = useStyles()
  const router = useRouter()
  const { mode } = useTheme()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const { t, digits } = useLanguage()
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const onInk = dark ? '#0F1F2E' : '#FFFFFF'

  const [step, setStep] = useState<'pay' | 'report'>(fix ? 'report' : 'pay')
  const [details, setDetails] = useState<PublicDonationDetails | null>(null)
  const [loading, setLoading] = useState(!fix)
  const [loadFailed, setLoadFailed] = useState(false)
  const [amount, setAmount] = useState(fix ? String(fix.amount) : '')
  const [reference, setReference] = useState(fix?.reference ?? '')
  const [shot, setShot] = useState<PickedPhoto | null>(null)
  const [anonymous, setAnonymous] = useState(false)
  const [busy, setBusy] = useState(false)
  // Shown in the sheet: a toast would sit behind it.
  const [note, setNote] = useState('')
  const [reporting, setReporting] = useState<'no' | 'ask' | 'sending' | 'done'>('no')

  const load = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      setDetails(await fetchDonationDetails(mosqueId))
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [mosqueId])

  useEffect(() => {
    if (!fix) void load()
  }, [fix, load])

  const copy = async (text: string) => {
    if (await copyText(text)) setNote(t('donate.copied', { value: text }))
  }

  const openApp = async () => {
    if (details && !(await openUpiApp(details, needTitle))) setNote(t('donate.noApp'))
  }

  const reportAccount = async () => {
    if (!user) return setNote(t('donate.reportSignIn'))
    setReporting('sending')
    setNote('')
    try {
      await reportDonationAccount(mosqueId)
      setReporting('done')
    } catch (err) {
      setReporting('ask')
      setNote(err instanceof Error && err.message ? err.message : t('donate.failed'))
    }
  }

  const addShot = async () => {
    setNote('')
    try {
      const [photo] = await pickMosquePhotos(1)
      if (photo) setShot(photo)
    } catch (err) {
      setNote(err instanceof Error ? err.message : t('donate.failed'))
    }
  }

  const send = async () => {
    if (busy) return
    if (!Number(amount)) return setNote(t('donate.needAmount'))
    if (reference.length !== 12) return setNote(t('donate.needReference'))
    setBusy(true)
    setNote('')
    const body = { amount: Number(amount), reference, screenshot: shot?.dataUrl }
    try {
      const donation = fix ? await resendDonation(fix.id, body) : await reportDonation(mosqueId, { ...body, needId, anonymous })
      onClose()
      showToast(t('donate.sent'), 'checkmark-circle')
      onSent?.(donation)
    } catch (err) {
      setNote(err instanceof Error && err.message ? err.message : t('donate.failed'))
      setBusy(false)
    }
  }

  const copyRow = (label: string, value: string) => (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowValue} selectable>
          {value}
        </Text>
      </View>
      <Pressable
        onPress={() => void copy(value)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`${t('donate.copy')} ${label}`}
        style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
        <Text style={styles.smallText}>{t('donate.copy')}</Text>
      </Pressable>
    </View>
  )

  const payStep = loading ? (
    <ActivityIndicator color={ink} style={styles.loader} />
  ) : !details ? (
    <View style={styles.body}>
      <Text style={styles.hint}>{loadFailed ? t('donate.loadFail') : t('donate.unavailable')}</Text>
      {loadFailed ? (
        <Pressable onPress={() => void load()} accessibilityRole="button" style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <Text style={styles.mainText}>{t('common.retry')}</Text>
        </Pressable>
      ) : null}
    </View>
  ) : (
    <>
      <ScrollView bounces={false} contentContainerStyle={styles.body}>
        {details.checked ? (
          <View style={[styles.row, styles.checked]}>
            <Ionicons name="shield-checkmark-outline" size={20} color={ink} />
            <View style={styles.flex}>
              <Text style={styles.rowValue}>{t('donate.checked')}</Text>
              <Text style={styles.rowLabel}>{t('donate.bankName', { name: details.bankName ?? '' })}</Text>
            </View>
          </View>
        ) : null}
        {details.qrPath ? (
          <View style={styles.qrWrap}>
            <Image
              source={{ uri: qrUrl(details.qrPath) }}
              style={styles.qr}
              resizeMode="contain"
              accessibilityLabel={t('donate.scan')}
            />
            <Text style={styles.qrHint}>{t('donate.scan')}</Text>
            <Pressable
              onPress={() => void Linking.openURL(qrUrl(details.qrPath as string, true))}
              accessibilityRole="button"
              style={({ pressed }) => [styles.small, styles.saveQr, pressed && styles.pressed]}>
              <Ionicons name="download-outline" size={14} color={ink} />
              <Text style={styles.smallText}>{t('donate.saveQr')}</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text style={styles.rowLabel}>{t('donate.name')}</Text>
            <Text style={styles.rowValue}>{details.payeeName}</Text>
          </View>
        </View>
        {details.phone ? copyRow(t('donate.number'), details.phone) : null}
        {details.upiId ? copyRow(t('donate.upiId'), details.upiId) : null}
        {canOpenUpi(details) ? (
          <Pressable onPress={() => void openApp()} accessibilityRole="button" style={({ pressed }) => [styles.main, styles.soft, pressed && styles.pressed]}>
            <Text style={[styles.mainText, styles.softText]}>{t('donate.openApp')}</Text>
          </Pressable>
        ) : null}
        <Text style={styles.warn}>{t('donate.sameName')}</Text>
        <Text style={styles.check}>{t('donate.check')}</Text>
        {reporting === 'no' ? (
          <Pressable onPress={() => setReporting('ask')} hitSlop={8} accessibilityRole="button" style={styles.report}>
            <Ionicons name="flag-outline" size={14} color={muted} />
            <Text style={styles.reportText}>{t('donate.report')}</Text>
          </Pressable>
        ) : (
          <View style={[styles.row, styles.reportBox]} accessibilityLiveRegion="polite">
            <Text style={[styles.rowLabel, styles.flex]}>{t(reporting === 'done' ? 'donate.reported' : 'donate.reportAsk')}</Text>
            {reporting === 'done' ? null : (
              <Pressable
                onPress={() => void reportAccount()}
                disabled={reporting === 'sending'}
                accessibilityRole="button"
                style={({ pressed }) => [styles.small, (pressed || reporting === 'sending') && styles.pressed]}>
                <Text style={styles.smallText}>{t('donate.reportYes')}</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <Pressable
        onPress={() => {
          setNote('')
          setStep('report')
        }}
        accessibilityRole="button"
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
        <Text style={styles.mainText}>{t('donate.paid')}</Text>
      </Pressable>
    </>
  )

  const reportStep = !user ? (
    <View style={styles.body}>
      <Text style={styles.hint}>{t('donate.signIn')}</Text>
      <Pressable
        onPress={() => {
          onClose()
          router.push('/login')
        }}
        accessibilityRole="button"
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
        <Text style={styles.mainText}>{t('correction.signIn')}</Text>
      </Pressable>
    </View>
  ) : (
    <>
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {fix ? <Text style={styles.hint}>{t('donate.notFoundHint')}</Text> : null}
        <Text style={styles.label}>{t('donate.amount')}</Text>
        <TextInput
          value={amount}
          onChangeText={(text) => setAmount(onlyDigits(text, 8))}
          placeholder="500"
          placeholderTextColor={muted}
          keyboardType="number-pad"
          accessibilityLabel={t('donate.amount')}
          style={[styles.input, styles.amount]}
        />
        {Number(amount) > 0 ? <Text style={styles.small2}>{digits(rupees(Number(amount)))}</Text> : null}
        <Text style={styles.label}>{t('donate.reference')}</Text>
        <TextInput
          value={reference}
          onChangeText={(text) => setReference(onlyDigits(text, 12))}
          placeholder="000000000000"
          placeholderTextColor={muted}
          keyboardType="number-pad"
          accessibilityLabel={t('donate.reference')}
          style={styles.input}
        />
        <Text style={styles.small2}>{t('donate.referenceHint')}</Text>
        <Pressable onPress={() => void addShot()} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          {shot ? <Image source={{ uri: shot.uri }} style={styles.thumb} /> : <Ionicons name="image-outline" size={18} color={ink} />}
          <Text style={[styles.rowValue, styles.flex]}>{shot ? t('donate.shotAdded') : t('donate.addShot')}</Text>
          {shot ? (
            <Pressable onPress={() => setShot(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.delete')}>
              <Ionicons name="close" size={18} color={muted} />
            </Pressable>
          ) : null}
        </Pressable>
        {fix ? null : (
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={styles.rowValue}>{t('donate.anonymous')}</Text>
              <Text style={styles.rowLabel}>{t('donate.anonymousHint')}</Text>
            </View>
            <Switch
              value={anonymous}
              onValueChange={setAnonymous}
              accessibilityLabel={t('donate.anonymous')}
              trackColor={{ false: dark ? '#33406A' : '#D5DBE3', true: ink }}
              thumbColor={dark && anonymous ? '#141B31' : '#FFFFFF'}
            />
          </View>
        )}
        <Text style={styles.check}>{t('donate.willCheck')}</Text>
      </ScrollView>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <Pressable
        onPress={() => void send()}
        disabled={busy}
        accessibilityRole="button"
        style={({ pressed }) => [styles.main, (pressed || busy) && styles.pressed]}>
        {busy ? <ActivityIndicator color={onInk} /> : <Text style={styles.mainText}>{t('donate.send')}</Text>}
      </Pressable>
    </>
  )

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {/* Claims stray taps so the mosque card behind the sheet never receives them. */}
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        onStartShouldSetResponder={() => true}>
        <Pressable
          style={styles.dismiss}
          onPress={(event) => {
            event.stopPropagation?.()
            onClose()
          }}
          accessibilityLabel={t('common.close')}
        />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={styles.grip} />
          <View style={styles.head}>
            {step === 'report' && !fix ? (
              <Pressable onPress={() => setStep('pay')} hitSlop={10} style={styles.round} accessibilityRole="button" accessibilityLabel={t('common.back')}>
                <Ionicons name="chevron-back" size={18} color={ink} />
              </Pressable>
            ) : null}
            <View style={styles.flex}>
              <Text style={styles.title} numberOfLines={2}>
                {step === 'pay' ? needTitle : t('donate.yours')}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {step === 'pay' ? mosqueName : `${needTitle} · ${mosqueName}`}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.round} accessibilityRole="button" accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={18} color={ink} />
            </Pressable>
          </View>
          {step === 'pay' ? payStep : reportStep}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  return {
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,14,20,0.45)' },
    dismiss: { flex: 1 },
    sheet: {
      maxHeight: '92%',
      paddingTop: 8,
      paddingHorizontal: 18,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      backgroundColor: dark ? '#141B31' : '#FFFFFF',
    },
    grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 10, backgroundColor: dark ? 'rgba(255,255,255,0.18)' : 'rgba(15,31,46,0.14)' },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 6 },
    flex: { flex: 1, minWidth: 0 },
    title: { fontFamily: F.display, fontSize: 22, lineHeight: 26, color: ink, letterSpacing: -0.3 },
    subtitle: { fontFamily: F.medium, fontSize: 13, color: muted, marginTop: 2 },
    round: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: chip },
    body: { paddingTop: 8, paddingBottom: 14 },
    loader: { marginVertical: 40 },
    hint: { fontFamily: F.medium, fontSize: 13.5, lineHeight: 19, color: muted, marginVertical: 8 },
    qrWrap: { alignItems: 'center', marginBottom: 8 },
    // White behind the code in dark mode too, or it cannot be scanned.
    qr: { width: 220, height: 220, borderRadius: 16, backgroundColor: '#FFFFFF' },
    qrHint: { fontFamily: F.medium, fontSize: 12.5, color: muted, marginTop: 8 },
    saveQr: { marginTop: 8 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 16, backgroundColor: chip },
    rowLabel: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted },
    rowValue: { fontFamily: F.semi, fontSize: 14.5, lineHeight: 20, color: ink },
    small: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, backgroundColor: dark ? '#2B3763' : '#DDE3EC' },
    smallText: { fontFamily: F.bold, fontSize: 12.5, color: ink },
    small2: { fontFamily: F.medium, fontSize: 12, lineHeight: 17, color: muted, marginTop: 5, marginHorizontal: 4 },
    label: { fontFamily: F.semi, fontSize: 13, color: ink, marginTop: 12, marginBottom: 6 },
    input: { fontFamily: F.medium, fontSize: 15, color: ink, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 16, backgroundColor: chip },
    amount: { fontFamily: F.bold, fontSize: 22 },
    thumb: { width: 36, height: 36, borderRadius: 8 },
    check: { fontFamily: F.medium, fontSize: 12, lineHeight: 17, color: muted, textAlign: 'center', marginTop: 12 },
    checked: { marginTop: 0, marginBottom: 12, backgroundColor: dark ? '#17382F' : '#E3F2EC' },
    warn: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink, marginTop: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, overflow: 'hidden', backgroundColor: dark ? '#3D3420' : '#FBF2DF' },
    report: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 5, paddingVertical: 10 },
    reportText: { fontFamily: F.semi, fontSize: 12.5, color: muted },
    reportBox: { marginTop: 10 },
    note: { fontFamily: F.semi, fontSize: 13, lineHeight: 18, color: ink, textAlign: 'center', marginBottom: 8 },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 24, backgroundColor: ink },
    mainText: { fontFamily: F.bold, fontSize: 15, color: dark ? '#0F1F2E' : '#FFFFFF' },
    soft: { marginTop: 10, backgroundColor: chip },
    softText: { color: ink },
    pressed: { opacity: 0.75 },
  }
})
