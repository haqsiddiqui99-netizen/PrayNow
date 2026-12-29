import { Ionicons } from '@expo/vector-icons'
import { Pressable, Text } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'

/** Hides one notice for this person, beside its Details button. */
export function HideNoticeButton({ label, color, onPress }: { /** Which notice, for screen readers. */ label: string; color: string; onPress: () => void }) {
  const styles = useStyles()
  const { t } = useLanguage()
  return (
    <Pressable
      onPress={(event) => {
        event.stopPropagation?.()
        onPress()
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={t('notices.hideA11y', { title: label })}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <Ionicons name="eye-off-outline" size={15} color={color} />
      <Text style={[styles.text, { color }]}>{t('notices.hide')}</Text>
    </Pressable>
  )
}

const useStyles = makeStyles(() => ({
  button: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 32, paddingHorizontal: 10 },
  text: { fontFamily: 'Figtree_700Bold', fontSize: 12.5 },
  pressed: { opacity: 0.7 },
}))
