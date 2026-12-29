import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native'
import { useTheme } from '@/src/context/ThemeContext'
import { fetchBankProof, type AccountChecks, type DonationDetailsReview } from '@/src/services/donations'
import { makeAdminStyles } from '@/src/utils/adminTheme'

/** App owner: what to check before a donation account goes live. The server checks the same things again. */
export function DonationAccountChecks({
  item,
  busy,
  onApprove,
  onReject,
}: {
  item: DonationDetailsReview
  busy: boolean
  onApprove: (checks: AccountChecks) => void
  onReject: () => void
}) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [proof, setProof] = useState('')
  const [loading, setLoading] = useState(false)
  const [proofChecked, setProofChecked] = useState(false)
  const [bankName, setBankName] = useState('')
  const [callNote, setCallNote] = useState('')
  const [note, setNote] = useState('')

  const openProof = async () => {
    setLoading(true)
    setNote('')
    try {
      setProof(await fetchBankProof(item.id))
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not open the bank proof')
    } finally {
      setLoading(false)
    }
  }

  const approve = () => {
    if (!proofChecked) return setNote('Open the bank proof, then tick that it shows the same name.')
    if (!bankName.trim()) return setNote('Enter the name your UPI app shows.')
    if (!item.confirmed && callNote.trim().length < 3) return setNote('Write who you called at the mosque.')
    setNote('')
    onApprove({ proofChecked, bankName: bankName.trim(), callNote: callNote.trim() })
  }

  const step = (done: boolean, title: string) => (
    <View style={styles.head}>
      <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={done ? '#1B7F5C' : colors.textMuted} />
      <Text style={styles.title}>{title}</Text>
    </View>
  )

  return (
    <View style={styles.wrap}>
      <View style={styles.step}>
        {step(proofChecked, '1. Bank proof')}
        {!item.hasProof ? (
          <Text style={styles.muted}>None was sent. Send it back and ask for it.</Text>
        ) : proof ? (
          <>
            <Image source={{ uri: proof }} style={styles.proof} resizeMode="contain" accessibilityLabel="Bank proof" />
            <Pressable
              onPress={() => setProofChecked((on) => !on)}
              accessibilityRole="checkbox"
              aria-checked={proofChecked}
              style={styles.tick}>
              <Ionicons name={proofChecked ? 'checkbox' : 'square-outline'} size={20} color={colors.textPrimary} />
              <Text style={styles.tickText}>{`It shows "${item.payeeName}"`}</Text>
            </Pressable>
          </>
        ) : (
          <Pressable onPress={() => void openProof()} disabled={loading} accessibilityRole="button" style={styles.open}>
            {loading ? <ActivityIndicator color={colors.textPrimary} /> : <Text style={styles.buttonText}>Open bank proof</Text>}
          </Pressable>
        )}
      </View>

      <View style={styles.step}>
        {step(Boolean(bankName.trim()), '2. Name the bank has')}
        <Text style={styles.muted}>
          {item.upiId && item.qr
            ? 'Enter the UPI ID in your UPI app, then scan the QR code. Both must show the same name. Do not pay.'
            : 'Look the account up in your UPI app, without paying, and copy the name it shows.'}
        </Text>
        <TextInput
          value={bankName}
          onChangeText={setBankName}
          placeholder="Name your UPI app shows"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Name your UPI app shows"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={160}
          style={styles.input}
        />
      </View>

      <View style={styles.step}>
        {step(item.confirmed || callNote.trim().length >= 3, '3. Second person')}
        {item.confirmed ? (
          <Text style={styles.muted}>{`${item.confirmedName} confirmed it from their own login.`}</Text>
        ) : (
          <>
            <Text style={styles.muted}>
              {item.confirmerName
                ? `Waiting for ${[item.confirmerName, item.confirmerMobile].filter(Boolean).join(' · ')}. If they cannot use the app, call the mosque on a number you trust.`
                : 'The mosque has no other admin. Call it on a number you trust, not one from the sender.'}
            </Text>
            <TextInput
              value={callNote}
              onChangeText={setCallNote}
              placeholder="Who you called, like Imran Ali, President"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Who you called"
              maxLength={200}
              style={styles.input}
            />
          </>
        )}
      </View>

      {note ? <Text style={styles.note}>{note}</Text> : null}
      <View style={styles.actions}>
        <Pressable onPress={approve} disabled={busy} accessibilityRole="button" style={[styles.button, styles.approve, busy && styles.dim]}>
          {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.approveText}>Approve</Text>}
        </Pressable>
        <Pressable onPress={onReject} disabled={busy} accessibilityRole="button" style={[styles.button, busy && styles.dim]}>
          <Text style={styles.buttonText}>Send back</Text>
        </Pressable>
      </View>
    </View>
  )
}

const useStyles = makeAdminStyles(({ colors }) => ({
  wrap: { gap: 10 },
  step: { gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  muted: { fontSize: 12.5, lineHeight: 18, color: colors.textSecondary },
  proof: { width: '100%', height: 260, borderRadius: 12, backgroundColor: colors.surface1 },
  tick: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
  tickText: { flex: 1, fontSize: 13.5, color: colors.textPrimary },
  open: { minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, borderWidth: 1, borderColor: colors.border },
  input: {
    fontSize: 14,
    color: colors.textPrimary,
    backgroundColor: colors.surface0,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  note: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.textPrimary },
  actions: { flexDirection: 'row', gap: 10 },
  button: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: colors.border },
  buttonText: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  approve: { backgroundColor: '#155E4D', borderColor: '#155E4D' },
  approveText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  dim: { opacity: 0.6 },
}))
