import { MaterialCommunityIcons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchMyAdminChanges, sendAdminChange, type AdminChange } from '@/src/services/api'

const F = {
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
} as const

type Step = 'idle' | 'mobile' | 'step_down'

/** Lets a mosque admin step down or move the account to a new number; the app owner approves both. */
export function AdminRoleCard({ mosque }: { mosque: { id: string; name: string } }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, mosqueName: localizedMosqueName } = useLanguage()
  const { user, adoptSession, logout } = useAuth()
  const [changes, setChanges] = useState<AdminChange[]>([])
  const [step, setStep] = useState<Step>('idle')
  const [newMobile, setNewMobile] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useFocusEffect(
    useCallback(() => {
      let live = true
      void fetchMyAdminChanges()
        .then(async (result) => {
          if (!live) return
          if (result.signOut) return logout()
          if (result.token && result.user) await adoptSession(result.token, result.user)
          setChanges(result.changes)
        })
        .catch(() => undefined)
      return () => {
        live = false
      }
    }, [adoptSession, logout]),
  )

  const latest = (kind: AdminChange['kind']) =>
    changes.find((c) => c.kind === kind && (kind === 'change_mobile' || c.mosque?.id === mosque.id))
  const mobileChange = latest('change_mobile')
  const stepDown = latest('step_down')

  const close = () => {
    setStep('idle')
    setNewMobile('')
    setNote('')
    setError('')
  }

  const send = async () => {
    if (step === 'mobile' && newMobile.replace(/\D/g, '').length < 10) {
      setError(t('role.needMobile'))
      return
    }
    setBusy(true)
    setError('')
    try {
      setChanges(
        await sendAdminChange(
          step === 'mobile'
            ? { kind: 'change_mobile', newMobile: newMobile.trim(), note: note.trim() }
            : { kind: 'step_down', mosqueId: mosque.id, note: note.trim() },
        ),
      )
      close()
      showToast(t('role.sent'))
    } catch (e) {
      setError(e instanceof Error ? e.message : t('manage.sendFail'))
    } finally {
      setBusy(false)
    }
  }

  const mosqueName = localizedMosqueName(mosque)

  if (step !== 'idle') {
    const forMobile = step === 'mobile'
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{forMobile ? t('role.mobileTitle') : t('role.stepTitle', { mosque: mosqueName })}</Text>
        <Text style={styles.sub}>{forMobile ? t('role.mobileSub') : t('role.stepSub')}</Text>
        {forMobile ? (
          <>
            <Text style={styles.meta}>{t('role.currentMobile', { mobile: user?.mobile || '—' })}</Text>
            <Text style={styles.label}>{t('role.newMobile')}</Text>
            <TextInput
              style={styles.input}
              value={newMobile}
              onChangeText={(value) => setNewMobile(value.replace(/[^\d+\s]/g, ''))}
              placeholder={t('manage.mobilePh')}
              placeholderTextColor={paper.muted}
              keyboardType="phone-pad"
              autoComplete="tel"
              maxLength={16}
            />
          </>
        ) : null}
        <TextInput
          style={[styles.input, styles.note]}
          value={note}
          onChangeText={setNote}
          placeholder={forMobile ? t('role.notePh') : t('role.reasonPh')}
          placeholderTextColor={paper.muted}
          multiline
          maxLength={500}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.buttons}>
          <Pressable style={[styles.ghost, styles.flex]} onPress={close} accessibilityRole="button">
            <Text style={styles.ghostText}>{t('admin.cancel')}</Text>
          </Pressable>
          <Pressable
            style={[forMobile ? styles.solid : styles.danger, styles.flex, busy && styles.dim]}
            disabled={busy}
            onPress={() => void send()}
            accessibilityRole="button">
            {busy ? (
              <ActivityIndicator color={forMobile ? paper.page : '#fff'} />
            ) : (
              <Text style={[styles.solidText, !forMobile && styles.onDanger]}>{t('role.send')}</Text>
            )}
          </Pressable>
        </View>
      </View>
    )
  }

  const status = (change: AdminChange | undefined, pending: string, rejected: string) => {
    if (change?.status === 'pending') {
      return (
        <View style={styles.status}>
          <MaterialCommunityIcons name="clock-outline" size={15} color={paper.muted} />
          <Text style={[styles.meta, styles.flex]}>{pending}</Text>
        </View>
      )
    }
    if (change?.status === 'rejected') {
      return (
        <Text style={styles.error}>
          {rejected}
          {change.reviewNote ? ` ${change.reviewNote}` : ''}
        </Text>
      )
    }
    return null
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: paper.chip }]}>
          <MaterialCommunityIcons name="account-cog-outline" size={20} color={paper.ink} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>{t('role.title')}</Text>
          <Text style={styles.sub}>{t('role.sub')}</Text>
        </View>
      </View>
      {status(mobileChange, t('role.pendingMobile', { mobile: mobileChange?.newMobile ?? '' }), t('role.rejectedMobile'))}
      {status(stepDown, t('role.pendingStep', { mosque: mosqueName }), t('role.rejectedStep'))}
      <View style={styles.buttons}>
        {mobileChange?.status !== 'pending' ? (
          <Pressable style={[styles.ghost, styles.flex]} onPress={() => setStep('mobile')} accessibilityRole="button">
            <Text style={styles.ghostText}>{t('role.changeMobile')}</Text>
          </Pressable>
        ) : null}
        {stepDown?.status !== 'pending' ? (
          <Pressable style={[styles.ghost, styles.flex]} onPress={() => setStep('step_down')} accessibilityRole="button">
            <Text style={[styles.ghostText, styles.dangerText]}>{t('role.stepDown')}</Text>
          </Pressable>
        ) : null}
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
      marginHorizontal: 10,
      marginTop: 10,
      padding: 14,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    flex: { flex: 1, minWidth: 0 },
    title: { fontFamily: F.bold, fontSize: 15, color: paper.ink },
    sub: { fontFamily: F.body, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 2 },
    meta: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 8 },
    status: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 4 },
    buttons: { flexDirection: 'row', gap: 10, marginTop: 12 },
    solid: { height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.ink },
    danger: { height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#C2321F' },
    solidText: { fontFamily: F.bold, fontSize: 14, color: paper.page },
    onDanger: { color: '#fff' },
    ghost: {
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.chip,
    },
    ghostText: { fontFamily: F.bold, fontSize: 13.5, color: paper.ink },
    dangerText: { color: '#C2321F' },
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
    error: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: '#C2321F', marginTop: 10 },
  }
})
