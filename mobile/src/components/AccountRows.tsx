import { MaterialCommunityIcons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { ChangePasswordBox } from '@/src/components/ChangePasswordBox'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { deleteAccount } from '@/src/services/api'
import { forgetBackup } from '@/src/services/backup'

/**
 * "Change password" and "Delete account" rows for the Settings card on the More page.
 * Each opens its form right under the row. Shown only to signed-in users.
 */
export function AccountRows() {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const router = useRouter()
  const { user, logout } = useAuth()
  const { t } = useLanguage()
  const [openRow, setOpenRow] = useState<'password' | 'delete' | null>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!user) return null

  const closeDelete = () => {
    setOpenRow(null)
    setPassword('')
    setError('')
  }

  const onDelete = async () => {
    setBusy(true)
    setError('')
    try {
      await deleteAccount(password)
      await forgetBackup()
      closeDelete()
      await logout()
      router.replace('/login')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('userMenu.deleteFailed'))
    } finally {
      setBusy(false)
    }
  }

  const row = (key: 'password' | 'delete', icon: 'key-outline' | 'account-remove-outline', label: string, danger = false) => (
    <Pressable
      onPress={() => (openRow === key ? (key === 'delete' ? closeDelete() : setOpenRow(null)) : (closeDelete(), setOpenRow(key)))}
      accessibilityRole="button"
      aria-expanded={openRow === key}
      style={({ pressed }) => [styles.row, styles.rowBorder, pressed && styles.pressed]}>
      <View style={styles.chip}>
        <MaterialCommunityIcons name={icon} size={18} color={danger ? paper.muted : paper.ink} />
      </View>
      <Text style={[styles.title, danger && styles.titleMuted]}>{label}</Text>
      <MaterialCommunityIcons name={openRow === key ? 'chevron-up' : 'chevron-down'} size={20} color={paper.muted} />
    </Pressable>
  )

  return (
    <>
      {row('password', 'key-outline', t('userMenu.changePassword'))}
      {openRow === 'password' ? (
        <View style={styles.body}>
          <ChangePasswordBox onClose={() => setOpenRow(null)} />
        </View>
      ) : null}
      {row('delete', 'account-remove-outline', t('userMenu.delete'), true)}
      {openRow === 'delete' ? (
        <View style={[styles.body, styles.deleteBody]}>
          <Text style={styles.hint}>{t('userMenu.deleteHint')}</Text>
          <TextInput
            value={password}
            onChangeText={(value) => {
              setPassword(value)
              setError('')
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={t('userMenu.deletePassword')}
            placeholderTextColor={paper.muted}
            style={styles.input}
            editable={!busy}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable
            style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
            onPress={() => void onDelete()}
            disabled={busy || password.length === 0}
            accessibilityRole="button">
            <Text style={[styles.btnText, styles.danger]}>{busy ? t('userMenu.deleteBusy') : t('userMenu.deleteConfirm')}</Text>
          </Pressable>
          <Pressable style={({ pressed }) => [styles.btn, pressed && styles.pressed]} onPress={closeDelete} accessibilityRole="button">
            <Text style={styles.btnText}>{t('userMenu.deleteCancel')}</Text>
          </Pressable>
        </View>
      ) : null}
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const danger = mode === 'dark' ? '#FF9A8F' : '#B3261E'
  return {
    // Same row as the other settings on the More page.
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    pressed: { opacity: 0.7 },
    chip: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    title: { flex: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 15, color: paper.ink },
    titleMuted: { color: paper.muted },
    body: { paddingBottom: 4 },
    deleteBody: { paddingHorizontal: 14 },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: paper.muted },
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
    error: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: danger, marginTop: 8 },
    btn: { paddingVertical: 13, alignItems: 'center' },
    btnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    danger: { color: danger },
  }
})
