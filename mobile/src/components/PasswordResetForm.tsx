import { useEffect, useState } from 'react'
import { ActivityIndicator, BackHandler, Pressable, Text, TextInput, View } from 'react-native'
import { AUTH_PALETTE, useAuthStyles } from '@/src/components/authStyles'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { AppUser } from '@/src/services/authStorage'
import { completePasswordReset, requestPasswordReset } from '@/src/services/passwordReset'

const CODE_LENGTH = 6

/** Takes the code out of whatever is typed or pasted, even the whole WhatsApp message. */
const codeFrom = (text: string) => text.match(/\d{6}/)?.[0] ?? text.replace(/\D/g, '').slice(0, CODE_LENGTH)

/** Forgot password: ask for a code, then type it with a new password. */
export function PasswordResetForm({
  mobile,
  onMobile,
  onClose,
  onDone,
}: {
  mobile: string
  onMobile: (value: string) => void
  onClose: () => void
  onDone: (user: AppUser) => void
}) {
  const styles = useAuthStyles()
  const own = useStyles()
  const { mode } = useTheme()
  const c = AUTH_PALETTE[mode]
  const { t } = useLanguage()
  const { adoptSession } = useAuth()
  const [step, setStep] = useState<'mobile' | 'code'>('mobile')
  const [asked, setAsked] = useState(false)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'code') setStep('mobile')
      else onClose()
      return true
    })
    return () => back.remove()
  }, [step, onClose])

  const toCode = async (ask: boolean) => {
    if (mobile.length !== 10) {
      setError(t('auth.badMobile'))
      return
    }
    setError('')
    if (ask) {
      setBusy(true)
      try {
        await requestPasswordReset(mobile)
      } catch (err) {
        setError(err instanceof Error ? err.message : t('auth.failed'))
        return
      } finally {
        setBusy(false)
      }
    }
    setAsked(ask)
    setCode('')
    setStep('code')
  }

  const save = async () => {
    const next = password.trim()
    if (code.length !== CODE_LENGTH) return setError(t('reset.needCode'))
    if (next.length < 6) return setError(t('auth.shortPassword'))
    if (next !== confirm.trim()) return setError(t('auth.mismatch'))
    setError('')
    setBusy(true)
    try {
      const { token, user } = await completePasswordReset(mobile, code, next)
      await adoptSession(token, user)
      onDone(user)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.failed'))
    } finally {
      setBusy(false)
    }
  }

  const button = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" style={[styles.primaryBtn, busy && styles.btnDisabled]} onPress={onPress} disabled={busy}>
      {busy ? <ActivityIndicator color={c.buttonText} /> : <Text style={styles.primaryBtnText}>{label}</Text>}
    </Pressable>
  )
  const link = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" style={styles.guestBtn} onPress={onPress} disabled={busy}>
      <Text style={own.link}>{label}</Text>
    </Pressable>
  )
  const failed = error ? <Text style={styles.error}>{error}</Text> : null

  if (step === 'mobile') {
    return (
      <View style={own.form}>
        <Text style={own.title}>{t('reset.title')}</Text>
        <Text style={own.lead}>{t('reset.lead')}</Text>
        <View style={styles.field}>
          <Text style={styles.prefix}>+91</Text>
          <TextInput
            style={styles.input}
            value={mobile}
            onChangeText={(value) => onMobile(value.replace(/\D/g, '').slice(-10))}
            placeholder={t('auth.mobile')}
            placeholderTextColor={c.soft}
            keyboardType="phone-pad"
            autoComplete="tel"
          />
        </View>
        {failed}
        {button(t('reset.getCode'), () => void toCode(true))}
        {link(t('reset.haveCode'), () => void toCode(false))}
        {link(t('reset.backToSignIn'), onClose)}
      </View>
    )
  }

  const passwordField = (value: string, onChange: (text: string) => void, label: string, toggle: boolean) => (
    <View style={styles.field}>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        placeholder={label}
        placeholderTextColor={c.soft}
        secureTextEntry={!show}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
      />
      {toggle ? (
        <Pressable
          onPress={() => setShow((v) => !v)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={show ? t('auth.hidePassword') : t('auth.showPassword')}>
          <Text style={styles.showText}>{show ? 'Hide' : 'Show'}</Text>
        </Pressable>
      ) : null}
    </View>
  )

  return (
    <View style={own.form}>
      <Text style={own.title}>{t('reset.codeTitle')}</Text>
      <Text style={own.lead}>{t(asked ? 'reset.codeLead' : 'reset.codeLeadHave')}</Text>
      <View style={own.code}>
        <View style={own.boxes} pointerEvents="none">
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <View key={i} style={[own.box, i === Math.min(code.length, CODE_LENGTH - 1) && own.boxNow]}>
              <Text style={own.digit}>{code[i] ?? ''}</Text>
            </View>
          ))}
        </View>
        {/* One see-through field over the boxes, so pasting the code works too. */}
        <TextInput
          style={own.codeInput}
          value={code}
          onChangeText={(value) => setCode(codeFrom(value))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          caretHidden
          accessibilityLabel={t('reset.codeTitle')}
        />
      </View>
      {passwordField(password, setPassword, t('reset.newPassword'), true)}
      {passwordField(confirm, setConfirm, t('auth.confirm'), false)}
      {failed}
      {button(t('reset.save'), () => void save())}
      {link(t('reset.noCode'), () => {
        setError('')
        setStep('mobile')
      })}
      {link(t('reset.backToSignIn'), onClose)}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const c = AUTH_PALETTE[mode]
  return {
    form: { marginTop: 36 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 26, color: c.ink },
    lead: { fontFamily: 'Figtree_400Regular', fontSize: 14.5, lineHeight: 21, color: c.muted, marginTop: 6, marginBottom: 8 },
    link: { fontFamily: 'Figtree_500Medium', fontSize: 14, color: c.ink, textDecorationLine: 'underline' },
    code: { height: 56, marginTop: 10, marginBottom: 6 },
    // The digits of a code always run left to right.
    boxes: { flex: 1, flexDirection: 'row', direction: 'ltr', gap: 8 },
    box: { flex: 1, borderWidth: 1, borderColor: c.line, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    boxNow: { borderColor: c.ink },
    digit: { fontFamily: 'Figtree_600SemiBold', fontSize: 22, color: c.ink },
    codeInput: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      color: 'transparent',
      backgroundColor: 'transparent',
      borderWidth: 0,
      fontSize: 16,
      outlineWidth: 0,
    },
  }
})
