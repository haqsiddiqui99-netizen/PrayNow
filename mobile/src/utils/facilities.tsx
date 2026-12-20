import type { ReactNode } from 'react'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { facilityTranslationKey, type TranslationKey } from '@/src/i18n/translations'

export type FacilityIconMeta = { lib: 'ion' | 'mci'; name: string }

export const FACILITY_ICONS: Record<string, FacilityIconMeta> = {
  'Wudu Area': { lib: 'mci', name: 'water-outline' },
  Wazu: { lib: 'mci', name: 'water-outline' },
  Washroom: { lib: 'mci', name: 'paper-roll-outline' },
  Parking: { lib: 'ion', name: 'car-outline' },
  'Two-wheeler parking': { lib: 'mci', name: 'moped-outline' },
  'Four-wheeler parking': { lib: 'ion', name: 'car-outline' },
  'Chairs available': { lib: 'mci', name: 'sofa-single-outline' },
  'Drinking water': { lib: 'mci', name: 'cup-water' },
  WiFi: { lib: 'ion', name: 'wifi-outline' },
  'Wheelchair access': { lib: 'mci', name: 'wheelchair-accessibility' },
  'Women section': { lib: 'ion', name: 'woman-outline' },
  'Women prayer area': { lib: 'ion', name: 'woman-outline' },
  Library: { lib: 'ion', name: 'library-outline' },
  AC: { lib: 'mci', name: 'air-conditioner' },
  'Historical site': { lib: 'mci', name: 'bank' },
}

/** Core amenities shown on home mosque cards. */
export const HOME_AMENITY_CATALOG = [
  { key: 'wudu', label: 'Wazu', shortLabel: 'Wazu', canonical: 'Wudu Area', aliases: ['Wudu Area', 'Wazu'] },
  { key: 'parking', label: 'Parking', shortLabel: 'Parking', canonical: 'Parking', aliases: ['Parking', 'Two-wheeler parking', 'Four-wheeler parking'] },
  { key: 'washroom', label: 'Washroom', shortLabel: 'Washroom', canonical: 'Washroom', aliases: ['Washroom'] },
  {
    key: 'women',
    label: 'Women area',
    shortLabel: 'Women area',
    canonical: 'Women section',
    aliases: ['Women section', 'Women prayer area'],
  },
  {
    key: 'wheelchair',
    label: 'Wheelchair',
    shortLabel: 'Access',
    canonical: 'Wheelchair access',
    aliases: ['Wheelchair access'],
  },
] as const

export type HomeAmenityKey = (typeof HOME_AMENITY_CATALOG)[number]['key']

/** Facilities people can filter nearby mosques by; matched through the same keys used for translation. */
export const FACILITY_FILTERS = [
  { id: 'women', label: 'facility.womenSection', icon: 'Women section', keys: ['facility.womenSection', 'facility.womenPrayer'] },
  { id: 'parking2', label: 'facility.parking2', icon: 'Two-wheeler parking', keys: ['facility.parking2'] },
  { id: 'parking4', label: 'facility.parking4', icon: 'Four-wheeler parking', keys: ['facility.parking4'] },
  { id: 'chairs', label: 'facility.chairs', icon: 'Chairs available', keys: ['facility.chairs'] },
  { id: 'drinkingWater', label: 'facility.drinkingWater', icon: 'Drinking water', keys: ['facility.drinkingWater'] },
  { id: 'wudu', label: 'facility.wuduArea', icon: 'Wudu Area', keys: ['facility.wuduArea', 'facility.wazu'] },
  { id: 'wheelchair', label: 'facility.wheelchair', icon: 'Wheelchair access', keys: ['facility.wheelchair'] },
  { id: 'washroom', label: 'facility.washroom', icon: 'Washroom', keys: ['facility.washroom'] },
] as const satisfies readonly { id: string; label: TranslationKey; icon: string; keys: readonly TranslationKey[] }[]

