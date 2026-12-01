import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { redeemMosqueInvite } from '@/src/services/api'

/** Turns a one-time code from the app owner or a mosque's admin into admin rights for that mosque. */
export default function JoinMosqueScreen() {
  const styles = useStyles()
  const { t, digits } = useLanguage()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { user, adoptSession } = useAuth()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    if (code.replace(/[^a-z0-9]/gi, '').length < 8) {
      setError(t('join.needCode'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await redeemMosqueInvite(code.trim())
      await adoptSession(result.token, result.user)
      showToast(t('join.done', { mosque: result.mosque?.name ?? '' }))
      router.replace('/my-mosque')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('join.fail'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 28 }}
      keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel={t('common.back')} style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={paper.ink} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('join.title')}</Text>
      </View>

      {user ? (
        <View style={styles.card}>
          <Text style={styles.intro}>{t('join.lead', { mobile: digits(user.mobile || '—') })}</Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={(value) => setCode(value.toUpperCase())}
            placeholder="PN-XXXX-XXXX"
            placeholderTextColor={paper.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={20}
            accessibilityLabel={t('join.codeLabel')}
            onSubmitEditing={() => void submit()}
          />
          <Pressable
            style={[styles.button, busy && styles.dim]}
            disabled={busy}
            onPress={() => void submit()}
            accessibilityRole="button">
            {busy ? <ActivityIndicator color={paper.page} /> : <Text style={styles.buttonText}>{t('join.submit')}</Text>}
          </Pressable>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Text style={styles.hint}>{t('join.hint')}</Text>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.intro}>{t('join.signIn')}</Text>
          <Pressable style={styles.button} onPress={() => router.push('/login')} accessibilityRole="button">
            <Text style={styles.buttonText}>{t('auth.signIn')}</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    page: { flex: 1, backgroundColor: paper.page },
    header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 12 },
    back: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.card },
    headerTitle: { fontFamily: 'Newsreader_600SemiBold', fontSize: 26, color: paper.ink, letterSpacing: -0.3 },
    card: { marginHorizontal: 12, padding: 16, borderRadius: 22, backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line },
    intro: { fontFamily: 'Figtree_500Medium', fontSize: 14, lineHeight: 20, color: paper.ink },
    input: {
      marginTop: 14,
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderRadius: 14,
      backgroundColor: paper.chip,
      fontFamily: 'Figtree_700Bold',
      fontSize: 20,
      letterSpacing: 2,
      textAlign: 'center',
      color: paper.ink,
    },
    button: { marginTop: 14, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.ink },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: paper.page },
    dim: { opacity: 0.6 },
    error: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, lineHeight: 18, color: '#C2321F', marginTop: 10 },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: paper.muted, marginTop: 14 },
  }
})
