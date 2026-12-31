import { MaterialCommunityIcons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { ManageMosqueCard } from '@/src/components/ManageMosqueCard'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { ON_PLAY_STORE, inviteImamMessage, shareToWhatsApp } from '@/src/utils/share'

/** The invitation needs somewhere to get the app, so phones only show it once the app is on the Play Store. */
const CAN_INVITE = ON_PLAY_STORE || __DEV__

/** On the page of a mosque nobody looks after: ask to manage it, or invite its imam. */
export function NoAdminCard({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { user } = useAuth()
  const lang = useLanguage()
  const { t } = lang
  const [asking, setAsking] = useState(false)

  // Older servers don't say, so only a clear "no" counts. The app owner already manages every mosque.
  if (mosque.hasAdmin !== false || user?.role === 'admin') return null
  if (asking && user) return <ManageMosqueCard mosque={mosque} onHide={() => setAsking(false)} />

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('manage.noneTitle')}</Text>
      <Text style={styles.sub}>{t(CAN_INVITE ? 'manage.noneSubInvite' : 'manage.noneSub')}</Text>
      <Pressable onPress={() => (user ? setAsking(true) : router.push('/login'))} accessibilityRole="button" style={styles.main}>
        <Text style={styles.mainText}>{t('manage.mine')}</Text>
      </Pressable>
      {CAN_INVITE ? (
        <Pressable
          onPress={() => void shareToWhatsApp(inviteImamMessage(lang, mosque)).catch(() => {})}
          accessibilityRole="button"
          style={styles.invite}>
          <MaterialCommunityIcons name="whatsapp" size={18} color={paper.ink} />
          <Text style={styles.inviteText}>{t('manage.invite')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const button = { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' } as const
  return {
    card: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: paper.ink },
    sub: { fontFamily: 'Figtree_400Regular', fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    main: { ...button, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.page, textAlign: 'center' },
    invite: { ...button, flexDirection: 'row', gap: 8, backgroundColor: paper.chip, marginTop: 8 },
    inviteText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink },
  }
})
