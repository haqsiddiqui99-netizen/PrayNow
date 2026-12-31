import { MaterialCommunityIcons } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { TranslationKey } from '@/src/i18n/translations'
import {
  fetchMosques,
  fetchMyAdminRequest,
  sendAdminRequest,
  type AdminRequest,
  type RoleAtMosque,
} from '@/src/services/api'
import type { Mosque } from '@/src/types'

const HIDDEN_KEY = 'praynow_manage_prompt_hidden'

const ROLES: Array<{ value: RoleAtMosque; label: TranslationKey }> = [
  { value: 'imam', label: 'manage.roleImam' },
  { value: 'committee', label: 'manage.roleCommittee' },
  { value: 'muezzin', label: 'manage.roleMuezzin' },
  { value: 'other', label: 'manage.roleOther' },
]

const F = {
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
} as const

/** Whether the user tapped "No" on the card; Settings can bring it back. */
export function useManagePromptHidden() {
  const [hidden, setHidden] = useState<boolean | null>(null)
  useEffect(() => {
    void AsyncStorage.getItem(HIDDEN_KEY).then((value) => setHidden(value === '1'))
  }, [])
  const update = useCallback((next: boolean) => {
    setHidden(next)
    void (next ? AsyncStorage.setItem(HIDDEN_KEY, '1') : AsyncStorage.removeItem(HIDDEN_KEY))
  }, [])
  return [hidden, update] as const
}

type Step = 'ask' | 'form'

/**
 * "Do you manage a mosque?" Yes sends a request to the app owner, who verifies and approves it.
 * With `mosque`, on that mosque's own page, it opens at the form with the mosque already chosen.
 */
