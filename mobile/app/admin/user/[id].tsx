import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useTheme } from '@/src/context/ThemeContext'
import { fetchAppUser, updateAppUser, type AppUserDetail, type UserPlan } from '@/src/services/api'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { shortDate, timeAgo } from '@/src/utils/timeAgo'

const ROLE_LABEL: Record<string, string> = { app_user: 'App user', mosque_manager: 'Mosque admin', admin: 'Owner' }

function confirmAction(title: string, message: string, ok: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`))
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ]),
  )
}

function inMonths(n: number) {
  const d = new Date()
  d.setMonth(d.getMonth() + n)
  return d.toISOString()
}

export default function UserDetailScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { user: me } = useAuth()
  const [u, setU] = useState<AppUserDetail | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    try {
      const detail = await fetchAppUser(String(id))
      setU(detail)
      setNote(detail.adminNote)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this user')
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const apply = async (body: Parameters<typeof updateAppUser>[1], done: string) => {
    if (!u) return
    setBusy(true)
    try {
      await updateAppUser(u.id, body)
      showToast(done)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  if (!u) {
    return (
      <View style={styles.center}>
        {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={paper.ink} />}
      </View>
    )
  }

  const isSelf = me?.id === u.id
  const deactivated = u.status === 'deactivated'
  const planChip = (plan: UserPlan, label: string) => (
    <Pressable
      key={plan}
      disabled={busy}
      onPress={() => void apply({ plan, planExpiresAt: plan === 'premium' ? u.planExpiresAt ?? inMonths(12) : null }, `Plan set to ${label}`)}
      style={[styles.chip, u.plan === plan && styles.chipOn]}>
      <Text style={[styles.chipText, u.plan === plan && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  )

  const stat = (label: string, value: string) => (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  )

  const initials = u.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?'

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.inner}>
        <View style={styles.head}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={styles.headText}>
            <Text style={styles.title}>{u.name}</Text>
            <Text style={styles.sub}>{[u.mobile, ROLE_LABEL[u.role]].filter(Boolean).join(' · ')}</Text>
            <View style={styles.tagRow}>
              <Text style={[styles.tag, deactivated ? styles.tagWarn : styles.tagInk]}>{deactivated ? 'Deactivated' : 'Active'}</Text>
              <Text style={styles.tag}>{u.plan === 'premium' ? 'Premium' : 'Free'}</Text>
              <Text style={styles.tag}>{u.activity === 'online' ? 'Online now' : u.activity === 'never' ? 'Never opened' : u.activity === 'inactive' ? 'Inactive' : 'Recently active'}</Text>
            </View>
          </View>
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.statGrid}>
          {stat('Joined', shortDate(u.createdAt))}
          {stat('Last seen', u.lastSeenAt ? timeAgo(u.lastSeenAt) : 'Not yet')}
          {stat('Last login', u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Not yet')}
          {stat('Logins', String(u.loginCount))}
          {stat('Device', u.platform || (u.devices[0]?.platform ?? '–'))}
          {stat('App version', u.appVersion || '–')}
        </View>

        <Text style={styles.section}>Plan</Text>
        <View style={styles.panel}>
          <View style={styles.chips}>{planChip('free', 'Free')}{planChip('premium', 'Premium')}</View>
          {u.plan === 'premium' ? (
            <>
              <Text style={styles.note}>Premium until {shortDate(u.planExpiresAt)}</Text>
              <View style={styles.chips}>
                {[1, 3, 6, 12].map((m) => (
                  <Pressable key={m} disabled={busy} style={styles.chip} onPress={() => void apply({ plan: 'premium', planExpiresAt: inMonths(m) }, `Premium for ${m} month${m > 1 ? 's' : ''}`)}>
                    <Text style={styles.chipText}>{m} month{m > 1 ? 's' : ''} from today</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <Text style={styles.note}>Free for now. Premium is how you will mark paying users once charging starts.</Text>
          )}
        </View>

        <Text style={styles.section}>Account</Text>
        <View style={styles.panel}>
          <Text style={styles.note}>
            {deactivated
              ? 'This account is blocked: the person cannot log in until you reactivate it.'
              : 'Deactivating blocks this person from logging in. Their data is kept, and you can reactivate them any time.'}
          </Text>
          {isSelf ? (
            <Text style={styles.note}>This is your own account.</Text>
          ) : (
            <Pressable
              disabled={busy}
              style={[styles.btn, deactivated ? styles.btnInk : styles.btnDanger]}
              onPress={async () => {
                if (!deactivated && !(await confirmAction(`Deactivate ${u.name}?`, 'They will not be able to log in until you reactivate them.', 'Deactivate'))) return
                void apply({ isActive: deactivated }, deactivated ? 'Account reactivated' : 'Account deactivated')
              }}>
              <Text style={[styles.btnText, deactivated ? styles.btnTextInk : styles.btnTextDanger]}>
                {deactivated ? 'Reactivate account' : 'Deactivate account'}
              </Text>
            </Pressable>
          )}
        </View>

        <Text style={styles.section}>Private note</Text>
        <View style={styles.panel}>
          <TextInput
            style={styles.input}
            value={note}
            onChangeText={setNote}
            placeholder="Only you can see this (e.g. paid by cash on 3 Mar)"
            placeholderTextColor={paper.faint}
            multiline
          />
          <Pressable disabled={busy || note === u.adminNote} style={[styles.btn, styles.btnInk, note === u.adminNote && styles.btnOff]} onPress={() => void apply({ adminNote: note }, 'Note saved')}>
            <Text style={[styles.btnText, styles.btnTextInk]}>Save note</Text>
          </Pressable>
        </View>

        {u.managedMosques.length > 0 ? (
          <>
            <Text style={styles.section}>Manages ({u.managedMosques.length})</Text>
            <View style={styles.panel}>
              {u.managedMosques.map((m) => (
                <Pressable key={m.id} style={styles.item} onPress={() => router.push({ pathname: '/admin/mosque-form', params: { id: m.id } })}>
                  <Text style={styles.itemName}>{m.name}</Text>
                  <Text style={styles.itemMeta}>{m.city}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        <Text style={styles.section}>Follows ({u.followedMosques.length})</Text>
        <View style={styles.panel}>
          {u.followedMosques.length === 0 ? <Text style={styles.note}>Not following any mosque.</Text> : null}
          {u.followedMosques.map((m) => (
            <View key={m.id} style={styles.item}>
              <Text style={styles.itemName}>{m.name}</Text>
              <Text style={styles.itemMeta}>{[m.city, m.since ? `since ${shortDate(m.since)}` : ''].filter(Boolean).join(' · ')}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.section}>Devices with notifications ({u.devices.length})</Text>
        <View style={styles.panel}>
          {u.devices.length === 0 ? <Text style={styles.note}>No device has notifications turned on.</Text> : null}
          {u.devices.map((d, i) => (
            <View key={i} style={styles.item}>
              <Text style={styles.itemName}>{d.platform}</Text>
              <Text style={styles.itemMeta}>updated {timeAgo(d.lastSeenAt)}</Text>
            </View>
          ))}
          <Text style={styles.note}>Mosque requests sent: {u.mosqueRequests}</Text>
        </View>
      </View>
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ mode }) => {
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 48 },
    inner: { width: '100%', maxWidth: 720, alignSelf: 'center' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.page },
    error: { ...bold, color: '#B3261E', marginVertical: 8 },
    head: { flexDirection: 'row', gap: 14, alignItems: 'center', marginBottom: 16 },
    avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: paper.ink, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...bold, fontSize: 20, color: paper.onInk },
    headText: { flex: 1 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 26, color: paper.ink },
    sub: { ...med, fontSize: 13, color: paper.muted, marginTop: 2 },
    tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
    tag: { ...bold, fontSize: 11, overflow: 'hidden', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, color: paper.ink, backgroundColor: paper.chip },
    tagInk: { color: paper.onInk, backgroundColor: paper.ink },
    tagWarn: { color: '#8A5A00', backgroundColor: '#FBEFD5' },
    statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    stat: { flexGrow: 1, flexBasis: '30%', backgroundColor: paper.card, borderRadius: 16, borderWidth: 1, borderColor: paper.line, padding: 12 },
    statLabel: { ...bold, fontSize: 10.5, letterSpacing: 0.6, textTransform: 'uppercase', color: paper.muted },
    statValue: { ...bold, fontSize: 15, color: paper.ink, marginTop: 4, textTransform: 'capitalize' },
    section: { ...bold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase', color: paper.muted, marginTop: 22, marginBottom: 8, marginHorizontal: 4 },
    panel: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14 },
    note: { ...med, fontSize: 12.5, color: paper.muted, lineHeight: 18, marginTop: 8 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, paddingHorizontal: 14, paddingVertical: 8 },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { ...bold, fontSize: 12.5, color: paper.muted },
    chipTextOn: { color: paper.onInk },
    input: { borderWidth: 1, borderColor: paper.line, borderRadius: 14, backgroundColor: paper.chip, color: paper.ink, ...med, fontSize: 14, padding: 12, minHeight: 70, textAlignVertical: 'top' },
    btn: { marginTop: 12, borderRadius: 999, paddingVertical: 12, alignItems: 'center', borderWidth: 1 },
    btnInk: { backgroundColor: paper.ink, borderColor: paper.ink },
    btnDanger: { backgroundColor: 'transparent', borderColor: '#B3261E' },
    btnOff: { opacity: 0.4 },
    btnText: { ...bold, fontSize: 14 },
    btnTextInk: { color: paper.onInk },
    btnTextDanger: { color: '#B3261E' },
    item: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: paper.line },
    itemName: { ...bold, fontSize: 14, color: paper.ink },
    itemMeta: { ...med, fontSize: 12, color: paper.muted, marginTop: 1 },
  }
})
