import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, FlatList, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import {
  certificateLater,
  certificateUrl,
  fetchCertificates,
  giveCertificate,
  takeBackCertificate,
  type Certificates,
  type GivenCertificate,
  type WaitingCertificate,
} from '@/src/services/certificates'
import { confirmAction } from '@/src/utils/confirm'
import { isAppAdmin } from '@/src/utils/roles'
import { shortDate } from '@/src/utils/timeAgo'

const failText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')
type Run = (work: () => Promise<Certificates>) => Promise<void>

/** The owner's yes or not yet for each thank-you certificate. */
export default function CertificatesScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const isOwner = isAppAdmin(user)
  const [data, setData] = useState<Certificates | null>(null)
  const [showGiven, setShowGiven] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run: Run = useCallback(async (work) => {
    setBusy(true)
    try {
      setData(await work())
      setError('')
    } catch (e) {
      setError(failText(e))
    } finally {
      setBusy(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      if (isOwner) void run(fetchCertificates)
      else router.replace('/admin')
    }, [isOwner, router, run]),
  )

  const items: (WaitingCertificate | GivenCertificate)[] = (showGiven ? data?.given : data?.waiting) ?? []
  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      data={items}
      keyExtractor={(item) => item.id}
      refreshing={false}
      onRefresh={() => void run(fetchCertificates)}
      ListHeaderComponent={
        <View>
          <Text style={styles.lead}>
            These admins checked their namaz times every week for 30 days. The certificate thanks them. It does not promise that every time was right.
          </Text>
          {data ? (
            <View style={styles.chips} accessibilityRole="radiogroup">
              {[false, true].map((value) => (
                <Pressable
                  key={String(value)}
                  onPress={() => setShowGiven(value)}
                  accessibilityRole="radio"
                  aria-checked={showGiven === value}
                  style={[styles.chip, showGiven === value && styles.chipOn]}>
                  <Text style={[styles.chipText, showGiven === value && styles.chipTextOn]}>
                    {value ? `Given (${data.given.length})` : `Waiting for you (${data.waiting.length})`}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!data && !error ? <ActivityIndicator color={paper.ink} style={styles.loader} /> : null}
        </View>
      }
      ListEmptyComponent={
        data ? (
          <View style={styles.empty}>
            <Ionicons name="ribbon-outline" size={26} color={paper.muted} />
            <Text style={styles.emptyText}>{showGiven ? 'No certificates given yet.' : 'Nobody is waiting. You will get a notification when someone is ready.'}</Text>
          </View>
        ) : null
      }
      renderItem={({ item }) =>
        'checks' in item ? <Waiting item={item} busy={busy} run={run} /> : <Given item={item} busy={busy} run={run} onError={setError} />
      }
    />
  )
}

function Waiting({ item, busy, run }: { item: WaitingCertificate; busy: boolean; run: Run }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const [name, setName] = useState(item.name)
  const [role, setRole] = useState(item.role)
  const answered = item.yes + item.no > 0
  const facts = [
    { good: true, text: `Checked the times ${item.checks} ${item.checks === 1 ? 'time' : 'times'}${item.lastCheck ? `, last on ${shortDate(item.lastCheck)}` : ''}` },
    answered
      ? { good: item.yes > item.no, text: `Followers in the last 30 days: ${item.yes} said right, ${item.no} said wrong` }
      : { good: false, text: 'No follower answers yet. You could call someone who prays there first.' },
    { good: !item.reports, text: item.reports ? `${item.reports} wrong-time ${item.reports === 1 ? 'report is' : 'reports are'} still open` : 'No wrong-time report is open' },
  ]
  const amber = mode === 'dark' ? '#F2C36B' : '#75500F'
  return (
    <View style={styles.card}>
      <Text style={styles.name}>{item.mosque}</Text>
      <Text style={styles.meta} selectable>
        {[item.area, item.mobile].filter(Boolean).join(' · ')}
      </Text>
      <View style={styles.facts}>
        {facts.map((fact) => (
          <View key={fact.text} style={styles.fact}>
            <Ionicons name={fact.good ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={17} color={fact.good ? paper.accent : amber} />
            <Text style={styles.factText}>{fact.text}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.label}>Name on the certificate</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} maxLength={80} placeholder="For example, Maulana Abdul Rahman" placeholderTextColor={paper.muted} />
      <Text style={styles.label}>Role</Text>
      <TextInput style={styles.input} value={role} onChangeText={setRole} maxLength={60} placeholder="For example, Imam" placeholderTextColor={paper.muted} />
      <View style={styles.actions}>
        <Pressable
          disabled={busy || name.trim().length < 2}
          onPress={() => void run(() => giveCertificate(item.id, name.trim(), role.trim()))}
          accessibilityRole="button"
          style={[styles.btn, styles.main, (busy || name.trim().length < 2) && styles.dim]}>
          <Text style={[styles.btnText, styles.mainText]}>Give certificate</Text>
        </Pressable>
        <Pressable disabled={busy} onPress={() => void run(() => certificateLater(item.id))} accessibilityRole="button" style={[styles.btn, busy && styles.dim]}>
          <Text style={styles.btnText}>Not yet</Text>
        </Pressable>
      </View>
      <Text style={styles.meta}>Not yet hides it for two weeks. They are not told.</Text>
    </View>
  )
}

function Given({ item, busy, run, onError }: { item: GivenCertificate; busy: boolean; run: Run; onError: (text: string) => void }) {
  const styles = useStyles()
  const takeBack = async () => {
    const yes = await confirmAction('Take back this certificate?', `The page of ${item.name}'s certificate stops working. A printed copy stays with them.`, 'Take back')
    if (yes) await run(() => takeBackCertificate(item.id))
  }
  return (
    <View style={styles.card}>
      <Text style={styles.name}>{item.name}</Text>
      <Text style={styles.meta}>{[item.role, item.mosque, item.area].filter(Boolean).join(' · ')}</Text>
      <Text style={styles.meta}>{`Given ${shortDate(item.givenAt)}`}</Text>
      <View style={styles.actions}>
        <Pressable onPress={() => void Linking.openURL(certificateUrl(item.path)).catch(() => onError('Could not open the certificate.'))} accessibilityRole="link" style={styles.btn}>
          <Text style={styles.btnText}>See or print</Text>
        </Pressable>
        <Pressable disabled={busy} onPress={() => void takeBack()} accessibilityRole="button" style={[styles.btn, busy && styles.dim]}>
          <Text style={styles.btnText}>Take back</Text>
        </Pressable>
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 40, width: '100%', maxWidth: 880, alignSelf: 'center' },
    lead: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, marginBottom: 14 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginBottom: 12 },
    loader: { marginTop: 32 },
    empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
    emptyText: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, textAlign: 'center' },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    name: { ...bold, fontSize: 16, color: paper.ink },
    meta: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 3 },
    facts: { gap: 7, marginTop: 12 },
    fact: { flexDirection: 'row', gap: 8 },
    factText: { ...med, flex: 1, fontSize: 13.5, lineHeight: 19, color: paper.ink },
    label: { ...bold, fontSize: 13, color: paper.muted, marginTop: 14, marginBottom: 6 },
    input: { ...med, fontSize: 15, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14, marginBottom: 4 },
    btn: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 13.5, color: paper.ink },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    dim: { opacity: 0.5 },
  }
})
