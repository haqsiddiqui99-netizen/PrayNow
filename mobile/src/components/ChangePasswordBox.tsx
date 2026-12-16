import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { changeMyPassword } from '@/src/services/api'

/** Account menu form: current password, then the new one. */
export function ChangePasswordBox({ onClose }: { onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const save = async () => {
    if (busy) return
    // Sign-in trims the password, so the new one is checked and saved trimmed too.
    const password = next.trim()
    if (!current) return setError(t('userMenu.currentNeeded'))
    if (password.length < 6) return setError(t('userMenu.newShort'))
    if (password === current.trim()) return setError(t('userMenu.newSame'))
    setBusy(true)
    setError('')
    try {
      await changeMyPassword(current, password)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('userMenu.passwordFailed'))
    } finally {
      setBusy(false)
    }
  }

  if (saved) {
    return (
      <View style={styles.box}>
        <Text style={styles.saved}>{t('userMenu.passwordSaved')}</Text>
        <Pressable style={({ pressed }) => [styles.btn, pressed && styles.pressed]} onPress={onClose} accessibilityRole="button">
          <Text style={styles.btnText}>{t('userMenu.passwordDone')}</Text>
        </Pressable>
      </View>
    )
  }

  const field = (label: string, value: string, onChange: (v: string) => void, isNew: boolean) => (
    <TextInput
      value={value}
      onChangeText={(v) => {
        onChange(v)
        setError('')
      }}
      secureTextEntry={!show}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={isNew ? 'new-password' : 'current-password'}
      placeholder={label}
      placeholderTextColor={paper.muted}
      accessibilityLabel={label}
      style={styles.input}
      editable={!busy}
      returnKeyType={isNew ? 'done' : 'next'}
      onSubmitEditing={isNew ? () => void save() : undefined}
    />
  )

  return (
    <View style={styles.box}>
      <View style={styles.top}>
        <Text style={styles.title}>{t('userMenu.changePassword')}</Text>
        <Pressable
          onPress={() => setShow((v) => !v)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={show ? t('auth.hidePassword') : t('auth.showPassword')}>
          <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={18} color={paper.muted} />
        </Pressable>
      </View>
      {field(t('userMenu.currentPassword'), current, setCurrent, false)}
      {field(t('userMenu.newPassword'), next, setNext, true)}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable
        style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
        onPress={() => void save()}
        disabled={busy}
        accessibilityRole="button">
        <Text style={styles.btnText}>{busy ? t('userMenu.saving') : t('userMenu.savePassword')}</Text>
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
        onPress={onClose}
        disabled={busy}
        accessibilityRole="button">
        <Text style={styles.btnText}>{t('userMenu.deleteCancel')}</Text>
      </Pressable>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    box: { paddingHorizontal: 14, paddingTop: 12 },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    input: {
      marginTop: 10,
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
      color: paper.ink,
    },
    error: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: mode === 'dark' ? '#FF9A8F' : '#B3261E', marginTop: 8 },
    saved: { fontFamily: 'Figtree_700Bold', fontSize: 13, lineHeight: 19, color: mode === 'dark' ? '#6EE7A0' : '#0E6B35' },
    btn: { paddingVertical: 13, alignItems: 'center' },
    btnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    pressed: { backgroundColor: paper.chip },
  }
})
