import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { TranslationKey } from '@/src/i18n/translations'
import { createMosqueInvite, fetchMosqueInvites, revokeMosqueInvite, type MosqueInvite } from '@/src/services/api'
import { shareToWhatsApp } from '@/src/utils/share'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

const STATUS_LABEL: Record<MosqueInvite['status'], TranslationKey> = {
  pending: 'invite.pending',
  used: 'invite.used',
  expired: 'invite.expired',
  revoked: 'invite.revoked',
}

type MosqueOption = { id: string; name: string }

type Props = {
  /** One mosque fixes the target; several show a search to pick from. */
  mosques: MosqueOption[]
  title?: string
  lead?: string
}

/** Creates one-time admin codes for a mosque, tied to the invitee's mobile number. */
export function InviteAdminPanel({ mosques, title, lead }: Props) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, digits } = useLanguage()
  const dark = mode === 'dark'
  const ink = dark ? '#EAF3F0' : '#0F1F2E'
  const muted = dark ? '#9DBAB4' : '#5A6676'
  const single = mosques.length === 1 ? mosques[0] : null

  const [chosen, setPicked] = useState<MosqueOption | null>(null)
  const picked = single ?? chosen
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [issued, setIssued] = useState<{ code: string; invite: MosqueInvite } | null>(null)
  const [invites, setInvites] = useState<MosqueInvite[]>([])

  const refresh = useCallback(async () => {
    try {
      setInvites(await fetchMosqueInvites(single?.id))
    } catch {
      setInvites([])
    }
  }, [single?.id])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const matches = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return []
    return mosques.filter((m) => m.name.toLowerCase().includes(query)).slice(0, 6)
  }, [mosques, search])

  const create = async () => {
    if (!picked) {
      setNote(t('invite.needMosque'))
      return
    }
    if (!name.trim() || mobile.replace(/\D/g, '').length < 10) {
      setNote(t('invite.needPerson'))
      return
    }
    setBusy(true)
    setNote('')
    try {
      const result = await createMosqueInvite(picked.id, { name: name.trim(), mobile: mobile.trim() })
      setIssued(result)
      setName('')
      setMobile('')
      await refresh()
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('invite.fail'))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (invite: MosqueInvite) => {
    setNote('')
    try {
      await revokeMosqueInvite(invite.id)
      if (issued?.invite.id === invite.id) setIssued(null)
      await refresh()
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('invite.fail'))
    }
  }

  const share = () => {
    if (!issued) return
    void shareToWhatsApp(
      t('invite.shareText', {
        name: issued.invite.name,
        mosque: issued.invite.mosqueName,
        code: issued.code,
        mobile: issued.invite.mobile,
      }),
    )
  }

  return (
    <View>
      <Text style={styles.title}>{title ?? t('invite.title')}</Text>
      <Text style={styles.sub}>{lead ?? t('invite.lead')}</Text>

      {single ? null : (
        <>
          <Text style={styles.label}>{t('invite.mosque')}</Text>
          {picked ? (
            <Pressable style={styles.picked} onPress={() => setPicked(null)} accessibilityRole="button">
              <Ionicons name="business-outline" size={16} color={ink} />
              <Text style={styles.pickedText} numberOfLines={1}>
                {picked.name}
              </Text>
              <Ionicons name="close" size={16} color={muted} />
            </Pressable>
          ) : (
            <>
              <TextInput
                style={styles.input}
                value={search}
                onChangeText={setSearch}
                placeholder={t('invite.searchMosque')}
                placeholderTextColor={muted}
              />
              {matches.map((m) => (
                <Pressable
                  key={m.id}
                  style={styles.match}
                  onPress={() => {
                    setPicked(m)
                    setSearch('')
                  }}>
                  <Text style={styles.matchText} numberOfLines={1}>
                    {m.name}
                  </Text>
                </Pressable>
              ))}
            </>
          )}
        </>
      )}

      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={t('invite.name')}
        placeholderTextColor={muted}
        maxLength={120}
      />
      <TextInput
        style={styles.input}
        value={mobile}
        onChangeText={setMobile}
        placeholder={t('invite.mobile')}
        placeholderTextColor={muted}
        keyboardType="phone-pad"
        maxLength={16}
      />

      <Pressable style={[styles.button, busy && styles.dim]} disabled={busy} onPress={() => void create()}>
        {busy ? (
          <ActivityIndicator color={dark ? '#0F1F2E' : '#FFFFFF'} />
        ) : (
          <>
            <Ionicons name="key-outline" size={16} color={dark ? '#0F1F2E' : '#FFFFFF'} />
            <Text style={styles.buttonText}>{t('invite.create')}</Text>
          </>
        )}
      </Pressable>
      {note ? <Text style={styles.note}>{note}</Text> : null}

      {issued ? (
        <View style={styles.codeCard}>
          <Text style={styles.codeFor}>{t('invite.codeFor', { name: issued.invite.name })}</Text>
          <Text style={styles.code} selectable>
            {issued.code}
          </Text>
          <Text style={styles.codeHint}>{t('invite.codeOnce')}</Text>
          <Pressable style={styles.share} onPress={share} accessibilityRole="button">
            <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
            <Text style={styles.shareText}>{t('invite.share')}</Text>
          </Pressable>
        </View>
      ) : null}

      <Text style={styles.label}>{t('invite.recent')}</Text>
      {invites.length === 0 ? <Text style={styles.empty}>{t('invite.none')}</Text> : null}
      {invites.slice(0, 12).map((invite) => (
        <View key={invite.id} style={styles.item}>
          <View style={styles.copy}>
            <Text style={styles.name} numberOfLines={1}>
              {invite.name}
              {single ? '' : ` · ${invite.mosqueName}`}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {digits(invite.mobile)} · {t(STATUS_LABEL[invite.status])}
            </Text>
          </View>
          {invite.status === 'pending' ? (
            <Pressable hitSlop={8} onPress={() => void revoke(invite)} accessibilityRole="button">
              <Text style={styles.revoke}>{t('invite.cancel')}</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EAF3F0' : '#0F1F2E'
  const muted = dark ? '#9DBAB4' : '#5A6676'
  const chip = dark ? '#1C3330' : '#EEF1F6'
  const line = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,31,46,0.09)'
  return {
    title: { fontFamily: F.display, fontSize: 21, lineHeight: 25, color: ink, letterSpacing: -0.3 },
    sub: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 2, marginBottom: 4 },
    label: { fontFamily: F.bold, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase', color: muted, marginTop: 14, marginBottom: 2 },
    input: {
      marginTop: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 14,
      backgroundColor: chip,
      fontFamily: F.medium,
      fontSize: 14,
      color: ink,
    },
    picked: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 8,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 14,
      backgroundColor: chip,
    },
    pickedText: { flex: 1, fontFamily: F.semi, fontSize: 14, color: ink },
    match: { paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: line },
    matchText: { fontFamily: F.semi, fontSize: 13.5, color: ink },
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      height: 46,
      marginTop: 14,
      borderRadius: 23,
      backgroundColor: ink,
    },
    buttonText: { fontFamily: F.bold, fontSize: 15, color: dark ? '#0F1F2E' : '#FFFFFF' },
    dim: { opacity: 0.6 },
    note: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink, marginTop: 10 },
    codeCard: { marginTop: 14, padding: 16, borderRadius: 18, backgroundColor: chip, alignItems: 'center' },
    codeFor: { fontFamily: F.semi, fontSize: 12.5, color: muted },
    code: { fontFamily: F.bold, fontSize: 26, letterSpacing: 2, color: ink, marginTop: 6 },
    codeHint: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 6, textAlign: 'center' },
    share: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 12,
      paddingHorizontal: 16,
      height: 40,
      borderRadius: 20,
      backgroundColor: '#1FA855',
    },
    shareText: { fontFamily: F.bold, fontSize: 14, color: '#FFFFFF' },
    empty: { fontFamily: F.medium, fontSize: 12.5, color: muted, marginTop: 8 },
    item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: line },
    copy: { flex: 1, minWidth: 0 },
    name: { fontFamily: F.bold, fontSize: 14, color: ink },
    meta: { fontFamily: F.semi, fontSize: 12, color: muted, marginTop: 1 },
    revoke: { fontFamily: F.bold, fontSize: 12.5, color: '#C2321F' },
  }
})
