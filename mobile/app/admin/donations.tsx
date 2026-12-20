import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { MosqueDonationsManager } from '@/src/components/MosqueDonationsManager'
import { radius } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useTheme } from '@/src/context/ThemeContext'
import { refreshOpenNeeds } from '@/src/hooks/useOpenNeeds'
import {
  fetchDonationOverview,
  reviewDonationDetails,
  type DonationDetails,
  type DonationDetailsReview,
  type MosqueDonationTotals,
} from '@/src/services/donations'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { rupees } from '@/src/utils/donation'
import { isAppAdmin } from '@/src/utils/roles'

/** App owner: approve where a mosque collects money, and see what each mosque confirmed. Donor names never show here. */
export default function AdminDonationsScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { user } = useAuth()
  const router = useRouter()
  const owner = isAppAdmin(user)
  const [review, setReview] = useState<DonationDetailsReview[] | null>(null)
  const [totals, setTotals] = useState<MosqueDonationTotals[]>([])
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [openId, setOpenId] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const next = await fetchDonationOverview()
      setReview(next.review)
      setTotals(next.totals)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load donations')
    }
  }, [])

  useEffect(() => {
    if (!owner) router.replace('/admin')
  }, [owner, router])

  useFocusEffect(
    useCallback(() => {
      if (owner) void load()
    }, [owner, load]),
  )

  const decide = async (item: DonationDetailsReview, decision: 'approve' | 'reject') => {
    if (busyId) return
    setBusyId(item.id)
    let failure = ''
    try {
      await reviewDonationDetails(item.id, decision)
      void refreshOpenNeeds(true)
    } catch (err) {
      failure = err instanceof Error ? err.message : 'Could not save the decision'
    }
    await load()
    if (failure) setError(failure)
    setBusyId('')
  }

  const row = (label: string, value: string, before?: string) =>
    value || before ? (
      <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.flex}>
          <Text style={styles.value} selectable>
            {value || 'None'}
          </Text>
          {before !== undefined && before !== value ? <Text style={styles.before}>{`Now: ${before || 'none'}`}</Text> : null}
        </View>
      </View>
    ) : null

  const reviewCard = (item: DonationDetailsReview) => {
    const live: DonationDetails | null = item.live
    const qrChanged = Boolean(live) && live?.qr !== item.qr
    return (
      <View key={item.id} style={styles.card}>
        <Text style={styles.name}>{item.mosqueName}</Text>
        <Text style={styles.muted}>{[item.city, live ? 'Change to approved details' : 'First time'].filter(Boolean).join(' · ')}</Text>
        {row('Name on the account', item.payeeName, live?.payeeName)}
        {row('GPay, PhonePe, Paytm', item.phone, live?.phone)}
        {row('UPI ID', item.upiId, live?.upiId)}
        {row('Mosque phone in the app', item.mosquePhone || 'None')}
        {row('Sent by', [item.senderName, item.senderMobile].filter(Boolean).join(' · '))}
        {item.qr ? (
          <>
            <Image source={{ uri: item.qr }} style={styles.qr} resizeMode="contain" accessibilityLabel="QR code" />
            <Text style={styles.muted}>
              {`${qrChanged ? 'The QR code is new. ' : ''}Scan it with your UPI app and check the name, without paying.`}
            </Text>
          </>
        ) : null}
        <View style={styles.actions}>
          <Pressable
            onPress={() => void decide(item, 'approve')}
            disabled={Boolean(busyId)}
            accessibilityRole="button"
            style={[styles.button, styles.approve, busyId ? styles.dim : null]}>
            {busyId === item.id ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.approveText}>Approve</Text>}
          </Pressable>
          <Pressable
            onPress={() => void decide(item, 'reject')}
            disabled={Boolean(busyId)}
            accessibilityRole="button"
            style={[styles.button, busyId ? styles.dim : null]}>
            <Text style={styles.buttonText}>Send back</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const totalCard = (item: MosqueDonationTotals) => {
    const open = openId === item.mosqueId
    const counts = [
      `${item.receivedCount} confirmed`,
      item.pendingCount ? `${item.pendingCount} to check` : '',
      item.notFoundCount ? `${item.notFoundCount} not found` : '',
    ]
    return (
      <View key={item.mosqueId} style={styles.card}>
        <Pressable onPress={() => setOpenId(open ? '' : item.mosqueId)} accessibilityRole="button" aria-expanded={open} style={styles.total}>
          <View style={styles.flex}>
            <Text style={styles.name}>{item.mosqueName}</Text>
            <Text style={styles.muted}>{[item.city, ...counts].filter(Boolean).join(' · ')}</Text>
          </View>
          <Text style={styles.amount}>{rupees(item.received)}</Text>
        </Pressable>
        {open ? <MosqueDonationsManager mosqueId={item.mosqueId} onChanged={() => void load()} /> : null}
      </View>
    )
  }

  if (!owner) return null

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={colors.primary} />}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Text style={styles.section}>Details to approve</Text>
      <Text style={styles.lead}>Call the mosque on a number you trust before you approve. Donors see the details only after that.</Text>
      {review === null && !error ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : null}
      {review?.length === 0 ? <Text style={styles.muted}>Nothing is waiting.</Text> : null}
      {review?.map(reviewCard)}

      <Text style={styles.section}>Confirmed by mosques</Text>
      <Text style={styles.lead}>Amounts each mosque says it received. PrayNow cannot check the bank, and donor names stay private.</Text>
      {review && !totals.length ? <Text style={styles.muted}>No donations yet.</Text> : null}
      {totals.map(totalCard)}
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 16, paddingBottom: 32, width: '100%', maxWidth: 720, alignSelf: 'center' },
  flex: { flex: 1, minWidth: 0 },
  section: { fontSize: 17, fontWeight: '700', color: colors.textPrimary, marginTop: 10 },
  lead: { fontSize: 13, color: colors.textSecondary, marginTop: 4, marginBottom: 12, lineHeight: 18 },
  loader: { marginVertical: 20 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.textPrimary, marginBottom: 10 },
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12,
    gap: 8,
  },
  name: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  muted: { fontSize: 12.5, lineHeight: 18, color: colors.textSecondary },
  row: { flexDirection: 'row', gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  label: { width: 130, fontSize: 12.5, lineHeight: 18, color: colors.textSecondary },
  value: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: colors.textPrimary },
  before: { fontSize: 12, lineHeight: 17, color: colors.textMuted },
  qr: { width: 200, height: 200, alignSelf: 'center', borderRadius: 12, backgroundColor: '#FFFFFF' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  button: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  buttonText: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  approve: { backgroundColor: '#155E4D', borderColor: '#155E4D' },
  approveText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  dim: { opacity: 0.6 },
  total: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  amount: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
}))
