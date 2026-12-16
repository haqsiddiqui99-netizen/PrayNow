import { uuid } from 'expo-modules-core'
import type { TranslationKey } from '@/src/i18n/translations'

// No 0/o, 1/l/i, so a password can be read out over the phone.
const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'

/** 8 easy-to-read characters, from the device's secure random source (via UUID v4). */
export function makePassword() {
  let out = ''
  const limit = 256 - (256 % PASSWORD_CHARS.length)
  while (out.length < 8) {
    const hex = uuid.v4().replace(/-/g, '')
    for (let i = 0; i < 16 && out.length < 8; i += 1) {
      // Bytes 6 and 8 of a v4 UUID carry fixed version bits.
      if (i === 6 || i === 8) continue
      const byte = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
      if (byte < limit) out += PASSWORD_CHARS[byte % PASSWORD_CHARS.length]
    }
  }
  return out
}

/** The WhatsApp message with someone's login. */
export function adminLoginText(
  t: (key: TranslationKey) => string,
  login: { intro: string; mosques: string[]; role?: string; mobile: string; password: string },
) {
  // The number and password are joined as typed: t() would turn their digits into Hindi or Urdu ones.
  return [
    login.intro,
    ...login.mosques.map((mosque) => `• ${mosque}`),
    '',
    ...(login.role ? [`${t('owner.adm.role')}: ${login.role}`] : []),
    `${t('owner.mobileLogin')}: ${login.mobile}`,
    `${t('owner.password')}: ${login.password}`,
    '',
    t('owner.adm.shareOutro'),
  ].join('\n')
}
