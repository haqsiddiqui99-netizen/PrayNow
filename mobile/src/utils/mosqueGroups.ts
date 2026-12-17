import type { Mosque } from '@/src/types'

/** No record carries a state, so each known city is mapped here. A city in no row shows under "Other". */
const CITY_STATE: Record<string, string> = {
  mumbai: 'Maharashtra',
  'navi mumbai': 'Maharashtra',
  thane: 'Maharashtra',
  pune: 'Maharashtra',
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  kanpur: 'Uttar Pradesh',
  lucknow: 'Uttar Pradesh',
  hyderabad: 'Telangana',
  bengaluru: 'Karnataka',
  bangalore: 'Karnataka',
  chennai: 'Tamil Nadu',
  kolkata: 'West Bengal',
  ahmedabad: 'Gujarat',
  patna: 'Bihar',
}

export const UNKNOWN_STATE = 'Other'
const DEFAULT_COUNTRY = 'India'

export interface MosqueCityGroup {
  city: string
  mosques: Mosque[]
}
export interface MosqueStateGroup {
  state: string
  count: number
  cities: MosqueCityGroup[]
}
export interface MosqueCountryGroup {
  country: string
  count: number
  states: MosqueStateGroup[]
}

/** Country of a mosque: its own `country` field when the API sends one, otherwise India. */
export function countryOf(mosque: Mosque): string {
  const own = (mosque as Mosque & { country?: string }).country
  return own?.trim() || DEFAULT_COUNTRY
}

export function stateOf(city: string): string {
  return CITY_STATE[city.trim().toLowerCase()] ?? UNKNOWN_STATE
}

/** First 6-digit PIN code found in the address, or ''. */
export function pinOf(mosque: Mosque): string {
  return /\b\d{6}\b/.exec(mosque.address ?? '')?.[0] ?? ''
}

export function mosqueSearchText(mosque: Mosque): string {
  const city = mosque.city || ''
  return [
    mosque.name,
    mosque.nameHi,
    mosque.nameUr,
    mosque.nameAr,
    mosque.area,
    mosque.address,
    city,
    stateOf(city),
    countryOf(mosque),
    pinOf(mosque),
    mosque.phone,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

const byName = (a: Mosque, b: Mosque) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

export function groupMosques(mosques: Mosque[]): MosqueCountryGroup[] {
  const tree = new Map<string, Map<string, Mosque[]>>()
  for (const m of mosques) {
    const city = (m.city || '').trim() || 'Unknown city'
    const state = stateOf(city)
    if (!tree.has(state)) tree.set(state, new Map())
    const cities = tree.get(state)!
    if (!cities.has(city)) cities.set(city, [])
    cities.get(city)!.push(m)
  }
  const states: MosqueStateGroup[] = [...tree.entries()]
    .map(([state, cities]) => {
      const cityList = [...cities.entries()]
        .map(([city, list]) => ({ city, mosques: [...list].sort(byName) }))
        .sort((a, b) => a.city.localeCompare(b.city))
      return { state, cities: cityList, count: cityList.reduce((n, c) => n + c.mosques.length, 0) }
    })
    .sort((a, b) => {
      if (a.state === UNKNOWN_STATE) return 1
      if (b.state === UNKNOWN_STATE) return -1
      return a.state.localeCompare(b.state)
    })
  return [{ country: DEFAULT_COUNTRY, count: mosques.length, states }]
}
