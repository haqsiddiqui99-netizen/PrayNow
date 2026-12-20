import AsyncStorage from '@react-native-async-storage/async-storage'
import { useFocusEffect } from 'expo-router'
import { Fragment, useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Image, Modal, Pressable, Switch, Text, View } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshOpenNeeds } from '@/src/hooks/useOpenNeeds'
import { decideDonation, fetchDonationScreenshot, fetchMosqueDonations, type Donation, type MosqueDonations } from '@/src/services/donations'
import { donationDate, rupees } from '@/src/utils/donation'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

const RECEIPT_KEY = 'praynow:donation-send-receipt'

type Action = 'received' | 'not-found' | 'receipt'

/** Donations people say they made, for the mosque to check against its bank. Renders nothing when there are none. */
export function MosqueDonationsManager({
  mosqueId,
  Box = Fragment,
  onChanged,
}: {
  mosqueId: string
  Box?: ComponentType<{ children: ReactNode }> | typeof Fragment
  onChanged?: () => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, digits, language } = useLanguage()
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'

  const [data, setData] = useState<MosqueDonations | null>(null)
  const [withReceipt, setWithReceipt] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [message, setMessage] = useState('')
  const [shot, setShot] = useState('')

  const load = useCallback(async () => {
    try {
      setData(await fetchMosqueDonations(mosqueId))
    } catch {}
  }, [mosqueId])

  // Loaded again on every visit, so a donation from a notification is there.
  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  useEffect(() => {
    void AsyncStorage.getItem(RECEIPT_KEY).then((value) => value && setWithReceipt(value === 'yes'))
  }, [])

  const chooseReceipt = (on: boolean) => {
    setWithReceipt(on)
    void AsyncStorage.setItem(RECEIPT_KEY, on ? 'yes' : 'no')
  }

  const act = async (donation: Donation, action: Action) => {
    if (busyId) return
    setBusyId(donation.id)
    setMessage('')
    try {
      await decideDonation(mosqueId, donation.id, action, withReceipt)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('needs.saveFail'))
    }
    // After an error too: someone else may have handled it already.
    await load()
    setBusyId('')
    void refreshOpenNeeds(true)
    onChanged?.()
  }

  const openShot = async (donation: Donation) => {
    setMessage('')
    try {
      setShot(await fetchDonationScreenshot(mosqueId, donation.id))
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('donate.loadFail'))
    }
  }

  if (!data?.donations.length) return null

  const item = (donation: Donation) => {
    const waiting = donation.status === 'pending'
    const busy = busyId === donation.id
    const button = (action: Action, label: string, main = false) => (
      <Pressable
        onPress={() => void act(donation, action)}
        disabled={Boolean(busyId)}
        accessibilityRole="button"
        style={({ pressed }) => [styles.button, waiting && styles.flex, main && styles.buttonMain, (pressed || busy) && styles.dim]}>
        {busy && main ? <ActivityIndicator color="#FFFFFF" /> : <Text style={[styles.buttonText, main && styles.buttonTextMain]}>{label}</Text>}
      </Pressable>
    )
    return (
      <View key={donation.id} style={styles.item}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text style={styles.name}>
              {donation.donorHidden ? t('donate.hidden') : donation.donorName || t('donate.anonymousDonor')}
            </Text>
            <Text style={styles.line}>{`${donation.needTitle} · ${digits(donationDate(donation.createdAt, language))}`}</Text>
            <Text style={styles.line} selectable>{`${t('donate.ref')} ${donation.reference}`}</Text>
          </View>
          <Text style={styles.amount}>{digits(rupees(donation.amount))}</Text>
        </View>
        {donation.hasScreenshot ? (
          <Pressable onPress={() => void openShot(donation)} hitSlop={6} accessibilityRole="button">
            <Text style={styles.link}>{t('donate.viewShot')}</Text>
          </Pressable>
        ) : null}
        {waiting ? (
          <View style={styles.actions}>
            {button('received', t('donate.received'), true)}
            {button('not-found', t('donate.notFound'))}
          </View>
        ) : (
          <View style={styles.actions}>
            <Text style={[styles.line, styles.flex]}>
              {donation.status === 'not_found'
                ? t('donate.notFound')
                : donation.receiptNo
                  ? t('donate.receiptSent', { no: donation.receiptNo })
                  : t('donate.received')}
            </Text>
            {donation.status === 'not_found' ? button('received', t('donate.received')) : null}
            {donation.status === 'received' && !donation.receiptNo ? (
              <>
                {button('not-found', t('donate.notFound'))}
                {button('receipt', t('donate.sendReceipt'))}
              </>
            ) : null}
          </View>
        )}
      </View>
    )
  }

  const waiting = data.donations.filter((d) => d.status === 'pending')
  const decided = data.donations.filter((d) => d.status !== 'pending')

  return (
    <Box>
      <View>
        <Text style={styles.title}>{t('donate.list')}</Text>
        <Text style={styles.sub}>
          {t('donate.summary', { received: digits(rupees(data.received)), count: digits(data.pendingCount) })}
        </Text>
        {waiting.length ? (
          <>
            <Text style={styles.sub}>{t('donate.confirmHint')}</Text>
            <View style={styles.receipt}>
              <View style={styles.flex}>
                <Text style={styles.name}>{t('donate.sendReceipt')}</Text>
                <Text style={styles.line}>{t('donate.sendReceiptHint')}</Text>
              </View>
              <Switch
                value={withReceipt}
                onValueChange={chooseReceipt}
                accessibilityLabel={t('donate.sendReceipt')}
                trackColor={{ false: dark ? '#33406A' : '#D5DBE3', true: ink }}
                thumbColor={dark && withReceipt ? '#141B31' : '#FFFFFF'}
              />
            </View>
          </>
        ) : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}
        {waiting.map(item)}
        {decided.map(item)}
      </View>
      <Modal visible={Boolean(shot)} transparent animationType="fade" onRequestClose={() => setShot('')} statusBarTranslucent>
        <Pressable style={styles.viewer} onPress={() => setShot('')} accessibilityRole="button" accessibilityLabel={t('common.close')}>
          {shot ? <Image source={{ uri: shot }} style={styles.shot} resizeMode="contain" /> : null}
          <Text style={styles.viewerText}>{t('common.close')}</Text>
        </Pressable>
      </Modal>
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
    sub: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: muted, marginTop: 2 },
    receipt: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
    item: { marginTop: 10, padding: 12, gap: 8, borderRadius: 16, backgroundColor: chip },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    name: { fontFamily: F.bold, fontSize: 14, lineHeight: 19, color: ink },
    line: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: muted },
    amount: { fontFamily: F.display, fontSize: 19, lineHeight: 23, color: ink },
    link: { fontFamily: F.bold, fontSize: 12.5, color: ink, textDecorationLine: 'underline' },
    actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    button: { alignItems: 'center', justifyContent: 'center', minHeight: 38, paddingHorizontal: 14, borderRadius: 19, backgroundColor: dark ? '#2B3763' : '#FFFFFF' },
    buttonMain: { backgroundColor: '#155E4D' },
    buttonText: { fontFamily: F.bold, fontSize: 13, color: ink },
    buttonTextMain: { color: '#FFFFFF' },
    dim: { opacity: 0.6 },
    message: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink, marginTop: 10 },
    viewer: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 20, backgroundColor: 'rgba(6,14,20,0.92)' },
    shot: { width: '100%', height: '82%' },
    viewerText: { fontFamily: F.bold, fontSize: 14, color: '#FFFFFF' },
  }
})
