import { Platform, type TextStyle } from 'react-native'
import type { LanguageCode } from '@/src/i18n/translations'

/** Hindi, Urdu and Arabic draw marks above the line that Latin fonts clip. */
export function needsScriptRoom(language: LanguageCode) {
  return language === 'hi' || language === 'ur' || language === 'ar'
}

/**
 * Extra ascent room so matras (मात्रा / ी े ै ो ौ ं ँ), zer/zabar and tashkeel
 * stay visible. Also drops Latin display fonts whose metrics chop Indic glyphs.
 */
export function scriptTextStyle(fontSize: number, language: LanguageCode): TextStyle {
  if (!needsScriptRoom(language)) return {}
  const family = scriptFontFamily(language)
  return {
    // Devanagari needs ~0.55–0.65em above the baseline for upper matras.
    lineHeight: Math.ceil(fontSize * 1.65),
    paddingTop: Math.max(4, Math.round(fontSize * 0.28)),
    paddingBottom: Math.max(2, Math.round(fontSize * 0.1)),
    includeFontPadding: true,
    overflow: 'visible',
    // Negative letter-spacing from Latin display styles clips conjuncts.
    letterSpacing: 0,
    ...(family ? { fontFamily: family } : {}),
  }
}

/**
 * Prefer a system face that ships real Devanagari / Arabic glyphs.
 * Latin webfonts (Newsreader, Figtree) keep Latin line metrics and chop matras.
 */
export function scriptFontFamily(language: LanguageCode): string | undefined {
  if (language === 'hi') {
    // iOS: Kohinoor Devanagari is built in. Android: Roboto / Noto via sans-serif.
    return Platform.select({
      ios: 'KohinoorDevanagari-Semibold',
      android: 'sans-serif-medium',
      web: 'Noto Sans Devanagari, Noto Sans, sans-serif',
      default: undefined,
    })
  }
  if (language === 'ur' || language === 'ar') {
    return Platform.select({
      ios: 'GeezaPro-Bold',
      android: 'sans-serif-medium',
      web: 'Noto Naskh Arabic, Noto Sans Arabic, sans-serif',
      default: undefined,
    })
  }
  return undefined
}
