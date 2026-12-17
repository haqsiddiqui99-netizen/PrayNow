import { Platform, type TextStyle } from 'react-native'
import type { LanguageCode } from '@/src/i18n/translations'

/** Hindi, Urdu and Arabic draw marks above the line that Latin fonts clip. */
export function needsScriptRoom(language: LanguageCode) {
  return language === 'hi' || language === 'ur' || language === 'ar'
}

/** Text size up to which script text gets its full boost, and from which it needs none. */
const FULL_BOOST_UNTIL = 16
const NO_BOOST_FROM = 26

/**
 * Urdu and Arabic letters are drawn far smaller than Latin ones at the same
 * font size, and Devanagari a little smaller, so small text is set larger.
 * Headings are already big enough and keep their size.
 */
export function scriptFontSize(fontSize: number, language: LanguageCode): number {
  if (!needsScriptRoom(language)) return fontSize
  const boost = language === 'hi' ? 1.5 : 2.5
  const share = Math.min(1, Math.max(0, (NO_BOOST_FROM - fontSize) / (NO_BOOST_FROM - FULL_BOOST_UNTIL)))
  return Math.round((fontSize + boost * share) * 2) / 2
}

/** Resizes one stylesheet entry for the script in use; entries that are not text pass through. */
export function scriptStyle(style: TextStyle, language: LanguageCode): TextStyle {
  if (!needsScriptRoom(language) || (style.fontSize == null && style.fontFamily == null && style.letterSpacing == null)) return style
  const next: TextStyle = { ...style }
  // Spaced letters break the joins between Arabic letters and Devanagari conjuncts.
  if (style.letterSpacing != null) next.letterSpacing = 0
  if (typeof style.fontSize === 'number') {
    const size = scriptFontSize(style.fontSize, language)
    next.fontSize = size
    if (typeof style.lineHeight === 'number' && size > style.fontSize) {
      next.lineHeight = Math.max(Math.round(style.lineHeight * (size / style.fontSize)), Math.ceil(size * 1.4))
    }
  }
  // The Latin webfonts have no such letters, and the browser's own pick is thin and tiny.
  if (Platform.OS === 'web' && style.fontFamily && !style.fontFamily.includes(',')) {
    next.fontFamily = `${style.fontFamily}, ${scriptFontFamily(language)}`
  }
  return next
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
