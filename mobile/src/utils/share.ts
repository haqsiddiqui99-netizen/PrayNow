import { Linking, Platform, Share } from 'react-native'
import type { useLanguage } from '@/src/context/LanguageContext'
import type { PrayerDay } from '@/src/components/PrayerHomeCard'
import type { MosqueEvent, MosqueJanaza } from '@/src/services/api'
import { REPEAT_LABEL, repeatOf } from '@/src/services/mosqueEvents'
import type { EidTimes } from '@/src/services/eid'
import type { Mosque, PrayerName } from '@/src/types'
import { getJumaSessions } from '@/src/utils/jumaTimings'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

export type ShareLang = Pick<
  ReturnType<typeof useLanguage>,
  't' | 'prayerName' | 'placeName' | 'mosqueName' | 'mosqueAddress' | 'formatClock' | 'digits'
>

/** Opens WhatsApp with the message ready; falls back to the phone's share sheet. */
export async function shareToWhatsApp(message: string): Promise<void> {
  const text = encodeURIComponent(message)
  if (Platform.OS === 'web') {
    await Linking.openURL(`https://wa.me/?text=${text}`)
    return
  }
  try {
    await Linking.openURL(`whatsapp://send?text=${text}`)
  } catch {
    await Share.share({ message })
  }
}

