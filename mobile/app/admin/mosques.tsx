import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native'
import { radius } from '@/src/constants/theme'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchManagerMosques } from '@/src/services/api'
import type { Mosque } from '@/src/types'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { isAppAdmin } from '@/src/utils/roles'

export default function AdminMosquesScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const router = useRouter()
  const { user } = useAuth()
  const { t, placeName, mosqueName } = useLanguage()
  const [mosques, setMosques] = useState<Mosque[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setMosques(await fetchManagerMosques())
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.loadFail'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useFocusEffect(
    useCallback(() => {
      if (!isAppAdmin(user)) {
        router.replace('/admin')
        return
      }
      setLoading(true)
      void load()
    }, [load, user, router]),
  )

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
      <Pressable style={styles.add} onPress={() => router.push('/admin/mosque-form')}>
        <Text style={styles.addText}>{t('owner.addMosque')}</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && !mosques.length ? <ActivityIndicator color={colors.primary} /> : null}
      {mosques.map((m) => (
        <Pressable
          key={m.id}
          style={styles.card}
          onPress={() => router.push({ pathname: '/admin/mosque-form', params: { id: m.id } })}>
          <Text style={styles.name}>{mosqueName(m)}</Text>
          <Text style={styles.meta}>{placeName(m.area)}</Text>
        </Pressable>
      ))}
    </ScrollView>
  )
}

const useStyles = makeStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 16, paddingBottom: 40 },
  add: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 12,
  },
  addText: {color: '#fff', fontWeight: '800' },
  error: { color: colors.accent, marginBottom: 8 },
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 8,
  },
  name: {color: colors.textPrimary, fontWeight: '800', fontSize: 15 },
  meta: {color: colors.textMuted, fontSize: 12, marginTop: 4 },
}))
