import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { DonateSheet } from '@/src/components/DonateSheet'
import { PageHeader } from '@/src/components/PageHeader'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchMyDonations, type Donation } from '@/src/services/donations'
import { donationDate, receiptMessage, rupees } from '@/src/utils/donation'
import { shareToWhatsApp } from '@/src/utils/share'

/** The signed-in user's own donations, what the mosque said about each, and their receipts. */
export default function MyDonationsScreen() {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const { t, digits, language } = useLanguage()
  const [list, setList] = useState<Donation[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [openId, setOpenId] = useState('')
  const [fixing, setFixing] = useState<Donation | null>(null)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      setList(await fetchMyDonations())
    } catch {
      setFailed(true)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      if (user) void load()
    }, [user, load]),
  )

  const when = (donation: Donation) => digits(donationDate(donation.createdAt, language))

  const line = (label: string, value: string) => (
    <View key={label} style={styles.line}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.value} selectable>
        {value}
      </Text>
    </View>
  )

  const receipt = (donation: Donation) => (
    <View style={styles.receipt}>
      <Text style={styles.receiptKicker}>{t('donate.receipt')}</Text>
      <Text style={styles.receiptMosque}>{donation.mosqueName}</Text>
      <Text style={styles.receiptAmount}>{digits(rupees(donation.amount))}</Text>
      {line(t('donate.from'), donation.donorName || t('donate.anonymousDonor'))}
      {line(t('donate.for'), donation.needTitle)}
      {line(t('donate.date'), when(donation))}
      {line(t('donate.receiptNo'), donation.receiptNo)}
      {line(t('donate.ref'), donation.reference)}
      <View style={styles.confirmed}>
        <Ionicons name="checkmark-circle" size={16} color={styles.green.color} />
        <Text style={styles.green}>{t('donate.byMosque')}</Text>
      </View>
      <Pressable
        onPress={() => void shareToWhatsApp(receiptMessage({ t, digits }, donation, donationDate(donation.createdAt, language)))}
        accessibilityRole="button"
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
        <Ionicons name="logo-whatsapp" size={16} color={paper.onInk} />
        <Text style={styles.buttonText}>{t('share.whatsapp')}</Text>
      </Pressable>
      <Text style={styles.notTax}>{t('donate.notTax')}</Text>
    </View>
  )

  const card = (donation: Donation) => {
    const open = openId === donation.id
    const status =
      donation.status === 'received' ? t('donate.received') : donation.status === 'not_found' ? t('donate.notFound') : t('donate.waiting')
    return (
      <View key={donation.id} style={styles.card}>
        <View style={styles.top}>
          <View style={styles.flex}>
            <Text style={styles.name}>{donation.needTitle}</Text>
            <Text style={styles.muted}>{`${donation.mosqueName} · ${when(donation)}`}</Text>
          </View>
          <Text style={styles.amount}>{digits(rupees(donation.amount))}</Text>
        </View>
        <View style={styles.bottom}>
          <View style={[styles.chip, donation.status === 'received' && styles.chipGreen, donation.status === 'not_found' && styles.chipGold]}>
            <Text style={styles.chipText}>{status}</Text>
          </View>
          {donation.receiptNo ? (
            <Pressable onPress={() => setOpenId(open ? '' : donation.id)} hitSlop={8} accessibilityRole="button" aria-expanded={open}>
              <Text style={styles.link}>{open ? t('needs.less') : t('donate.viewReceipt')}</Text>
            </Pressable>
          ) : null}
        </View>
        {donation.status === 'not_found' ? (
          <>
            <Text style={styles.muted}>{t('donate.notFoundHint')}</Text>
            <Pressable onPress={() => setFixing(donation)} accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
              <Text style={styles.buttonText}>{t('donate.fix')}</Text>
            </Pressable>
          </>
        ) : null}
        {open && donation.receiptNo ? receipt(donation) : null}
      </View>
    )
  }

  return (
    <View style={styles.page}>
      <PageHeader title={t('donate.mine')} topInset={insets.top} />
      {!user ? (
        <View style={styles.center}>
          <Text style={styles.empty}>{t('donate.signIn')}</Text>
          <Pressable onPress={() => router.push('/login')} accessibilityRole="button" style={styles.button}>
            <Text style={styles.buttonText}>{t('correction.signIn')}</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={paper.ink} />}>
          {failed && !list ? (
            <View style={styles.center}>
              <Text style={styles.empty}>{t('donate.loadFail')}</Text>
              <Pressable onPress={() => void load()} accessibilityRole="button" style={styles.button}>
                <Text style={styles.buttonText}>{t('common.retry')}</Text>
              </Pressable>
            </View>
          ) : !list ? (
            <ActivityIndicator color={paper.ink} style={styles.loader} />
          ) : !list.length ? (
            <Text style={styles.empty}>{t('donate.mineEmpty')}</Text>
          ) : (
            list.map(card)
          )}
        </ScrollView>
      )}
      {fixing ? (
        <DonateSheet
          mosqueId={fixing.mosqueId}
          mosqueName={fixing.mosqueName}
          needId=""
          needTitle={fixing.needTitle}
          fix={fixing}
          onClose={() => setFixing(null)}
          onSent={() => void load()}
        />
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { paddingHorizontal: 14, paddingTop: 6, gap: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
    center: { alignItems: 'center', padding: 24, gap: 14 },
    loader: { marginTop: 40 },
    empty: { fontFamily: 'Figtree_500Medium', fontSize: 14, lineHeight: 20, color: paper.muted, textAlign: 'center', marginTop: 24 },
    card: { gap: 10, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    flex: { flex: 1, minWidth: 0 },
    top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    name: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 20, color: paper.ink },
    muted: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    amount: { fontFamily: 'Newsreader_600SemiBold', fontSize: 20, lineHeight: 24, color: paper.ink },
    chip: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999, backgroundColor: paper.chip },
    chipGreen: { backgroundColor: dark ? '#17382F' : '#E3F2EC' },
    chipGold: { backgroundColor: dark ? '#3D3420' : '#FBF2DF' },
    chipText: { fontFamily: 'Figtree_600SemiBold', fontSize: 12, color: paper.ink },
    link: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink, textDecorationLine: 'underline' },
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 44,
      paddingHorizontal: 20,
      borderRadius: 22,
      backgroundColor: paper.ink,
    },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.onInk },
    pressed: { opacity: 0.75 },
    receipt: { paddingTop: 14, borderTopWidth: 1, borderTopColor: paper.line },
    receiptKicker: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted, textAlign: 'center' },
    receiptMosque: { fontFamily: 'Newsreader_600SemiBold', fontSize: 20, lineHeight: 25, color: paper.ink, textAlign: 'center' },
    receiptAmount: { fontFamily: 'Figtree_700Bold', fontSize: 28, color: paper.ink, textAlign: 'center', marginVertical: 8 },
    line: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: paper.line },
    value: { flexShrink: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 13, color: paper.ink, textAlign: 'right' },
    confirmed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12 },
    green: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, color: dark ? '#7FD3B8' : '#155E4D' },
    notTax: { fontFamily: 'Figtree_500Medium', fontSize: 11.5, lineHeight: 16, color: paper.muted, textAlign: 'center', marginTop: 10 },
  }
})
