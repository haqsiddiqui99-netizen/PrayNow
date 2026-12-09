import type { TextStyle } from 'react-native'
import type { LanguageCode } from '@/src/i18n/translations'

/** Hindi, Urdu and Arabic draw marks above the line that Latin fonts clip. */
export function needsScriptRoom(language: LanguageCode) {
  return language === 'hi' || language === 'ur' || language === 'ar'
}

/**
 * Extra ascent padding + looser line height so matras (मात्रा), zer/zabar and
 * tashkeel stay visible inside chips, titles and tab labels.
 */
export function scriptTextStyle(fontSize: number, language: LanguageCode): TextStyle {
  if (!needsScriptRoom(language)) return {}
  return {
    lineHeight: Math.ceil(fontSize * 1.48),
    paddingTop: Math.max(2, Math.round(fontSize * 0.14)),
    includeFontPadding: true,
  }
}