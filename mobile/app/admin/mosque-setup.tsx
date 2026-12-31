import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, FlatList, Linking, Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchIncomplete, markMosqueAsked, type IncompleteMosque, type SetupId } from '@/src/services/mosqueSetup'
import { whatsappDigits } from '@/src/utils/halalContact'
import { isAppAdmin } from '@/src/utils/roles'
import { shortDate } from '@/src/utils/timeAgo'

const WORD: Record<SetupId, string> = {
  times: 'namaz times',
  juma: 'Juma time',
  school: 'school or group',
  facilities: 'facilities',
  imam: "imam's name",
}
const words = (ids: SetupId[]) => ids.map((id) => WORD[id]).join(', ')
const failText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

/** Names only what this admin is allowed to add. */
function whatsappUrl(mosque: IncompleteMosque, admin: IncompleteMosque['admins'][number]) {
  const text = [
    `Assalamu alaikum${admin.name ? ` ${admin.name}` : ''}. The page of ${mosque.name} on PrayNow still needs: ${words(admin.can)}.`,
    'Please open the PrayNow app, go to My mosque and tap Add. It takes a few minutes. JazakAllah khair.',
  ].join('\n\n')
  return `https://wa.me/${whatsappDigits(admin.mobile)}?text=${encodeURIComponent(text)}`
}

/** Mosques whose page still misses something, the emptiest first. */
export default function MosqueSetupScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const isOwner = isAppAdmin(user)
  const [items, setItems] = useState<IncompleteMosque[] | null>(null)
  const [error, setError] = useState('')
  const [noAdmin, setNoAdmin] = useState(false)

  const load = useCallback(async () => {
    try {
      setItems(await fetchIncomplete())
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

  const write = async (mosque: IncompleteMosque, admin: IncompleteMosque['admins'][number]) => {
    setError('')
    try {
      await Linking.openURL(whatsappUrl(mosque, admin))
    } catch {
      setError(`Could not open WhatsApp. Number: ${admin.mobile}`)
      return
    }
    try {
      const { askedAt } = await markMosqueAsked(mosque.id)
      setItems((list) => list?.map((row) => (row.id === mosque.id ? { ...row, askedAt } : row)) ?? null)
    } catch {
      // Only the date is missing then.
    }
  }

  const alone = items?.filter((item) => !item.admins.length) ?? []
  const looked = items?.filter((item) => item.admins.length) ?? []
  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      data={noAdmin ? alone : looked}
      keyExtractor={(item) => item.id}
      refreshing={false}
      onRefresh={() => void load()}
      ListHeaderComponent={
        <View>
          <Text style={styles.lead}>
            These pages still miss something, the emptiest first. WhatsApp opens with a message ready. You press send yourself.
          </Text>
          {items ? (
            <View style={styles.chips} accessibilityRole="radiogroup">
              {[false, true].map((value) => (
                <Pressable
                  key={String(value)}
                  onPress={() => setNoAdmin(value)}
                  accessibilityRole="radio"
                  aria-checked={noAdmin === value}
                  style={[styles.chip, noAdmin === value && styles.chipOn]}>
                  <Text style={[styles.chipText, noAdmin === value && styles.chipTextOn]}>
                    {value ? `No admin (${alone.length})` : `Has an admin (${looked.length})`}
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
            <Text style={styles.meta}>Nothing is missing here.</Text>
          </View>
        ) : null
      }
      renderItem={({ item }) => {
        const admin = item.admins.find((a) => a.can.length > 0 && a.mobile)
        return (
          <View style={styles.card}>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.meta}>{item.area}</Text>
            <Text style={styles.missing}>{`Missing: ${words(item.missing)}`}</Text>
            {admin ? (
              <Text style={styles.meta} selectable>
                {[admin.name, admin.mobile].filter(Boolean).join(' · ')}
              </Text>
            ) : item.admins.length ? (
              <Text style={styles.meta}>Its admins do not have access to add these, or have no mobile number.</Text>
            ) : null}
            {item.askedAt ? <Text style={styles.meta}>{`WhatsApp opened ${shortDate(item.askedAt)}`}</Text> : null}
            <View style={styles.actions}>
              {admin ? (
                <Pressable onPress={() => void write(item, admin)} accessibilityRole="button" style={[styles.btn, styles.whatsapp]}>
                  <Ionicons name="logo-whatsapp" size={17} color="#FFFFFF" />
                  <Text style={[styles.btnText, styles.whatsappText]}>WhatsApp</Text>
                </Pressable>
              ) : null}
              {!item.admins.length ? (
                <Pressable
                  onPress={() => router.push({ pathname: '/admin/manager-add', params: { mosqueId: item.id } })}
                  accessibilityRole="button"
                  style={[styles.btn, styles.main]}>
                  <Text style={[styles.btnText, styles.mainText]}>Add admin</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => router.push({ pathname: '/admin/mosque-form', params: { id: item.id } })}
                accessibilityRole="button"
                style={styles.btn}>
                <Text style={styles.btnText}>Fill in myself</Text>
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
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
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
    missing: { ...bold, fontSize: 13.5, lineHeight: 19, color: paper.ink, marginTop: 6 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    btn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 42, paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 13.5, color: paper.ink },
    whatsapp: { backgroundColor: '#1B5E52' },
    whatsappText: { color: '#FFFFFF' },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
  }
})
