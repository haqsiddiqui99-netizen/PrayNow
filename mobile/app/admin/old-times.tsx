import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, FlatList, Linking, Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { confirmTimes, fetchOldTimes, type OldTimes } from '@/src/services/timesCheck'
import { confirmAction } from '@/src/utils/confirm'
import { isAppAdmin } from '@/src/utils/roles'
import { shortDate } from '@/src/utils/timeAgo'

const failText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

/** Mosques whose namaz times nobody confirmed in the last 30 days, oldest first. */
export default function OldTimesScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const isOwner = isAppAdmin(user)
  const [items, setItems] = useState<OldTimes[] | null>(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [noAdmin, setNoAdmin] = useState(false)

  const load = useCallback(async () => {
    try {
      setItems(await fetchOldTimes())
      setError('')
    } catch (e) {
      setError(failText(e))
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      if (isOwner) void load()
      else router.replace('/admin')
    }, [isOwner, load, router]),
  )

  const confirm = async (item: OldTimes) => {
    const sure = await confirmAction(
      'Times are right?',
      `Only if ${item.name} told you so. People will see that its times were checked today.`,
      'Yes, all right',
    )
    if (!sure) return
    setBusyId(item.id)
    setError('')
    try {
      await confirmTimes(item.id)
      setItems((list) => list?.filter((row) => row.id !== item.id) ?? null)
    } catch (e) {
      setError(failText(e))
    } finally {
      setBusyId(null)
    }
  }
  const call = async (mobile: string) => {
    try {
      await Linking.openURL(`tel:${mobile}`)
    } catch {
      setError(`Could not start the call. Number: ${mobile}`)
    }
  }

  const alone = items?.filter((item) => !item.admins.length) ?? []
  const shown = noAdmin ? alone : items ?? []
  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      data={shown}
      keyExtractor={(item) => item.id}
      refreshing={false}
      onRefresh={() => void load()}
      ListHeaderComponent={
        <View>
          <Text style={styles.lead}>
            Nobody confirmed these times in the last 30 days. Mosque admins get a reminder by themselves. For the others, call the mosque.
          </Text>
          {items?.length ? (
            <View style={styles.chips} accessibilityRole="radiogroup">
              {[false, true].map((value) => (
                <Pressable
                  key={String(value)}
                  onPress={() => setNoAdmin(value)}
                  accessibilityRole="radio"
                  aria-checked={noAdmin === value}
                  style={[styles.chip, noAdmin === value && styles.chipOn]}>
                  <Text style={[styles.chipText, noAdmin === value && styles.chipTextOn]}>
                    {value ? `No admin (${alone.length})` : `All (${items.length})`}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!items && !error ? <ActivityIndicator color={paper.ink} style={styles.loader} /> : null}
        </View>
      }
      ListEmptyComponent={
        items ? (
          <View style={styles.empty}>
            <Ionicons name="checkmark-circle-outline" size={26} color={paper.muted} />
            <Text style={styles.meta}>No old times here.</Text>
          </View>
        ) : null
      }
      renderItem={({ item }) => {
        const admin = item.admins[0]
        const answered = item.yes + item.no > 0
        return (
          <View style={[styles.card, busyId === item.id && styles.dim]}>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.meta}>{item.area}</Text>
            <Text style={styles.meta}>
              {[
                item.checkedAt ? `Checked ${shortDate(item.checkedAt)}` : 'Never checked',
                !admin ? 'No admin for times' : item.remindedAt ? `Admin reminded ${shortDate(item.remindedAt)}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {admin ? (
              <Text style={styles.meta} selectable>
                {[admin.name, admin.mobile].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            {answered ? <Text style={styles.answers}>{`Followers: ${item.yes} said right, ${item.no} said wrong`}</Text> : null}
            <View style={styles.actions}>
              {admin?.mobile ? (
                <Pressable onPress={() => void call(admin.mobile)} accessibilityRole="button" style={[styles.btn, styles.main]}>
                  <Ionicons name="call-outline" size={16} color={paper.onInk} />
                  <Text style={[styles.btnText, styles.mainText]}>Call</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => router.push(`/admin/mosque/${item.id}/timings`)} accessibilityRole="button" style={styles.btn}>
                <Text style={styles.btnText}>See or change times</Text>
              </Pressable>
              <Pressable onPress={() => void confirm(item)} disabled={busyId !== null} accessibilityRole="button" style={styles.btn}>
                <Text style={styles.btnText}>Times are right</Text>
              </Pressable>
            </View>
          </View>
        )
      }}
    />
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
    chips: { flexDirection: 'row', gap: 8, marginBottom: 14 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginBottom: 12 },
    loader: { marginTop: 32 },
    empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    name: { ...bold, fontSize: 16, color: paper.ink },
    meta: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 3 },
    answers: { ...bold, fontSize: 13.5, lineHeight: 19, color: paper.ink, marginTop: 6 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    btn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 42, paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 13.5, color: paper.ink },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    dim: { opacity: 0.5 },
  }
})
