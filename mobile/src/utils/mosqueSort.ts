import type { Mosque, PrayerName } from '@/src/types'
import type { TranslationKey } from '@/src/i18n/translations'
import { getCurrentPrayerForMosques, isFriday, parseTime } from '@/src/utils/prayerSchedule'

export type MosqueSortMode =
  | 'nearest'
  | 'farthest'
  | 'early-namaz'
  | 'late-namaz'
  | 'capacity-high'
  | 'capacity-low'

export type MosqueMadhabFilter =
  | 'all'
  | 'hanafi'
  | 'barelvi'
  | 'deobandi'
  | 'ahle-hadees'
  | 'shafii'
  | 'maliki'
  | 'hanbali'
  | 'jafri'
export type MosqueMadhabId = Exclude<MosqueMadhabFilter, 'all'>

/** @deprecated Use MosqueMadhabFilter */
export type MosqueSectFilter = MosqueMadhabFilter

/**
 * Barelvi and Deobandi both follow the Hanafi school, so they sit under it.
 * Ahle Hadees follow no single school, so they have their own entry.
 */
export const MOSQUE_MADHAB_OPTIONS: {
  id: MosqueMadhabFilter
  /** What is saved on the mosque. */
  label: string
  name: TranslationKey
  /** A clearer name for lists, where there is room. */
  longName?: TranslationKey
  imam?: TranslationKey
  parent?: 'hanafi'
}[] = [
  { id: 'all', label: 'All', name: 'maslak.all' },
  { id: 'hanafi', label: 'Hanafi', name: 'maslak.hanafi', imam: 'maslak.imamHanafi' },
  { id: 'barelvi', label: 'Barelvi', name: 'maslak.barelvi', longName: 'maslak.barelviLong', parent: 'hanafi' },
  { id: 'deobandi', label: 'Deobandi', name: 'maslak.deobandi', parent: 'hanafi' },
  { id: 'ahle-hadees', label: 'Ahle Hadees', name: 'maslak.ahleHadees' },
  { id: 'shafii', label: "Shafi'i", name: 'maslak.shafii', imam: 'maslak.imamShafii' },
  { id: 'maliki', label: 'Maliki', name: 'maslak.maliki', imam: 'maslak.imamMaliki' },
  { id: 'hanbali', label: 'Hanbali', name: 'maslak.hanbali', imam: 'maslak.imamHanbali' },
  { id: 'jafri', label: 'Jafri', name: 'maslak.jafri', imam: 'maslak.imamJafri' },
]

export const MOSQUE_MADHAB_IDS = MOSQUE_MADHAB_OPTIONS.map((o) => o.id).filter(
  (id): id is MosqueMadhabId => id !== 'all',
)

/** @deprecated Use MOSQUE_MADHAB_OPTIONS */
export const MOSQUE_SECT_OPTIONS = MOSQUE_MADHAB_OPTIONS

const MADHAB_ALIASES: Record<Exclude<MosqueMadhabFilter, 'all'>, string[]> = {
  hanafi: ['hanafi', 'hanafee'],
  barelvi: ['barelvi', 'barelwi', 'bareilvi'],
  deobandi: ['deobandi', 'deoband'],
  'ahle-hadees': ['ahle hadees', 'ahle hadith', 'ahle hadis', 'ahl-e-hadith', 'ahl-e-hadees'],
  shafii: ['shafii', 'shafi', 'shafei', "shafi'i"],
  maliki: ['maliki', 'maleki'],
  hanbali: ['hanbali', 'hambali'],
  jafri: ['jafri', 'jafari', 'jafariyya', "ja'fari", 'shia'],
}

function normalizeMadhab(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/['']/g, '')
    .replace(/\s+/g, '-')
}

/** The listed madhab a saved value names ("Shafi'i", "shafi"…), or null for anything else. */
export function madhabIdOf(value: string): MosqueMadhabId | null {
  const normalized = normalizeMadhab(value)
  return (
    MOSQUE_MADHAB_IDS.find(
      (id) => normalized === id || MADHAB_ALIASES[id].some((alias) => normalizeMadhab(alias) === normalized),
    ) ?? null
  )
}

/** Hanafi also covers the groups under it. */
function mosqueMatchesMadhab(mosqueSect: string, madhab: MosqueMadhabId): boolean {
  const id = madhabIdOf(mosqueSect)
  if (!id) return false
  return id === madhab || MOSQUE_MADHAB_OPTIONS.some((o) => o.id === id && o.parent === madhab)
}

/** Adds or removes one choice. Barelvi or Deobandi replaces Hanafi, to narrow the list, and the other way round. */
export function toggleMadhab(selected: readonly MosqueMadhabId[], id: MosqueMadhabId): MosqueMadhabId[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id)
  const parentOf = (x: MosqueMadhabId) => MOSQUE_MADHAB_OPTIONS.find((o) => o.id === x)?.parent
  return [...selected.filter((x) => x !== parentOf(id) && parentOf(x) !== id), id]
}

/** Many mosques are saved only as "Sunni", which covers several groups. */
export function isPlainSunni(value: string): boolean {
  return normalizeMadhab(value) === 'sunni'
}

/**
 * The school or group to show for a mosque, such as "Sunni · Deobandi".
 * Empty when it is not known or not one of ours: a wrong label is worse than none.
 */