export type FacilityFilterId = (typeof FACILITY_FILTERS)[number]['id']

/** Keeps mosques that list every selected facility. */
export function filterMosquesByFacilities<T extends { facilities: string[] }>(mosques: T[], ids: readonly FacilityFilterId[]): T[] {
  if (!ids.length) return mosques
  const wanted = FACILITY_FILTERS.filter((f) => ids.includes(f.id))
  return mosques.filter((m) => {
    const have = new Set(
      (Array.isArray(m.facilities) ? m.facilities : []).map((name) => facilityTranslationKey(String(name))).filter(Boolean),
    )
    return wanted.every((f) => f.keys.some((key) => have.has(key)))
  })
}

function normalizeFacility(value: string) {
  return value.toLowerCase().trim()
}

export function hasFacility(facilities: string[], aliases: readonly string[]) {
  const set = new Set(facilities.map(normalizeFacility))
  return aliases.some((alias) => set.has(normalizeFacility(alias)))
}

/** WiFi and Library are no longer offered. Mosques saved with them earlier just don't show them. */
export function isRetiredFacility(name: string): boolean {
  const key = facilityTranslationKey(String(name))
  return key === 'facility.wifi' || key === 'facility.library'
}

const CARD_FACILITIES = [
  { name: 'Wudu Area', keys: ['facility.wuduArea', 'facility.wazu'] },
  { name: 'Washroom', keys: ['facility.washroom'] },
  { name: 'Women section', keys: ['facility.womenSection', 'facility.womenPrayer'] },
  { name: 'Two-wheeler parking', keys: ['facility.parking2'] },
  { name: 'Four-wheeler parking', keys: ['facility.parking4'] },
  { name: 'Drinking water', keys: ['facility.drinkingWater'] },
  { name: 'Chairs available', keys: ['facility.chairs'] },
  { name: 'Wheelchair access', keys: ['facility.wheelchair'] },
  { name: 'AC', keys: ['facility.ac'] },
] as const satisfies readonly { name: string; keys: readonly TranslationKey[] }[]

/**
 * Every facility for a mosque card, the available ones first. Empty when the mosque has listed none:
 * then nothing is known, so nothing may be shown as missing.
 */
export function cardFacilities(facilities: readonly string[] | undefined): { name: string; available: boolean }[] {
  const listed = (Array.isArray(facilities) ? facilities : []).filter(
    (name) => typeof name === 'string' && name.trim() && !isRetiredFacility(name),
  )
  if (!listed.length) return []
  const have = new Set(listed.map((name) => facilityTranslationKey(name)).filter(Boolean))
  const standard = new Set<TranslationKey>(CARD_FACILITIES.flatMap((f) => [...f.keys]))
  const has = (f: (typeof CARD_FACILITIES)[number]) => f.keys.some((key) => have.has(key))
  // Plain "Parking" doesn't say for which vehicles, so neither kind may be shown as missing.
  const anyParking = have.has('facility.parking')
  const extras = listed.filter((name, index) => {
    const key = facilityTranslationKey(name)
    return !(key && standard.has(key)) && listed.indexOf(name) === index
  })
  return [
    ...CARD_FACILITIES.filter(has).map((f) => ({ name: f.name, available: true })),
    ...extras.map((name) => ({ name, available: true })),
    ...CARD_FACILITIES.filter((f) => !has(f) && !(anyParking && f.name.endsWith('parking'))).map((f) => ({
      name: f.name,
      available: false,
    })),
  ]
}

export function renderFacilityIcon(
  canonical: string,
  size: number,
  color: string,
): ReactNode {
  const meta = FACILITY_ICONS[canonical]
  if (!meta) {
    return <Ionicons name="checkmark-circle-outline" size={size} color={color} />
  }
  if (meta.lib === 'mci') {
    return <MaterialCommunityIcons name={meta.name as never} size={size} color={color} />
  }
  return <Ionicons name={meta.name as never} size={size} color={color} />
}
