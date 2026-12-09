import { StyleSheet, Text, type StyleProp, type TextProps, type TextStyle } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { scriptTextStyle } from '@/src/utils/scriptText'

function fontSizeOf(style: StyleProp<TextStyle> | undefined, fallback: number) {
  const flat = StyleSheet.flatten(style)
  return typeof flat?.fontSize === 'number' ? flat.fontSize : fallback
}

/**
 * Text that keeps Hindi/Urdu/Arabic matras visible: system Indic font,
 * looser line height, and top padding so Latin webfont metrics cannot clip them.
 */
export function ScriptText({
  style,
  fontSize,
  children,
  ...rest
}: TextProps & {
  /** When set, used for script metrics; otherwise taken from `style.fontSize`. */
  fontSize?: number
}) {
  const { language } = useLanguage()
  const size = fontSize ?? fontSizeOf(style, 16)
  return (
    <Text {...rest} style={[style, scriptTextStyle(size, language)]}>
      {children}
    </Text>
  )
}