export function mosqueSchoolLabel(value: string | null | undefined, t: (key: TranslationKey) => string): string {
  const id = madhabIdOf(value || '')
  const option = MOSQUE_MADHAB_OPTIONS.find((o) => o.id === id)
  if (!option) return isPlainSunni(value || '') ? t('maslak.sunni') : ''
  return option.parent ? `${t('maslak.sunni')} · ${t(option.name)}` : t(option.name)
}

/** Keeps mosques matching any selected madhab. Empty / `all` means no madhab filter. */
export function filterMosquesByMadhab(
  mosques: Mosque[],
  madhab: MosqueMadhabFilter | readonly MosqueMadhabId[],
): Mosque[] {
  const selected: MosqueMadhabId[] = Array.isArray(madhab)
    ? [...madhab]
    : madhab === 'all'
      ? []
      : [madhab]
  if (!selected.length) return mosques
  return mosques.filter((m) => selected.some((id) => mosqueMatchesMadhab(m.sect || '', id)))
}

/** @deprecated Use filterMosquesByMadhab */
export function filterMosquesBySect(
  mosques: Mosque[],
  sect: MosqueSectFilter | readonly MosqueMadhabId[],
): Mosque[] {
  return filterMosquesByMadhab(mosques, sect)
}

export type MosqueSortIcon =
  | 'navigate-outline'
  | 'time-outline'
  | 'people-outline'
  | 'compass-outline'
  | 'home-outline'
  | 'moon-outline'

export const MOSQUE_SORT_OPTIONS: {
  id: MosqueSortMode
  label: string
  labelKey: TranslationKey
  icon: MosqueSortIcon
}[] = [
  { id: 'nearest', label: 'Nearest', labelKey: 'sort.nearest', icon: 'navigate-outline' },
  { id: 'early-namaz', label: 'Early', labelKey: 'sort.early', icon: 'time-outline' },
  { id: 'late-namaz', label: 'Late', labelKey: 'sort.late', icon: 'moon-outline' },
  { id: 'farthest', label: 'Farthest', labelKey: 'sort.farthest', icon: 'compass-outline' },
  { id: 'capacity-high', label: 'Largest', labelKey: 'sort.largest', icon: 'people-outline' },
  { id: 'capacity-low', label: 'Smallest', labelKey: 'sort.smallest', icon: 'home-outline' },
]

export function formatCapacity(capacity: number): string {
  if (!capacity || capacity <= 0) return '—'
  if (capacity >= 10000) return `${Math.round(capacity / 1000)}k`
  if (capacity >= 1000) {
    const k = capacity / 1000
    return k % 1 === 0 ? `${k}k` : `${k.toFixed(1).replace(/\.0$/, '')}k`
  }
  return capacity.toLocaleString()
}

function getMosqueJamatTime(mosque: Mosque, prayerName: PrayerName, now: Date): string {
  if (prayerName === 'Dhuhr' && isFriday(now)) {
    return mosque.jumaTimings.namaz || mosque.timings.Dhuhr.jamat
  }
  return mosque.timings[prayerName]?.jamat ?? ''
}

export function getEarliestJamatTime(
  mosques: Mosque[],
  prayerName: PrayerName,
  now = new Date(),
): string | null {
  let earliest: { time: string; minutes: number } | null = null

  for (const mosque of mosques) {
    const jamat = getMosqueJamatTime(mosque, prayerName, now).trim()
    if (!jamat) continue

    const minutes = parseTime(jamat)
    if (!earliest || minutes < earliest.minutes) {
      earliest = { time: jamat, minutes }
    }
  }

  return earliest?.time ?? null
}

/** Orders by namaz time, nearest first when equal. Mosques with no time set go last either way. */
function byNamaz(prayerName: PrayerName, now: Date, direction: 1 | -1) {
  const minutes = (mosque: Mosque) => parseTime(getMosqueJamatTime(mosque, prayerName, now))
  return (a: Mosque, b: Mosque) => {
    const x = minutes(a)
    const y = minutes(b)
    const known = Number(Number.isNaN(x)) - Number(Number.isNaN(y))
    if (known !== 0) return known
    return (Number.isNaN(x) ? 0 : (x - y) * direction) || a.distance - b.distance
  }
}

export function sortMosques(mosques: Mosque[], mode: MosqueSortMode, now = new Date()): Mosque[] {
  const list = [...mosques]

  switch (mode) {
    case 'nearest':
      return list.sort((a, b) => a.distance - b.distance)
    case 'farthest':
      return list.sort((a, b) => b.distance - a.distance)
    case 'capacity-high':
      return list.sort((a, b) => b.capacity - a.capacity || a.distance - b.distance)
    case 'capacity-low':
      return list.sort((a, b) => a.capacity - b.capacity || a.distance - b.distance)
    case 'early-namaz': {
      const prayerName = getCurrentPrayerForMosques(now)?.name ?? 'Dhuhr'
      return list.sort(byNamaz(prayerName, now, 1))
    }
    case 'late-namaz': {
      const prayerName = getCurrentPrayerForMosques(now)?.name ?? 'Dhuhr'
      return list.sort(byNamaz(prayerName, now, -1))
    }
    default:
      return list
  }
}
