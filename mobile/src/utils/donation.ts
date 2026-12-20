import { Linking, Platform } from 'react-native'
import type { ShareLang } from '@/src/utils/share'
import type { Donation, PublicDonationDetails } from '@/src/services/donations'

/** ₹12,500 with Indian grouping. */
export function rupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`
}

/** Digits only, for amount, phone and reference boxes. */
export const onlyDigits = (text: string, max: number) => text.replace(/\D/g, '').slice(0, max)

type CopyModule = { default: { setString: (text: string) => void } }

/** Copies text. Returns false when the device does not allow it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      await navigator.clipboard.writeText(text)
    } else {
      // React Native's own clipboard: it is in every installed build, so no new APK is needed.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const clipboard = require('react-native/Libraries/Components/Clipboard/Clipboard') as CopyModule
      clipboard.default.setString(text)
    }
    return true
  } catch {
    return false
  }
}

/** UPI apps only exist on phones, so a computer's browser never offers the button. */
export function canOpenUpi(details: PublicDonationDetails): boolean {
  if (!details.upiId) return false
  return Platform.OS !== 'web' || /android|iphone/i.test(navigator.userAgent)
}

/** Opens GPay, PhonePe or another UPI app with the mosque filled in. The donor types the amount there. */
export async function openUpiApp(details: PublicDonationDetails, note: string): Promise<boolean> {
  const query = [
    `pa=${details.upiId}`,
    `pn=${encodeURIComponent(details.payeeName)}`,
    'cu=INR',
    `tn=${encodeURIComponent(note.replace(/[^\p{L}\p{N} ]/gu, ' ').slice(0, 50).trim())}`,
  ].join('&')
  try {
    await Linking.openURL(`upi://pay?${query}`)
    return true
  } catch {
    return false
  }
}

export function donationDate(iso: string, language: string): string {
  const locale = language === 'hi' ? 'hi-IN' : language === 'ur' ? 'ur-PK' : language === 'ar' ? 'ar' : 'en-IN'
  try {
    return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  } catch {
    return ''
  }
}

/** The receipt as a WhatsApp message. */
export function receiptMessage(lang: Pick<ShareLang, 't' | 'digits'>, donation: Donation, date: string): string {
  const { t, digits } = lang
  return [
    `*${t('donate.receipt')}*`,
    donation.mosqueName,
    '',
    `${t('donate.amountShort')}: ${digits(rupees(donation.amount))}`,
    `${t('donate.from')}: ${donation.donorName || t('donate.anonymousDonor')}`,
    `${t('donate.for')}: ${donation.needTitle}`,
    `${t('donate.date')}: ${digits(date)}`,
    `${t('donate.receiptNo')}: ${donation.receiptNo}`,
    '',
    t('donate.byMosque'),
    t('donate.notTax'),
    '',
    t('share.footer'),
  ].join('\n')
}
