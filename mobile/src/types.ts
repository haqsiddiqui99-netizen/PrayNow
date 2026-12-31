export type PrayerName = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha'

export type ArrivalStatus = 'early' | 'on-time' | 'late'

export type TravelMode = 'walking' | 'driving' | 'transit'

export interface MosquePrayerSlot {
  start: string
  azan: string
  jamat: string
  end: string
}

export interface PersonContact {
  name: string
  mobile: string
  photo: string
  /** Committee members only: a COMMITTEE_ROLES key (or free text). */
  role?: string
  age?: number | null
  gender?: 'male' | 'female' | ''
  /** Position in the combined member list, 1 = first. */
  order?: number | null
}

export interface JumaSession {
  azan: string
  khutba: string
  namaz: string
}

export interface JumaTimings {
  khutba: string
  namaz: string
  /** Optional shared / first-session azan (also stored on sessions[0].azan). */
  azan?: string
  /** Extra / all Juma sittings. If omitted, use khutba+namaz as the only session. */
  sessions?: JumaSession[]
}

export interface NightTimings {
  tahajjud: { start: string; end: string }
  sehri: { start: string; end: string }
  /** Fixed iftar clock. Empty when the mosque has not published one. */
  iftar?: string
}

/** Ramadan night prayer after Isha. Each mosque finishes on its own schedule. */
export interface TaraweehSettings {
  enabled: boolean
  startTime: string
  nights: number
  rakahs: number
  night: number
}

export type BroadcastPrayer = PrayerName | 'Taraweeh'

export type MosqueTimings = Record<PrayerName, MosquePrayerSlot>

export type VenueType = 'mosque' | 'juma_only' | 'taraweeh_only' | 'musalla'

export interface Mosque {
  /** Only in the signed-in admin's own list: what they may do at this mosque. */
  myAccess?: import('@/src/utils/adminAccess').MosqueAccess
  /** Missing means a regular mosque. */
  venueType?: VenueType
  id: string
  name: string
  nameHi?: string
  nameUr?: string
  nameAr?: string
  address: string
  addressHi?: string
  addressUr?: string
  addressAr?: string
  area: string
  /** Km by road, the shortest way: on foot when that is a walk, else by car. `distanceBy` says which. */
  distance: number
  distanceBy?: 'walking' | 'driving'
  /** True until the server has worked out the road: then it is the straight line and a bit more. */
  distanceIsEstimate?: boolean
  walkKm?: number
  driveKm?: number
  rating: number
  reviewCount: number
  phone: string
  travelMinutes: number
  arrivalStatus: ArrivalStatus
  arrivalMessage: string
  facilities: string[]
  /** Full feature list for the mosque admin, including ones switched off. */
  featureOptions?: string[]
  imam: string
  imamDetails: PersonContact
  /** Multiple imams when provided by API; legacy single imam uses imamDetails. */
  imams?: PersonContact[]
  moazzinDetails: PersonContact
  /** Multiple mo'azzins when provided by API. */
  moazzins?: PersonContact[]
  /** Committee members: chairman, secretary, treasurer and so on. */
  committee?: PersonContact[]
  jumaTimings: JumaTimings
  sermonLanguage: string
  events: string[]
  photos: string[]
  lat: number
  lng: number
  sect: string
  city: string
  capacity: number
  timings: MosqueTimings
  nightTimings: NightTimings
  /** Maghrib azan is sunset plus this many minutes. Null when the mosque prints a clock instead. */
  maghribOffsetMinutes?: number | null
  /** When someone at the mosque last confirmed or changed the times. Null when never. */
  timesCheckedAt?: string | null
  /** The times came from a visitor and nobody at the mosque confirmed them yet. Missing on older servers. */
  timesFromVisitor?: boolean
  /** When the app began to ask this mosque. Missing on older servers. */
  timesWatchedFrom?: string | null
  /** Whether someone looks after its page. Missing on older servers. */
  hasAdmin?: boolean
  /** False when the app owner has hidden it. Only owner lists carry such mosques. */
  isActive?: boolean
  /** Today's Maghrib worked out from sunset, sent only when the mosque follows sunset. */
  maghribToday?: { azan: string; jamat: string }
  taraweeh?: TaraweehSettings
}
