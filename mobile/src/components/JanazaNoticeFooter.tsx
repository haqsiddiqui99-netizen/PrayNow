import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { removeNotification } from '@/src/services/api'

/** Under a funeral notification: how long it stays, and "Remove" for anyone who wants it gone sooner. */
export function JanazaNoticeFooter({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      await removeNotification(id)
      showToast(t('ann.removed'))
      await onChanged()
    } catch {
      showToast(t('ann.fail'), 'cloud-offline-outline')
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.row}>
      <Text style={styles.stays}>{t('janaza.stays')}</Text>
      <Pressable
        disabled={busy}
        hitSlop={6}
        accessibilityRole="button"
        onPress={(event) => {
          event.stopPropagation?.()
          void remove()
        }}
        style={({ pressed }) => [styles.small, (pressed || busy) && styles.pressed]}>
        <Ionicons name="trash-outline" size={14} color={paperColors(mode).ink} />
        <Text style={styles.smallText}>{t('ann.remove')}</Text>
      </Pressable>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    stays: { flex: 1, minWidth: 110, fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    small: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: paper.chip },
    smallText: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: paper.ink },
    pressed: { opacity: 0.7 },
  }
})