function mapLink(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`
}

/** The app's Play Store page. It works once the app is published there. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.praynow.app'

/** Turn on once anyone can install the app from there: it shows "Invite the imam" on phones. */
export const ON_PLAY_STORE: boolean = false

/** Minutes from midnight (may pass 1440) as "5:30 AM" in the reader's language. */
function clockOf(lang: ShareLang, min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  return lang.formatClock(`${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`)
}

function extraName(lang: ShareLang, name: string): string {
  if (name === 'Tulu Aftab') return lang.t('timings.tuluAftab')
  if (name === 'Sunset') return lang.t('timings.sunset')
  if (name === 'Last third of night') return lang.t('extra.lastThird')
  return lang.prayerName(name)
}

/** Today's times for WhatsApp: the five namaz with start and end, Sehri and Iftar, then the nafil times. */
export function todayTimesMessage(lang: ShareLang, city: string, day: PrayerDay): string {
  const date = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  const range = (a: number, b: number) => `${clockOf(lang, a)} – ${clockOf(lang, b)}`
  return [
    `*${lang.t('share.todayTitle', { city: lang.placeName(city) })}*`,
    lang.digits(`${date} · ${day.hijri}`),
    '',
    `*${lang.t('share.namazHeading')}*`,
    ...day.prayers.map((p) => `${lang.prayerName(p.name)}: ${range(p.start, p.end)}`),
    '',
    `*${lang.t('share.rozaHeading')}*`,
    `${lang.t('share.sehriEnds')}: ${clockOf(lang, day.sun.sehri)}`,
    `${lang.t('timings.eftari')}: ${clockOf(lang, day.sun.iftar)}`,
    '',
    `*${lang.t('home.nafilTitle')}*`,
    ...day.extras.map(
      (w) => `${extraName(lang, w.name)}: ${range(w.start, w.end)}${w.kind === 'avoid' ? ` · ${lang.t('home.avoid')}${w.name === 'Sunset' ? ` (${lang.t('extra.exceptAsr')})` : ''}` : ''}`,
    ),
    '',
    lang.t('share.appFooter'),
    PLAY_STORE_URL,
  ].join('\n')
}

export function mosqueMessage(lang: ShareLang, mosque: Mosque): string {
  const lines: string[] = [lang.mosqueName(mosque)]
  const place = [mosque.area, mosque.city].filter(Boolean).map((part) => lang.placeName(part)).join(', ')
  if (place) lines.push(place)
  const daily = mosque.venueType !== 'juma_only' && mosque.venueType !== 'taraweeh_only'
  const jamaat = !daily ? [] : PRAYERS.flatMap((p) => {
    const time = mosque.timings?.[p]?.jamat
    return time ? [`${lang.prayerName(p)}: ${lang.formatClock(time)}`] : []
  })
  if (jamaat.length) lines.push('', lang.t('share.jamaatToday'), ...jamaat)
  const juma = mosque.venueType === 'taraweeh_only' ? [] : getJumaSessions(mosque.jumaTimings, mosque.timings?.Dhuhr?.azan || '').filter((s) => s.namaz)
  if (mosque.venueType === 'taraweeh_only' && mosque.taraweeh?.enabled) lines.push('', `Taraweeh: ${lang.formatClock(mosque.taraweeh.startTime)} · ${mosque.taraweeh.rakahs} rak‘ahs`)
  if (juma.length) lines.push(`${lang.prayerName('juma')}: ${juma.map((s) => lang.formatClock(s.namaz)).join(' · ')}`)
  if (Number.isFinite(mosque.lat) && Number.isFinite(mosque.lng) && (mosque.lat || mosque.lng)) {
    lines.push('', `${lang.t('share.map')}: ${mapLink(mosque.lat, mosque.lng)}`)
  }
  if (mosque.phone) lines.push(`${lang.t('share.phone')}: ${mosque.phone}`)
  lines.push('', lang.t('share.footer'))
  return lines.join('\n')
}

/** Today at one mosque for its own WhatsApp group: jamaat times, then `extras` (classes and events). '' when there is nothing to send. */
export function groupMessage(lang: ShareLang, mosque: Mosque, now: Date, extras: string[]): string {
  const friday = now.getDay() === 5
  const juma = friday && mosque.venueType !== 'taraweeh_only'
    ? getJumaSessions(mosque.jumaTimings, mosque.timings?.Dhuhr?.azan || '').filter((s) => s.namaz).map((s) => lang.formatClock(s.namaz))
    : []
  const daily = mosque.venueType !== 'juma_only' && mosque.venueType !== 'taraweeh_only'
  const times = !daily ? [] : PRAYERS.flatMap((p) => {
    // Juma takes the place of Dhuhr.
    if (p === 'Dhuhr' && juma.length) return [`${lang.prayerName('juma')}: ${juma.join(' · ')}`]
    const time = (p === 'Maghrib' && mosque.maghribToday?.jamat) || mosque.timings?.[p]?.jamat
    return time ? [`${lang.prayerName(p)}: ${lang.formatClock(time)}`] : []
  })
  if (!daily && juma.length) times.push(`${lang.prayerName('juma')}: ${juma.join(' · ')}`)
  if (!times.length && !extras.length) return ''
  const date = now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  return [
    `*${lang.mosqueName(mosque)}*`,
    lang.digits(date),
    ...(times.length ? ['', `*${lang.t('share.jamaatToday')}*`, ...times] : []),
    ...(extras.length ? ['', ...extras] : []),
    '',
    ...(ON_PLAY_STORE ? [lang.t('share.appFooter'), PLAY_STORE_URL] : [lang.t('share.footer')]),
  ].join('\n')
}

/** Asks the imam of a mosque without an admin to look after its page. */
export function inviteImamMessage(lang: ShareLang, mosque: Mosque): string {
  return [lang.t('manage.inviteText', { mosque: lang.mosqueName(mosque) }), '', lang.t('manage.inviteHow', { button: lang.t('manage.mine') }), PLAY_STORE_URL].join('\n')
}

/** `name` and `day` are ready to read, e.g. "Eid al-Fitr" and "Tomorrow, Wed 10 March". */
export function eidMessage(lang: ShareLang, mosque: Mosque, eid: EidTimes, name: string, day: string): string {
  const lines = [`*${name}*`, day, '', lang.mosqueName(mosque)]
  if (eid.place) lines.push(lang.t('eid.at', { place: eid.place }))
  lines.push(
    ...eid.jamats.map((time, i) => `${eid.jamats.length === 1 ? lang.t('eid.jamat') : lang.t('eid.jamatNo', { n: i + 1 })}: ${lang.formatClock(time)}`),
  )
  if (eid.note) lines.push('', eid.note)
  // The map shows the mosque, so leave it out when the namaz is somewhere else.
  if (!eid.place && (mosque.lat || mosque.lng)) lines.push('', `${lang.t('share.map')}: ${mapLink(mosque.lat, mosque.lng)}`)
  lines.push('', lang.t('share.footer'))
  return lines.join('\n')
}

/** The whole month of sehri and iftar for WhatsApp. The rows are ready to read. */
export function ramadanMessage(
  lang: ShareLang,
  city: string,
  rows: { day: number; date: string; sehri: string; iftar: string }[],
  { startKnown, endKnown }: { startKnown: boolean; endKnown: boolean },
): string {
  const notes = [startKnown ? '' : lang.t('ramadan.startMoon'), endKnown ? '' : lang.t('ramadan.lastDay')].filter(Boolean)
  return [
    `*${lang.t('ramadan.shareTitle', { city: lang.placeName(city) })}*`,
    `${lang.t('share.sehriEnds')} – ${lang.t('timings.eftari')}`,
    '',
    ...rows.map((row) => `${lang.digits(row.day)}${row.day === 30 && !endKnown ? '*' : ''}. ${row.date}: ${row.sehri} – ${row.iftar}`),
    '',
    ...notes,
    ...(notes.length ? [''] : []),
    lang.t('share.appFooter'),
    PLAY_STORE_URL,
  ].join('\n')
}

/** "After Asr · Today 5:10 PM", "Before Asr · …", or just the time. */
export function janazaTimeLine(
  lang: Pick<ShareLang, 't' | 'prayerName'>,
  janaza: Pick<MosqueJanaza, 'afterPrayer' | 'beforePrayer'>,
  when: string,
): string {
  if (janaza.afterPrayer) return lang.t('janaza.afterAt', { prayer: lang.prayerName(janaza.afterPrayer), when })
  if (janaza.beforePrayer) return lang.t('janaza.beforeAt', { prayer: lang.prayerName(janaza.beforePrayer), when })
  return when
}

export function janazaMessage(
  lang: ShareLang,
  janaza: MosqueJanaza,
  when: string,
  mosque?: Pick<Mosque, 'lat' | 'lng'> | null,
): string {
  const lines = [lang.t('janaza.shareTitle')]
  if (janaza.deceasedName) lines.push(janaza.deceasedName)
  if (janaza.community) lines.push(janaza.community)
  lines.push(
    '',
    janazaTimeLine(lang, janaza, when),
    janaza.prayerPlace
      ? lang.t('janaza.placeAt', { place: janaza.prayerPlace })
      : lang.t('share.at', { mosque: lang.placeName(janaza.mosqueName) }),
  )
  if (janaza.prayerPlace) lines.push(lang.t('janaza.announcedBy', { mosque: lang.placeName(janaza.mosqueName) }))
  if (janaza.burial) lines.push(lang.t('janaza.burialAt', { place: janaza.burial }))
  if (janaza.note) lines.push('', janaza.note)
  // The map shows the mosque, so leave it out when the namaz is somewhere else.
  if (!janaza.prayerPlace && mosque && (mosque.lat || mosque.lng)) lines.push('', `${lang.t('share.map')}: ${mapLink(mosque.lat, mosque.lng)}`)
  lines.push('', lang.t('janaza.shareDua'), lang.t('share.footer'))
  return lines.join('\n')
}

/** `when` is the next session as the app already shows it, e.g. "Fri 14 Mar · 7:30 PM". */
export function eventMessage(
  lang: ShareLang,
  event: MosqueEvent,
  when: string,
  mosque?: Pick<Mosque, 'name' | 'nameHi' | 'nameUr' | 'nameAr' | 'lat' | 'lng'> | null,
): string {
  const repeat = repeatOf(event)
  const lines = [event.title, repeat === 'none' ? when : lang.t('share.repeatsFrom', { every: lang.t(REPEAT_LABEL[repeat]), when })]
  if (mosque?.name) lines.push(lang.t('share.at', { mosque: lang.mosqueName(mosque) }))
  if (event.details) lines.push('', event.details)
  if (mosque && (mosque.lat || mosque.lng)) lines.push('', `${lang.t('share.map')}: ${mapLink(mosque.lat, mosque.lng)}`)
  lines.push('', lang.t('share.footer'))
  return lines.join('\n')
}