export function ManageMosqueCard({ onHide, mosque }: { onHide: () => void; mosque?: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const { user, adoptSession } = useAuth()
  const [request, setRequest] = useState<AdminRequest | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [step, setStep] = useState<Step>(mosque ? 'form' : 'ask')
  const [mosques, setMosques] = useState<Mosque[]>([])
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<Mosque | null>(mosque ?? null)
  const [role, setRole] = useState<RoleAtMosque>('imam')
  const [note, setNote] = useState('')
  const [contactName, setContactName] = useState(user?.name ?? '')
  const [contactMobile, setContactMobile] = useState(user?.mobile ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useFocusEffect(
    useCallback(() => {
      let live = true
      void fetchMyAdminRequest()
        .then(async (result) => {
          if (!live) return
          if (result.token && result.user) await adoptSession(result.token, result.user)
          setRequest(result.request)
        })
        .catch(() => undefined)
        .finally(() => live && setLoaded(true))
      return () => {
        live = false
      }
    }, [adoptSession]),
  )

  useEffect(() => {
    if (mosque || step !== 'form' || mosques.length) return
    void fetchMosques()
      .then(setMosques)
      .catch(() => setError(t('manage.loadFail')))
  }, [mosque, step, mosques.length, t])

  const matches = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (query.length < 2) return []
    return mosques
      .filter((m) => `${m.name} ${m.area} ${m.address}`.toLowerCase().includes(query))
      .slice(0, 6)
  }, [mosques, search])

  const send = async () => {
    if (contactName.trim().length < 2) {
      setError(t('manage.needName'))
      return
    }
    if (contactMobile.replace(/\D/g, '').length < 10) {
      setError(t('manage.needMobile'))
      return
    }
    if (!picked) {
      setError(t('manage.needMosque'))
      return
    }
    setBusy(true)
    setError('')
    try {
      setRequest(
        await sendAdminRequest({
          mosqueId: picked.id,
          roleAtMosque: role,
          note: note.trim(),
          contactName: contactName.trim(),
          contactMobile: contactMobile.trim(),
        }),
      )
      setStep('ask')
      setPicked(null)
      setSearch('')
      setNote('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('manage.sendFail'))
    } finally {
      setBusy(false)
    }
  }

  if (!loaded) return null

  if (request?.status === 'pending') {
    return (
      <View style={[styles.card, mosque && styles.onPage]}>
        <View style={styles.head}>
          <View style={[styles.icon, { backgroundColor: paper.chip }]}>
            <MaterialCommunityIcons name="clock-outline" size={20} color={paper.ink} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.title}>{t('manage.pendingTitle')}</Text>
            <Text style={styles.sub}>{t('manage.pendingSub', { mosque: request.mosque.name })}</Text>
          </View>
        </View>
      </View>
    )
  }

  if (step === 'form') {
    return (
      <View style={[styles.card, mosque && styles.onPage]}>
        <Text style={styles.title}>{t(mosque ? 'manage.mine' : 'manage.formTitle')}</Text>
        <Text style={styles.sub}>{t('manage.formSub')}</Text>
        {mosque && request?.status === 'rejected' && request.mosque.id === String(mosque.id) ? (
          <Text style={styles.rejected}>
            {t('manage.rejected', { mosque: request.mosque.name })}
            {request.reviewNote ? ` ${request.reviewNote}` : ''}
          </Text>
        ) : null}

        <Text style={styles.label}>{t('manage.yourName')}</Text>
        <TextInput
          style={styles.input}
          value={contactName}
          onChangeText={setContactName}
          placeholder={t('manage.namePh')}
          placeholderTextColor={paper.muted}
          autoComplete="name"
          maxLength={120}
        />
        <Text style={styles.label}>{t('manage.yourMobile')}</Text>
        <TextInput
          style={styles.input}
          value={contactMobile}
          onChangeText={(value) => setContactMobile(value.replace(/[^\d+\s]/g, ''))}
          placeholder={t('manage.mobilePh')}
          placeholderTextColor={paper.muted}
          keyboardType="phone-pad"
          autoComplete="tel"
          maxLength={16}
        />

        <Text style={styles.label}>{t('manage.mosque')}</Text>
        {picked ? (
          <Pressable style={styles.picked} disabled={Boolean(mosque)} onPress={() => setPicked(null)} accessibilityRole="button">
            <MaterialCommunityIcons name="mosque" size={16} color={paper.ink} />
            <View style={styles.flex}>
              <Text style={styles.pickedName} numberOfLines={1}>
                {picked.name}
              </Text>
              {picked.area || picked.address ? (
                <Text style={styles.pickedSub} numberOfLines={1}>
                  {picked.area || picked.address}
                </Text>
              ) : null}
            </View>
            {mosque ? null : <MaterialCommunityIcons name="close" size={16} color={paper.muted} />}
          </Pressable>
        ) : (
          <>
            <TextInput
              style={styles.input}
              value={search}
              onChangeText={setSearch}
              placeholder={t('manage.searchPh')}
              placeholderTextColor={paper.muted}
            />
            {matches.map((m) => (
              <Pressable
                key={m.id}
                style={styles.match}
                onPress={() => {
                  setPicked(m)
                  setError('')
                }}>
                <Text style={styles.pickedName} numberOfLines={1}>
                  {m.name}
                </Text>
                {m.area || m.address ? (
                  <Text style={styles.pickedSub} numberOfLines={1}>
                    {m.area || m.address}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </>
        )}

        <Text style={styles.label}>{t('manage.role')}</Text>
        <View style={styles.chips}>
          {ROLES.map((item) => (
            <Pressable
              key={item.value}
              onPress={() => setRole(item.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: role === item.value }}
              style={[styles.chip, role === item.value && styles.chipOn]}>
              <Text style={[styles.chipText, role === item.value && styles.chipTextOn]}>{t(item.label)}</Text>
            </Pressable>
          ))}
        </View>

        <TextInput
          style={[styles.input, styles.note]}
          value={note}
          onChangeText={setNote}
          placeholder={t('manage.notePh')}
          placeholderTextColor={paper.muted}
          multiline
          maxLength={500}
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.buttons}>
          <Pressable style={[styles.ghost, styles.flex]} onPress={() => (mosque ? onHide() : setStep('ask'))} accessibilityRole="button">
            <Text style={styles.ghostText}>{t('admin.cancel')}</Text>
          </Pressable>
          <Pressable
            style={[styles.solid, styles.flex, busy && styles.dim]}
            disabled={busy}
            onPress={() => void send()}
            accessibilityRole="button">
            {busy ? <ActivityIndicator color={paper.page} /> : <Text style={styles.solidText}>{t('manage.send')}</Text>}
          </Pressable>
        </View>
      </View>
    )
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: paper.chip }]}>
          <MaterialCommunityIcons name="mosque" size={20} color={paper.ink} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>{t('manage.askTitle')}</Text>
          <Text style={styles.sub}>{t('manage.askSub')}</Text>
        </View>
      </View>
      {request?.status === 'rejected' ? (
        <Text style={styles.rejected}>
          {t('manage.rejected', { mosque: request.mosque.name })}
          {request.reviewNote ? ` ${request.reviewNote}` : ''}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <Pressable style={[styles.ghost, styles.flex]} onPress={onHide} accessibilityRole="button">
          <Text style={styles.ghostText}>{t('manage.no')}</Text>
        </Pressable>
        <Pressable
          style={[styles.solid, styles.flex]}
          onPress={() => {
            setError('')
            setStep('form')
          }}
          accessibilityRole="button">
          <Text style={styles.solidText}>{t('manage.yes')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    card: {
      backgroundColor: paper.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: paper.line,
      marginTop: 10,
      padding: 14,
    },
    /** The mosque page spaces its own cards. */
    onPage: { marginTop: 0 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    flex: { flex: 1, minWidth: 0 },
    title: { fontFamily: F.bold, fontSize: 15, color: paper.ink },
    sub: { fontFamily: F.body, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 2 },
    rejected: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: '#C2321F', marginTop: 10 },
    buttons: { flexDirection: 'row', gap: 10, marginTop: 12 },
    solid: { height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.ink },
    solidText: { fontFamily: F.bold, fontSize: 14, color: paper.page },
    ghost: {
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.chip,
    },
    ghostText: { fontFamily: F.bold, fontSize: 14, color: paper.ink },
    dim: { opacity: 0.6 },
    label: { fontFamily: F.bold, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase', color: paper.muted, marginTop: 14, marginBottom: 6 },
    input: {
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 14,
      backgroundColor: paper.chip,
      fontFamily: F.medium,
      fontSize: 14,
      color: paper.ink,
    },
    note: { marginTop: 12, minHeight: 64, textAlignVertical: 'top' },
    match: { paddingVertical: 9, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: paper.line },
    picked: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 14,
      backgroundColor: paper.chip,
    },
    pickedName: { fontFamily: F.semi, fontSize: 14, color: paper.ink },
    pickedSub: { fontFamily: F.body, fontSize: 12, color: paper.muted, marginTop: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { fontFamily: F.semi, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.page },
    error: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: '#C2321F', marginTop: 10 },
  }
})
