import { getApiBaseUrl } from '@/src/config/api'
import type { ApiCitySettingsResponse } from '@/src/config/cityPrayerConfig'
import type { BroadcastPrayer, Mosque, MosqueTimings, NightTimings, PrayerName, TaraweehSettings } from '@/src/types'
import type { Permission } from '@/src/utils/adminAccess'
import { getStoredToken, type AppUser } from '@/src/services/authStorage'

export type { AppUser }

const FETCH_TIMEOUT_MS = 20000

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`Server timed out. Check that the API is running at ${getApiBaseUrl()}`)
    }
    if (error instanceof TypeError) {
      throw new Error(
        `Cannot reach server at ${getApiBaseUrl()}. Start the API (cd server && npm start) and use the same Wi-Fi on your phone.`,
      )
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function authHeaders(json = true): Promise<Record<string, string>> {
  const token = await getStoredToken()
  const headers: Record<string, string> = {}
  if (json) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

/** A signed-in JSON call to `/api` + path. Throws the server's message when it fails. */
export async function apiRequest<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api${path}`, {
    method,
    headers: await authHeaders(body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Something went wrong. Please try again.')
  return (await res.json()) as T
}

/** What is saved of someone's own records; `version` is '' when nothing is. */
export type SavedRecords<T> = { version: string; savedAt: string | null; records: T | null }

/** Saves over the version `base`. When another one is saved by now, that one comes back as `other`. */
export async function putRecords<T>(base: string, records: T): Promise<{ saved: { version: string; savedAt: string } } | { other: SavedRecords<T> }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/records`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify({ base, records }),
  })
  if (res.status === 409) return { other: (await res.json()) as SavedRecords<T> }
  if (!res.ok) await parseError(res, 'Could not save your records')
  return { saved: (await res.json()) as { version: string; savedAt: string } }
}

const sessionExpiredListeners = new Set<() => void>()

/** Lets the auth layer sign the user out when the server stops accepting the saved token. */
export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener)
  return () => {
    sessionExpiredListeners.delete(listener)
  }
}

async function parseError(res: Response, fallback: string) {
  const err = (await res.json().catch(() => ({ error: fallback }))) as { error?: string }
  if (res.status === 401 && (err.error === 'Invalid token' || err.error === 'Unauthorized')) {
    sessionExpiredListeners.forEach((listener) => listener())
    throw new Error('Your session expired. Please sign in again.')
  }
  throw new Error(err.error || fallback)
}

export async function login(mobile: string, password: string): Promise<{ token: string; user: AppUser }> {
  // Prefer last 10 digits so +91 / leading country code still matches seed mobiles
  const digits = mobile.replace(/\D/g, '')
  const cleanMobile = digits.length > 10 ? digits.slice(-10) : digits
  const cleanPassword = password.trim()
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobile: cleanMobile, password: cleanPassword }),
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Login failed' }))) as { error?: string }
    const base = err.error || 'Login failed'
    if (res.status === 401) {
      throw new Error(`${base} (API: ${getApiBaseUrl()})`)
    }
    throw new Error(base)
  }
  return (await res.json()) as { token: string; user: AppUser }
}

export async function deleteAccount(password: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me`, {
    method: 'DELETE',
    headers: await authHeaders(),
    body: JSON.stringify({ password }),
  })
  if (!res.ok) await parseError(res, 'Could not delete the account')
}

export async function changeMyPassword(currentPassword: string, newPassword: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/password`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ currentPassword, newPassword }),
  })
  if (!res.ok) await parseError(res, 'Could not change the password')
}

export async function register(
  name: string,
  mobile: string,
  password: string,
): Promise<{ token: string; user: AppUser }> {
  const cleanMobile = mobile.replace(/\D/g, '')
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim(), mobile: cleanMobile, password }),
  })
  if (!res.ok) await parseError(res, 'Registration failed')
  return (await res.json()) as { token: string; user: AppUser }
}

export async function fetchSupportedCities(): Promise<
  Array<{
    id: string
    name: string
    country: string
    mosqueCount: number
    lat?: number | null
    lng?: number | null
    aliases?: string[]
    pinCodes?: string[]
    pinPrefixes?: string[]
  }>
> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/cities`)
  if (!res.ok) throw new Error(`API ${res.status}`)
  return (await res.json()) as Array<{
    id: string
    name: string
    country: string
    mosqueCount: number
    lat?: number | null
    lng?: number | null
    aliases?: string[]
    pinCodes?: string[]
    pinPrefixes?: string[]
  }>
}

/** Local calendar day as YYYY-MM-DD (device timezone — not UTC). */
export function localDateYmd(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export async function fetchCitySettings(city?: string, dateYmd?: string): Promise<ApiCitySettingsResponse> {
  const params = new URLSearchParams()
  if (city?.trim()) params.set('city', city.trim())
  params.set('date', dateYmd || localDateYmd())
  const qs = params.toString()
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/city/settings${qs ? `?${qs}` : ''}`)
  if (!res.ok) throw new Error(`API ${res.status}`)
  return (await res.json()) as ApiCitySettingsResponse
}

export type CityPrayerDay = {
  date: string
  /** When sehri ends, e.g. "5:19 AM". */
  sehriEnd: string
  schedule: { name: PrayerName; start: string; end: string }[]
}

type ApiCityDaysResponse = {
  days?: { date: string; nightTimings?: { sehri?: { end?: string } }; schedule?: { prayer_name: string; start_time: string; end_time: string }[] }[]
}

/** Per-day prayer windows for a date range (YYYY-MM-DD, inclusive). */
export async function fetchCityDays(city: string, from: string, to: string): Promise<CityPrayerDay[]> {
  const params = new URLSearchParams({ city, from, to })
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/city/days?${params.toString()}`)
  if (!res.ok) throw new Error(`API ${res.status}`)
  const json = (await res.json()) as ApiCityDaysResponse
  return (json.days ?? []).map((day) => ({
    date: day.date,
    sehriEnd: day.nightTimings?.sehri?.end ?? '',
    schedule: (day.schedule ?? []).map((slot) => ({
      name: slot.prayer_name as PrayerName,
      start: slot.start_time,
      end: slot.end_time,
    })),
  }))
}

export async function fetchMosques(): Promise<Mosque[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/mosques`)
  if (!res.ok) throw new Error(`API ${res.status}`)
  return (await res.json()) as Mosque[]
}

/** Metres on foot and by car, by mosque id; null where the map knows no way. */
export type RoadDistances = Record<string, [number | null, number | null]>

/** Sent without the account, so the place can't be tied to a person. */
export async function fetchRoadDistances(lat: number, lng: number): Promise<{ ready: boolean; distances: RoadDistances }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/road-distances`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lng }),
  })
  if (!res.ok) throw new Error(`API ${res.status}`)
  return (await res.json()) as { ready: boolean; distances: RoadDistances }
}

export interface LiveAzanSession {
  sessionId: string
  /** Missing from an older server, which only has azans. */
  kind?: 'azan' | 'announcement'
  mosqueId: string
  mosqueName: string
  area: string
  prayerName: string | null
  channel: string
  listeners: number
  startedAt: string
}

/** Mosques currently broadcasting azan live. Returns [] when offline/unavailable. */
/** The last live azan a mosque gave, and when it stopped. */
export type EndedAzan = { mosqueId: string; prayer: string; endedAt: string }

export async function fetchLiveAzanSessions(): Promise<LiveAzanSession[]> {
  return (await fetchLiveAzanList())?.sessions ?? []
}

/**
 * The live azans, or null when the server can't be reached. With `known` (the key of the list the app
 * has), the server answers as soon as an azan starts or ends, or after about 12 seconds.
 * An older server sends no key and answers at once.
 */
export async function fetchLiveAzanList(known = ''): Promise<{ sessions: LiveAzanSession[]; key: string; ended?: EndedAzan[] } | null> {
  try {
    const query = known ? `?known=${encodeURIComponent(known)}` : ''
    const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/live-azan/sessions${query}`, undefined, known ? 25000 : undefined)
    if (!res.ok) return null
    const data = (await res.json()) as { sessions?: LiveAzanSession[]; key?: string; ended?: EndedAzan[] }
    return { sessions: data.sessions ?? [], key: data.key ?? '', ended: data.ended ?? [] }
  } catch {
    return null
  }
}

export type AgoraCredentials = {
  configured: boolean
  appId: string | null
  channel: string
  uid: number
  role: 'publisher' | 'subscriber'
  token: string | null
  expiresIn?: number
}

/** Listener token for a mosque that is broadcasting live right now. */
export async function fetchAzanListenToken(mosqueId: string): Promise<{
  sessionId: string
  kind?: 'azan' | 'announcement'
  startedAt?: string
  startedSecondsAgo?: number
  channel: string
  agora: AgoraCredentials
}> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/mosques/${mosqueId}/azan/listen`)
  if (!res.ok) await parseError(res, 'Mosque is not live')
  return (await res.json()) as Awaited<ReturnType<typeof fetchAzanListenToken>>
}

export async function fetchLiveAzanStatus(): Promise<{ agoraConfigured: boolean; liveCount: number }> {
  try {
    const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/live-azan`)
    if (!res.ok) return { agoraConfigured: false, liveCount: 0 }
    const data = (await res.json()) as { agoraConfigured?: boolean; liveCount?: number }
    return {
      agoraConfigured: Boolean(data.agoraConfigured),
      liveCount: data.liveCount ?? 0,
    }
  } catch {
    return { agoraConfigured: false, liveCount: 0 }
  }
}

export async function isApiAvailable(): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/health`)
    if (!res.ok) return false
    const data = (await res.json()) as { ok?: boolean }
    return data.ok === true
  } catch {
    return false
  }
}

// --- Authenticated manager / admin APIs (mobile) ---

export async function fetchManagerMosques(): Promise<Mosque[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load your mosques')
  return (await res.json()) as Mosque[]
}

export async function updateManagerMosqueTimings(
  mosqueId: string,
  body: {
    timings?: MosqueTimings
    /** Minutes after sunset for Maghrib azan. Null goes back to the saved clock time. */
    maghribOffsetMinutes?: number | null
    nightTimings?: NightTimings
    jumaTimings?: {
      azan?: string
      khutba: string
      namaz: string
      sessions?: { azan?: string; khutba: string; namaz: string }[]
    }
  },
): Promise<Mosque> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/timings`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to save timings')
  return (await res.json()) as Mosque
}

export async function joinLiveAzan(mosqueId: string): Promise<string | null> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/mosques/${mosqueId}/azan/join`, {
    method: 'POST',
    headers: await authHeaders().catch(() => ({})),
  })
  if (!res.ok) await parseError(res, 'Could not join live azan')
  const body = (await res.json().catch(() => ({}))) as { listenId?: string | null }
  return body.listenId ?? null
}

export async function leaveLiveAzan(mosqueId: string, listenId?: string | null): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/mosques/${mosqueId}/azan/leave`, {
    method: 'POST',
    headers: await authHeaders().catch(() => ({})),
    body: JSON.stringify({ listenId: listenId || undefined }),
  })
  if (!res.ok) await parseError(res, 'Could not leave live azan')
}

export async function updateMosqueTaraweeh(mosqueId: string, body: TaraweehSettings): Promise<Mosque> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/taraweeh`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to save Taraweeh')
  return (await res.json()) as Mosque
}

/** An azan given, or an alert sent, for one prayer in the last hours. */
export type DoneAzan = { prayer: string; at: string; name: string; mine: boolean }

/** The server refused because this prayer's azan was already given; starting again needs `again`. */
export class AzanGivenError extends Error {
  given: DoneAzan
  constructor(given: DoneAzan) {
    super('This azan was already given.')
    this.given = given
  }
}

export const fetchAzanDone = (mosqueId: string) =>
  apiRequest<{ given: DoneAzan[]; alerted: DoneAzan[] }>('GET', `/manager/mosques/${mosqueId}/azan/done`)

export async function startMosqueAzan(mosqueId: string, prayerName?: BroadcastPrayer, again = false) {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/azan/start`, {
    method: 'POST',
    headers: await authHeaders(),
    // heartbeat: this app reports every few seconds, so the server may end the azan when it goes silent.
    body: JSON.stringify({ prayerName, heartbeat: true, askAgain: !again }),
  })
  if (res.status === 409) {
    const { given } = (await res.clone().json().catch(() => ({}))) as { given?: DoneAzan }
    if (given) throw new AzanGivenError(given)
  }
  if (!res.ok) await parseError(res, 'Failed to start azan')
  return (await res.json()) as {
    session: { id: string; channel: string; status: string }
    agora: import('@/src/services/agoraClient').AgoraCredentials
  }
}

/** "Still broadcasting." Returns false when the server says this azan is over, e.g. stopped from another device. */
export async function beatMosqueAzan(mosqueId: string, sessionId: string): Promise<boolean> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/azan/heartbeat`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ sessionId }),
  })
  if (!res.ok) return true
  const data = (await res.json()) as { live?: boolean }
  return data.live !== false
}

/** What is live at a mosque and who started it. Only that mosque's admins can ask. */
export type OnAir = { kind: string; prayerName: string | null; name: string; mine: boolean }

export const fetchOnAir = async (mosqueId: string) =>
  (await apiRequest<{ onAir: OnAir | null }>('GET', `/manager/mosques/${mosqueId}/on-air`)).onAir

/** Ends this person's own broadcast. `force` lets the app owner end someone else's. */
export async function stopMosqueAzan(mosqueId: string, force = false) {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/azan/stop`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ force }),
  })
  if (!res.ok) await parseError(res, 'Failed to stop azan')
  return (await res.json()) as { ended: boolean; session: unknown; onAir?: OnAir }
}

export type LastAzanRecording = {
  prayerName: string | null
  recordedAt: string
  url: string
}

/** The mosque's saved azan, or null when none has been recorded yet. */
export async function fetchLastAzan(mosqueId: string): Promise<LastAzanRecording | null> {
  try {
    const res = await fetchWithTimeout(
      `${getApiBaseUrl()}/api/mosques/${encodeURIComponent(mosqueId)}/azan/latest`,
    )
    if (!res.ok) return null
    const data = (await res.json()) as { prayerName?: string | null; recordedAt?: string; url?: string }
    if (!data.url) return null
    const url = data.url.startsWith('http') ? data.url : `${getApiBaseUrl()}${data.url}`
    return { prayerName: data.prayerName ?? null, recordedAt: data.recordedAt || '', url }
  } catch {
    return null
  }
}

/** Each mosque's last saved azan, for many mosques in one request. Mosques without one are left out. */
export async function fetchLastAzans(mosqueIds: string[]): Promise<Record<string, LastAzanRecording>> {
  const ids = [...new Set(mosqueIds.filter(Boolean))].slice(0, 200)
  if (!ids.length) return {}
  try {
    const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/azan/recordings?ids=${ids.map(encodeURIComponent).join(',')}`)
    if (!res.ok) return {}
    const data = (await res.json()) as {
      recordings?: { mosqueId: string; prayerName?: string | null; recordedAt?: string; url?: string }[]
    }
    const out: Record<string, LastAzanRecording> = {}
    for (const rec of data.recordings ?? []) {
      if (!rec.url || !rec.mosqueId) continue
      out[rec.mosqueId] = {
        prayerName: rec.prayerName ?? null,
        recordedAt: rec.recordedAt || '',
        url: rec.url.startsWith('http') ? rec.url : `${getApiBaseUrl()}${rec.url}`,
      }
    }
    return out
  } catch {
    return {}
  }
}

/** Upload the file captured on the broadcasting phone. Replaces that mosque's previous azan. */
export async function uploadMosqueAzanRecording(
  mosqueId: string,
  body: { audioBase64: string; mime: string; prayerName?: string },
): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/azan/recording`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to save the azan recording')
}

export interface AdminUserRow {
  id: string
  email: string
  full_name: string
  mobile?: string | null
  role: string
  is_active: boolean
  assignments: Array<{
    mosque_id: string
    mosque_name: string
    area?: string | null
    city?: string | null
    address?: string | null
    role_at_mosque?: string | null
    /** Missing on older servers, where every admin has full access. */
    permissions?: Permission[]
    is_main?: boolean
    donations_asked_at?: string | null
    /** The id the rest of the app uses for this mosque. */
    public_mosque_id?: string
  }>
}

export async function fetchAdminUsers(): Promise<AdminUserRow[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/users`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load users')
  return (await res.json()) as AdminUserRow[]
}

export type NewMosqueAdmin = { fullName: string; mobile: string; password: string; role: string; permissions?: Permission[]; isMain?: boolean }

/** A problem with one admin row: which row, and which field of it. */
export class AdminRowError extends Error {
  constructor(
    message: string,
    readonly index: number,
    readonly field: 'name' | 'mobile' | 'role' | 'password',
  ) {
    super(message)
  }
}

/** Creates all the admins or, if any row has a problem, none of them. */
export async function createMosqueAdmins(mosqueIds: string[], admins: NewMosqueAdmin[]): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosque-admins`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ mosqueIds, admins }),
  })
  if (res.ok) return
  const body = (await res.clone().json().catch(() => ({}))) as Partial<AdminRowError> & { error?: string }
  if (body.error && typeof body.index === 'number' && body.field) throw new AdminRowError(body.error, body.index, body.field)
  await parseError(res, 'Failed to create mosque admin')
}

/** Gives someone a new password; their old one stops working. */
export async function setUserPassword(userId: string, password: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/users/${userId}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify({ password }),
  })
  if (!res.ok) await parseError(res, 'Could not set the new password')
}

/** App owner: someone's role, switches and main admin at one mosque, or "not now" to a request for Donations. */
export const setMosqueAdminAccess = (
  mosqueId: string,
  userId: string,
  body: { role?: string; permissions?: Permission[]; isMain?: boolean; declineDonations?: true },
) => apiRequest<{ ok: true }>('PATCH', `/admin/mosques/${mosqueId}/assign/${userId}`, body)

export async function assignMosqueToUser(mosqueId: string, userId: string) {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosques/${mosqueId}/assign`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ userId }),
  })
  if (!res.ok) await parseError(res, 'Failed to assign mosque')
  return (await res.json()) as { ok: boolean }
}

export async function createAdminMosque(body: Record<string, unknown>): Promise<Mosque> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosques`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to create mosque')
  return (await res.json()) as Mosque
}

/** Mosque admin updates the one mosque the app admin assigned to them. */
/** `pendingReview` lists name, address, phone or location edits that now wait for the app owner. */
export async function updateAssignedMosque(
  mosqueId: string,
  body: Record<string, unknown>,
): Promise<Mosque & { pendingReview?: string[] }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to update mosque')
  return (await res.json()) as Mosque & { pendingReview?: string[] }
}

export async function updateAdminMosque(mosqueId: string, body: Record<string, unknown>): Promise<Mosque> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosques/${mosqueId}`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to update mosque')
  return (await res.json()) as Mosque
}

export async function fetchAdminCitySettings() {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/city/settings`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load city settings')
  return (await res.json()) as {
    settings: Record<string, string | number> | null
    schedule: Array<{ prayer_name: string; start_time: string; end_time: string }>
  }
}

export async function updateAdminCitySettings(body: object) {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/city/settings`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to save city settings')
  return (await res.json()) as { ok: boolean }
}

export async function fetchAdminCityDays(year = new Date().getFullYear()) {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/city/days?year=${year}`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load city days')
  return (await res.json()) as {
    city: string
    year: number
    count: number
    yearDaysLoaded: number
    csvHeader: string
    days: Array<{ date: string }>
  }
}

export async function importAdminCityDaysCsv(csv: string, city?: string) {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/city/days/import-csv`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ csv, city }),
  })
  if (!res.ok) await parseError(res, 'CSV import failed')
  return (await res.json()) as { ok: boolean; upserted: number; yearDaysLoaded: number; city: string }
}

export async function generateAdminCityYear(
  year = new Date().getFullYear(),
  city?: string,
  source: 'aladhan' | 'defaults' = 'aladhan',
) {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/city/days/generate-year`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ year, city, source }),
  })
  if (!res.ok) await parseError(res, 'Failed to generate year')
  return (await res.json()) as {
    ok: boolean
    upserted: number
    city: string
    year: number
    source?: string
    method?: number
  }
}

// --- User mosque notifications ---

export type JamaatLead = 0 | 5 | 10 | 15 | 30

export type MosqueReminderPrefs = {
  /** Ring before jamaat; `lead` is the minutes before. */
  jamaat: boolean
  lead: JamaatLead
  /** Ring at the mosque's azan time. */
  azan: boolean
  /** Ring when it is time to set off; `travel` is the trip in minutes, measured when saved. */
  leave: boolean
  travel: number
  /** Ring before Taraweeh on Ramadan nights, for mosques that hold it. */
  taraweeh: boolean
  prayers: PrayerName[]
}

export type ReminderMosque = {
  name: string
  timings: Mosque['timings']
  jumaTimings?: Mosque['jumaTimings']
  taraweeh?: Mosque['taraweeh']
  venueType?: Mosque['venueType']
}

export type MosqueSubscription = {
  mosqueId: string
  reminders: MosqueReminderPrefs
  /** Present only when a reminder is on, so the device can schedule it. */
  mosque: ReminderMosque | null
}

export async function fetchMySubscriptions(): Promise<MosqueSubscription[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/subscriptions`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load subscriptions')
  const data = (await res.json()) as { mosqueIds?: string[]; subscriptions?: MosqueSubscription[] }
  if (data.subscriptions) return data.subscriptions
  return (data.mosqueIds ?? []).map((mosqueId) => ({
    mosqueId,
    reminders: { jamaat: false, lead: 10, azan: false, leave: false, travel: 0, taraweeh: false, prayers: [] },
    mosque: null,
  }))
}

export async function saveMosqueReminders(
  mosqueId: string,
  prefs: MosqueReminderPrefs,
): Promise<MosqueSubscription> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/subscriptions/${mosqueId}/reminders`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify(prefs),
  })
  if (!res.ok) await parseError(res, 'Failed to save reminders')
  const data = (await res.json()) as { reminders: MosqueReminderPrefs; mosque: ReminderMosque | null }
  return { mosqueId, reminders: data.reminders, mosque: data.mosque }
}

export async function subscribeMosque(mosqueId: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/subscriptions/${mosqueId}`, {
    method: 'POST',
    headers: await authHeaders(),
  })
  if (!res.ok) await parseError(res, 'Failed to enable notifications')
}

export async function unsubscribeMosque(mosqueId: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/subscriptions/${mosqueId}`, {
    method: 'DELETE',
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to disable notifications')
}

export async function registerPushToken(token: string, platform = 'unknown'): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/push-token`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ token, platform }),
  })
  if (!res.ok) await parseError(res, 'Failed to register push token')
}

export type AppNotification = {
  id: string
  type: 'timings' | 'announcement' | 'azan_alert' | 'facilities' | 'correction' | 'janaza' | 'request' | 'donation' | 'receipt' | 'pay_details' | 'need' | 'live_announcement' | 'password_reset' | 'itikaf' | 'itikaf_request' | 'times_check' | 'app_problem' | 'class_place' | 'class_request' | 'nikah' | 'nikah_request' | 'azan_thanks' | 'mosque_week' | 'certificate' | 'iftar' | 'iftar_request' | 'imam_answer' | 'imam_request'
  title: string
  body: string
  mosqueId: string | null
  mosqueName: string
  voiceNotePath?: string | null
  /** Only for a live announcement, which goes away at `expiresAt`. */
  announcement?: { sessionId: string; live: boolean; expiresAt: string; saved: boolean } | null
  /** The janaza, need or event it is about. Missing on older notifications and servers. */
  refId?: string | null
  /** All its details, also after the prayer. */
  janaza?: MosqueJanaza | null
  read: boolean
  createdAt: string
}

export async function fetchMyNotifications(): Promise<{ notifications: AppNotification[]; unreadCount: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/notifications`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load notifications')
  return (await res.json()) as { notifications: AppNotification[]; unreadCount: number }
}

export async function markNotificationRead(id: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/notifications/${id}/read`, {
    method: 'POST',
    headers: await authHeaders(),
  })
  if (!res.ok) await parseError(res, 'Failed to mark read')
}

/** Removes it from this user's inbox only. */
export async function removeNotification(id: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/notifications/${id}`, {
    method: 'DELETE',
    headers: await authHeaders(),
  })
  if (!res.ok) await parseError(res, 'Failed to remove')
}

/** Removes all of this user's notifications up to `until`, the time of the newest one in the list. */
export async function clearNotifications(until: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/notifications/clear`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ until }),
  })
  if (!res.ok) await parseError(res, 'Failed to clear')
}

export async function markAllNotificationsRead(): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/notifications/read-all`, {
    method: 'POST',
    headers: await authHeaders(),
  })
  if (!res.ok) await parseError(res, 'Failed to mark all read')
}

/** `prayer` is the English name the server compares; `prayerName` is what followers read. */
export async function sendAzanAlert(mosqueId: string, prayer: BroadcastPrayer, prayerName: string): Promise<{ notified: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/azan/alert`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ prayer, prayerName }),
  })
  if (!res.ok) await parseError(res, 'Could not alert subscribers')
  return (await res.json()) as { notified: number }
}

export async function postMosqueAnnouncement(
  mosqueId: string,
  body: { title: string; body: string; audioBase64?: string; mime?: string },
): Promise<{ ok: boolean; notified: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/announcements`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to post announcement')
  return (await res.json()) as { ok: boolean; notified: number }
}

export type MosqueStats = {
  followers: number
  newThisWeek: number
  withReminders: number
  jamaat: number
  azan: number
  leave: number
  taraweeh: number
  prayers: Record<PrayerName, number>
}

export async function fetchMosqueStats(mosqueId: string): Promise<MosqueStats> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/stats`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load stats')
  return (await res.json()) as MosqueStats
}

// --- Mosque events (classes, talks, iftars) ---

export type MosqueEvent = {
  id: string
  mosqueId: string
  title: string
  details: string
  /** ISO time of the first (or only) session. */
  startsAt: string
  weekly: boolean
  /** Missing on events from servers older than repeat support. */
  repeats?: EventRepeat
}

export type EventRepeat = 'none' | 'week' | 'month' | 'year'

export async function fetchUpcomingMosqueEvents(): Promise<MosqueEvent[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/mosque-events`)
  if (!res.ok) await parseError(res, 'Failed to load events')
  const data = (await res.json()) as { events?: MosqueEvent[] }
  return Array.isArray(data.events) ? data.events : []
}

export async function createMosqueEvent(
  mosqueId: string,
  body: { title: string; details: string; startsAt: string; weekly: boolean; repeats: EventRepeat },
): Promise<{ event: MosqueEvent; notified: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/events`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to add event')
  return (await res.json()) as { event: MosqueEvent; notified: number }
}

// --- "I manage a mosque" requests ---

export type RoleAtMosque = 'imam' | 'committee' | 'muezzin' | 'other'

export type AdminRequest = {
  id: string
  status: 'pending' | 'approved' | 'rejected'
  roleAtMosque: RoleAtMosque
  note: string
  reviewNote: string
  contactName: string
  contactMobile: string
  mosque: { id: string; name: string; address: string; city: string; phone: string }
  user: { id: string; name: string; mobile: string; role: string }
  createdAt: string
  reviewedAt: string | null
}

/** `token` and `user` come back only once the owner's approval changed the caller's role. */
export async function fetchMyAdminRequest(): Promise<{ request: AdminRequest | null; token?: string; user?: AppUser }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/admin-request`, { headers: await authHeaders(false) })
  if (!res.ok) await parseError(res, 'Could not load your request')
  return (await res.json()) as { request: AdminRequest | null; token?: string; user?: AppUser }
}

export async function sendAdminRequest(body: {
  mosqueId: string
  roleAtMosque: RoleAtMosque
  note: string
  contactName: string
  contactMobile: string
}): Promise<AdminRequest> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/admin-request`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Could not send the request')
  return ((await res.json()) as { request: AdminRequest }).request
}

export async function fetchAdminRequests(status: AdminRequest['status'] | 'all' = 'pending'): Promise<AdminRequest[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/admin-requests?status=${status}`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Could not load requests')
  return ((await res.json()) as { requests?: AdminRequest[] }).requests ?? []
}

export async function reviewAdminRequest(id: string, decision: 'approve' | 'reject', reviewNote = ''): Promise<AdminRequest> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/admin-requests/${id}/${decision}`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ reviewNote }),
  })
  if (!res.ok) await parseError(res, 'Could not save the decision')
  return ((await res.json()) as { request: AdminRequest }).request
}

export async function removeMosqueAdmin(mosqueId: string, userId: string, reason = ''): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosques/${mosqueId}/assign/${userId}`, {
    method: 'DELETE',
    headers: await authHeaders(),
    body: JSON.stringify({ reason }),
  })
  if (!res.ok) await parseError(res, 'Could not remove the admin')
}

// --- Mosque admins: step down, or move the login to a new mobile number ---

export type AdminChange = {
  id: string
  kind: 'step_down' | 'change_mobile'
  status: 'pending' | 'approved' | 'rejected'
  oldMobile: string
  newMobile: string
  note: string
  reviewNote: string
  mosque: { id: string; name: string } | null
  user: { id: string; name: string; mobile: string; role: string }
  createdAt: string
  reviewedAt: string | null
}

/** `signOut` means the login number moved since this session started; `token`/`user` mean the role changed. */
export async function fetchMyAdminChanges(): Promise<{ changes: AdminChange[]; signOut?: boolean; token?: string; user?: AppUser }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/admin-changes`, { headers: await authHeaders(false) })
  if (!res.ok) await parseError(res, 'Could not load your requests')
  return (await res.json()) as { changes: AdminChange[]; signOut?: boolean; token?: string; user?: AppUser }
}

export async function sendAdminChange(body: {
  kind: AdminChange['kind']
  mosqueId?: string
  newMobile?: string
  note?: string
}): Promise<AdminChange[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/admin-changes`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Could not send the request')
  return ((await res.json()) as { changes: AdminChange[] }).changes
}

export async function fetchAdminChanges(status: AdminChange['status'] | 'all' = 'pending'): Promise<AdminChange[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/admin-changes?status=${status}`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Could not load requests')
  return ((await res.json()) as { changes?: AdminChange[] }).changes ?? []
}

export async function reviewAdminChange(id: string, decision: 'approve' | 'reject', reviewNote = ''): Promise<AdminChange> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/admin-changes/${id}/${decision}`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ reviewNote }),
  })
  if (!res.ok) await parseError(res, 'Could not save the decision')
  return ((await res.json()) as { change: AdminChange }).change
}

export async function updateMyName(name: string): Promise<{ token: string; user: AppUser }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/profile`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify({ name }),
  })
  if (!res.ok) await parseError(res, 'Could not save your name')
  return (await res.json()) as { token: string; user: AppUser }
}

export async function deleteMosqueEvent(mosqueId: string, eventId: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/events/${eventId}`, {
    method: 'DELETE',
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to remove event')
}

// --- "Add this mosque" requests from users ---

export type MosqueRequestStatus = 'pending' | 'needs_info' | 'approved' | 'rejected'

/** What the app admin can ask a sender to add. */
export type InfoTopic = 'timings' | 'photos' | 'location' | 'people' | 'other'
export const INFO_TOPICS: InfoTopic[] = ['timings', 'photos', 'location', 'people', 'other']

export type RequestMember = { role?: string; name: string; mobile: string }

export type MosqueRequestInput = {
  name: string
  address: string
  area: string
  city: string
  lat: number | null
  lng: number | null
  ownerName: string
  ownerMobile: string
  ownerEmail: string
  notes: string
  facilities: string[]
  timings: Record<'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha', { azan: string; jamat: string }>
  nightTimings: { sehriEnd: string; iftar: string }
  /** Minutes after sunset for Maghrib azan. Null when the mosque has not set one. */
  maghribOffsetMinutes: number | null
  /** One entry per Juma prayer. */
  jumaSessions?: { azan: string; khutba: string; namaz: string }[]
  pinCode?: string
  imams?: Array<{ name: string; mobile: string }>
  moazzins?: Array<{ name: string; mobile: string }>
  committee?: RequestMember[]
  /** Who ownerName and ownerMobile belong to: a role, or 'self' for the sender. */
  contactRole?: string
  /** Each entry is a `data:image/...;base64,` URL produced on the device. */
  photos: string[]
}

export type MosqueRequest = {
  id: string
  name: string
  address: string
  area: string
  city: string
  lat: number | null
  lng: number | null
  ownerName: string
  ownerMobile: string
  ownerEmail: string
  /** A role at the mosque, 'self' for the sender, '' in older requests. */
  pinCode?: string
  contactRole?: string
  imams?: RequestMember[]
  moazzins?: RequestMember[]
  committee?: RequestMember[]
  notes: string
  facilities: string[]
  timings?: Record<string, { azan?: string; jamat?: string }> | null
  nightTimings?: { sehriEnd?: string; iftar?: string } | null
  maghribOffsetMinutes?: number | null
  jumaSessions?: { azan?: string; khutba?: string; namaz?: string }[]
  status: MosqueRequestStatus
  /** Set once the app admin asks for more details. */
  infoRequest?: { topics: InfoTopic[]; note: string; askedAt: string | null; answeredAt: string | null } | null
  reviewNote: string
  reviewedAt: string | null
  createdMosqueId: string | null
  submittedByName: string
  submittedByMobile: string
  createdAt: string
  /** Server-relative paths; pass through `resolveApiUrl` before rendering. */
  photoUrls: string[]
}

/** Turns a server-relative path (such as a request photo) into a loadable URL. */
export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  return `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`
}

export async function submitMosqueRequest(
  body: MosqueRequestInput,
): Promise<{ id: string; status: MosqueRequestStatus }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/mosque-requests`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to submit request')
  return (await res.json()) as { id: string; status: MosqueRequestStatus }
}

export async function fetchMyMosqueRequests(): Promise<MosqueRequest[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/mosque-requests`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load your requests')
  const data = (await res.json()) as { requests?: MosqueRequest[] }
  return data.requests ?? []
}

export async function fetchAdminMosqueRequests(
  status: MosqueRequestStatus | 'all' = 'pending',
): Promise<MosqueRequest[]> {
  const res = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/admin/mosque-requests?status=${status}`,
    { headers: await authHeaders(false) },
  )
  if (!res.ok) await parseError(res, 'Failed to load mosque requests')
  const data = (await res.json()) as { requests?: MosqueRequest[] }
  return data.requests ?? []
}

/** keepPhotoIds: the request photos to keep on the mosque; the rest are deleted. Leave it out to keep all. */
export async function approveMosqueRequest(id: string, reviewNote = '', keepPhotoIds?: string[]): Promise<Mosque> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosque-requests/${id}/approve`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(keepPhotoIds ? { reviewNote, keepPhotoIds } : { reviewNote }),
  })
  if (!res.ok) await parseError(res, 'Failed to approve request')
  const data = (await res.json()) as { mosque: Mosque }
  return data.mosque
}

export async function askMosqueRequestDetails(id: string, topics: InfoTopic[], note: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosque-requests/${id}/ask`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ topics, note }),
  })
  if (!res.ok) await parseError(res, 'Failed to send the question')
}

/** The sender sends their request again with the details the app admin asked for. */
export async function resendMosqueRequest(id: string, body: MosqueRequestInput): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/me/mosque-requests/${id}`, {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to send the update')
}

export async function rejectMosqueRequest(id: string, reviewNote = ''): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/mosque-requests/${id}/reject`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ reviewNote }),
  })
  if (!res.ok) await parseError(res, 'Failed to reject request')
}

// --- Corrections reported by followers ---

export type CorrectionTopic = 'maslak' | 'jamaat' | 'juma' | 'address' | 'phone' | 'facilities' | 'other'
export type CorrectionStatus = 'pending' | 'fixed' | 'dismissed'

export type MosqueCorrection = {
  id: string
  mosqueId: string
  mosqueName: string
  topic: CorrectionTopic
  prayer: PrayerName | null
  suggestion: string
  note: string
  status: CorrectionStatus
  /** First name only. */
  reporterName: string
  createdAt: string
  resolvedAt: string | null
}

export async function submitCorrection(
  mosqueId: string,
  body: { topic: CorrectionTopic; prayer?: PrayerName | null; suggestion: string; note: string },
): Promise<MosqueCorrection> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/mosques/${mosqueId}/corrections`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to send the correction')
  return ((await res.json()) as { correction: MosqueCorrection }).correction
}

export async function fetchMosqueCorrections(
  mosqueId: string,
  status: CorrectionStatus | 'all' = 'pending',
): Promise<MosqueCorrection[]> {
  const res = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/corrections?status=${status}`,
    { headers: await authHeaders(false) },
  )
  if (!res.ok) await parseError(res, 'Failed to load corrections')
  return ((await res.json()) as { corrections?: MosqueCorrection[] }).corrections ?? []
}

/** App owner queue; `unmanaged` shows only mosques without an admin. */
export async function fetchAdminCorrections(
  scope: 'unmanaged' | 'all' = 'unmanaged',
  status: CorrectionStatus | 'all' = 'pending',
): Promise<MosqueCorrection[]> {
  const res = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/admin/corrections?scope=${scope}&status=${status}`,
    { headers: await authHeaders(false) },
  )
  if (!res.ok) await parseError(res, 'Failed to load corrections')
  return ((await res.json()) as { corrections?: MosqueCorrection[] }).corrections ?? []
}

// --- Feedback sent from Help ---

export type FeedbackTopic = 'problem' | 'suggestion' | 'time' | 'other'
export type FeedbackStatus = 'new' | 'done'

export type Feedback = {
  id: string
  topic: FeedbackTopic
  message: string
  contact: string
  city: string
  appVersion: string
  status: FeedbackStatus
  /** Empty for guests. */
  userName: string
  createdAt: string
}

/** Works signed in or as a guest. */
export async function submitFeedback(body: {
  topic: FeedbackTopic
  message: string
  contact: string
  city: string
  appVersion: string
}): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/feedback`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Could not send your message')
}

export async function fetchFeedback(status: FeedbackStatus | 'all' = 'new'): Promise<{ feedback: Feedback[]; newCount: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/feedback?status=${status}`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Could not load feedback')
  return (await res.json()) as { feedback: Feedback[]; newCount: number }
}

export async function setFeedbackStatus(id: string, status: FeedbackStatus): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/feedback/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify({ status }),
  })
  if (!res.ok) await parseError(res, 'Could not update the message')
}

// --- Mosque list as an Excel file (app owner) ---

export type SheetChange = {
  /** Row number in the Excel file. */
  row: number
  kind: 'changed' | 'new' | 'closed'
  name: string
  city: string
  fields: { key: string; label: string; old: string; new: string }[]
  token: string
}
export type SheetCheck = {
  changes: SheetChange[]
  problems: { row: number; name: string; messages: string[] }[]
  unchanged: number
  /** False for a file that does not remember the values it was made with. */
  hasOriginals: boolean
}
export type SheetSaved = {
  saved: number
  changed: number
  new: number
  closed: number
  /** Ticked rows that someone changed in the app after the check. */
  outdated: number
  problems: number
}
export type SheetUpload = {
  id: string
  changed: number
  new: number
  closed: number
  createdAt: string
  undoneAt: string | null
}

/** Hundreds of mosques can take a while on a slow connection. */
const SHEET_TIMEOUT_MS = 120000

async function mosqueSheet(path: string, fallback: string, body?: object): Promise<Response> {
  const res = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/admin/mosque-sheet${path}`,
    body ? { method: 'POST', headers: await authHeaders(), body: JSON.stringify(body) } : { headers: await authHeaders(false) },
    SHEET_TIMEOUT_MS,
  )
  if (!res.ok) await parseError(res, fallback)
  return res
}

export async function downloadMosqueSheet(): Promise<Blob> {
  return (await mosqueSheet('', 'Could not download the list')).blob()
}

export async function downloadSheetProblems(file: string): Promise<Blob> {
  return (await mosqueSheet('/problems', 'Could not download the rows', { file })).blob()
}

/** `file` is the Excel file as base64. Nothing is saved. */
export async function checkMosqueSheet(file: string): Promise<SheetCheck> {
  return (await (await mosqueSheet('/check', 'Could not check the file', { file })).json()) as SheetCheck
}

export async function saveMosqueSheet(file: string, rows: { row: number; token: string }[]): Promise<SheetSaved> {
  return (await (await mosqueSheet('/save', 'Could not save the mosques', { file, rows })).json()) as SheetSaved
}

export async function fetchSheetUploads(): Promise<SheetUpload[]> {
  return ((await (await mosqueSheet('/uploads', 'Could not load past uploads')).json()) as { uploads: SheetUpload[] }).uploads
}

export async function undoSheetUpload(id: string): Promise<{ restored: number; kept: number }> {
  return (await (await mosqueSheet(`/uploads/${id}/undo`, 'Could not undo the upload', {})).json()) as { restored: number; kept: number }
}

// --- Janaza (funeral prayer) announcements ---

export type MosqueJanaza = {
  id: string
  mosqueId: string
  mosqueName: string
  deceasedName: string
  /** The family or community; missing from an older server. */
  community?: string
  afterPrayer: PrayerName | null
  beforePrayer?: PrayerName | null
  /** Where the janaza namaz is held; empty means at the mosque. */
  prayerPlace?: string
  /** ISO time of the prayer. */
  prayerAt: string
  burial: string
  note: string
  createdAt: string
  /** When followers were last reminded. */
  remindedAt?: string | null
  /** How many reminders were sent. */
  reminderCount?: number
}

export async function fetchActiveJanaza(): Promise<MosqueJanaza[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/janaza`)
  if (!res.ok) await parseError(res, 'Failed to load janaza')
  return ((await res.json()) as { janaza?: MosqueJanaza[] }).janaza ?? []
}

export async function postJanaza(
  mosqueId: string,
  body: {
    deceasedName: string
    community: string
    afterPrayer: PrayerName | null
    beforePrayer: PrayerName | null
    prayerAt: string
    /** "4:45 PM", used in the notification. */
    clock: string
    tomorrow: boolean
    prayerPlace: string
    burial: string
    note: string
  },
): Promise<{ janaza: MosqueJanaza; notified: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/janaza`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to post janaza')
  return (await res.json()) as { janaza: MosqueJanaza; notified: number }
}

/** Notifies the followers again. The server allows one every 10 minutes per janaza. */
export async function remindJanaza(mosqueId: string, janazaId: string, body: { clock: string; tomorrow: boolean }): Promise<{ notified: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/janaza/${janazaId}/remind`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to send the reminder')
  return (await res.json()) as { notified: number }
}

export async function deleteJanaza(mosqueId: string, janazaId: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/janaza/${janazaId}`, {
    method: 'DELETE',
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to remove janaza')
}

// --- Needs board ---

export type NeedKind = 'volunteers' | 'fundraising' | 'items' | 'other'

export type MosqueNeed = {
  id: string
  mosqueId: string
  kind: NeedKind
  title: string
  details: string
  /** Empty or an https link. */
  link: string
  status: 'open' | 'closed'
  /** When people start seeing it. Null, or missing from older servers, when they did at once. */
  startsAt?: string | null
  /** When people stop seeing it. Null, or missing from older servers, when it has no end. */
  endsAt?: string | null
  /** Whole rupees. Missing from servers that do not have donations yet. */
  targetAmount?: number | null
  /** What the mosque confirmed for this need. */
  receivedAmount?: number
  /** True when the mosque's donation details are approved. */
  canDonate?: boolean
  createdAt: string
  updatedAt: string
}

export type MosqueNeedInput = Pick<MosqueNeed, 'kind' | 'title' | 'details'> & { link?: string; targetAmount?: number | null; startsAt?: string | null; endsAt?: string | null }

/** Open needs of every mosque, newest first, and when the next waiting one starts. */
export async function fetchOpenNeeds(): Promise<{ needs: MosqueNeed[]; nextStartsAt: string | null }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/needs`)
  if (!res.ok) await parseError(res, 'Failed to load needs')
  const data = (await res.json()) as { needs?: MosqueNeed[]; nextStartsAt?: string | null }
  return { needs: data.needs ?? [], nextStartsAt: data.nextStartsAt ?? null }
}

export async function fetchMosqueNeeds(mosqueId: string): Promise<MosqueNeed[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/mosques/${mosqueId}/needs`)
  if (!res.ok) await parseError(res, 'Failed to load needs')
  return ((await res.json()) as { needs?: MosqueNeed[] }).needs ?? []
}

export async function fetchManagerNeeds(mosqueId: string): Promise<MosqueNeed[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/needs`, {
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to load needs')
  return ((await res.json()) as { needs?: MosqueNeed[] }).needs ?? []
}

/** `notify` tells the mosque's followers; `notified` is how many were told. */
export async function createNeed(mosqueId: string, body: MosqueNeedInput & { notify: boolean }): Promise<{ need: MosqueNeed; notified?: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/needs`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to add need')
  return (await res.json()) as { need: MosqueNeed; notified?: number }
}

export async function updateNeed(
  mosqueId: string,
  needId: string,
  body: Partial<MosqueNeedInput> & { status?: 'open' | 'closed' },
): Promise<{ need: MosqueNeed; notified?: number }> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/needs/${needId}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to update need')
  return (await res.json()) as { need: MosqueNeed; notified?: number }
}

export async function deleteNeed(mosqueId: string, needId: string): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/mosques/${mosqueId}/needs/${needId}`, {
    method: 'DELETE',
    headers: await authHeaders(false),
  })
  if (!res.ok) await parseError(res, 'Failed to remove need')
}

export async function resolveCorrection(id: string, status: 'fixed' | 'dismissed'): Promise<MosqueCorrection> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/manager/corrections/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify({ status }),
  })
  if (!res.ok) await parseError(res, 'Failed to update the correction')
  return ((await res.json()) as { correction: MosqueCorrection }).correction
}

export type HalalCategory =
  | 'restaurant'
  | 'meat'
  | 'bakery'
  | 'grocery'
  | 'perfume'
  | 'cosmetics'
  | 'modest'
  | 'books'
  | 'travel'
  | 'janazah'

export type HalalListing = {
  id: string
  category: HalalCategory
  name: string
  tagline: string
  description: string
  area: string
  address: string
  city: string
  lat: number | null
  lng: number | null
  phone: string
  whatsapp: string
  /** Empty or an https link. */
  website: string
  photoUrl: string
  tags: string[]
  /** 0 when unknown, otherwise 1 (budget) to 3 (premium). */
  priceLevel: number
  delivers: boolean
  certBody: string
  certNumber: string
  /** 'YYYY-MM-DD' or empty. */
  certValidUntil: string
  verified: boolean
  /** A paid placement that is currently running. */
  featured: boolean
}

export async function fetchHalalListings(): Promise<HalalListing[]> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/halal/listings`)
  if (!res.ok) await parseError(res, 'Failed to load halal places')
  return ((await res.json()) as { listings?: HalalListing[] }).listings ?? []
}

export type HalalEventKind = 'view' | 'call' | 'whatsapp' | 'website' | 'directions' | 'save'

/** Fire-and-forget: counts an opened listing or a tap on call, WhatsApp, website, directions or save. */
export function trackHalalListing(id: string, kind: HalalEventKind) {
  void (async () => {
    try {
      await fetchWithTimeout(`${getApiBaseUrl()}/api/halal/listings/${id}/track`, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ kind }),
      })
    } catch {
      // Counting must never get in the way of the tap itself.
    }
  })()
}

export type HalalEnquiryInput = { name: string; mobile: string; groupSize: number; travelWhen: string; message: string }

/** Asks a business for a quote; the owner passes it on and tracks the outcome. */
export async function sendHalalEnquiry(listingId: string, body: HalalEnquiryInput): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/halal/listings/${listingId}/enquiries`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Could not send your enquiry')
}

export type HalalLeadRow = {
  id: string
  name: string
  category: string
  city: string
  featured: boolean
  verified: boolean
  phone: string
  whatsapp: string
  views: number
  calls: number
  whatsapps: number
  websites: number
  directions: number
  saves: number
  otherTaps: number
  reached: number
  enquiries: number
  booked: number
}

export type HalalLeadReport = {
  days: number
  from: string
  totals: { views: number; reached: number; enquiries: number; booked: number }
  listings: HalalLeadRow[]
}

export type EnquiryStatus = 'new' | 'sent' | 'quoted' | 'booked' | 'lost'

export type HalalEnquiry = {
  id: string
  listingId: string
  listingName: string
  listingPhone: string
  listingWhatsapp: string
  name: string
  mobile: string
  message: string
  groupSize: number
  travelWhen: string
  status: EnquiryStatus
  note: string
  createdAt: string | null
}

export async function fetchHalalLeadReport(days: number): Promise<HalalLeadReport> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/halal/leads?days=${days}`, { headers: await authHeaders(false) })
  if (!res.ok) await parseError(res, 'Failed to load the lead report')
  return (await res.json()) as HalalLeadReport
}

export async function fetchHalalEnquiries(params: { status?: string; listingId?: string } = {}): Promise<HalalEnquiry[]> {
  const q = new URLSearchParams()
  if (params.status) q.set('status', params.status)
  if (params.listingId) q.set('listingId', params.listingId)
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/halal/enquiries?${q.toString()}`, { headers: await authHeaders(false) })
  if (!res.ok) await parseError(res, 'Failed to load enquiries')
  return ((await res.json()) as { enquiries?: HalalEnquiry[] }).enquiries ?? []
}

export async function updateHalalEnquiry(id: string, body: { status?: EnquiryStatus; note?: string }): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/halal/enquiries/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to update the enquiry')
}

export type HalalListingRequestInput = {
  businessName: string
  category: HalalCategory
  city: string
  area: string
  contactName: string
  phone: string
  note: string
  wantsFeatured: boolean
}

export async function submitHalalListingRequest(body: HalalListingRequestInput): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/halal/requests`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to send your request')
}


// --- App users (owner dashboard) ---

export type UserPlan = 'free' | 'premium'

export type AppUserSummary = {
  total: number
  accounts: { active: number; deactivated: number; deleted: number; deleted30d: number }
  roles: { appUsers: number; managers: number; admins: number }
  activity: { onlineNow: number; today: number; week: number; month: number; inactive: number; neverOpened: number }
  signups: { today: number; week: number; month: number; perDay: Array<{ date: string; signups: number }> }
  engagement: { followingMosques: number; pushEnabled: number }
  platforms: Array<{ platform: string; users: number }>
  plans: { free: number; premium: number }
}

export type AppUserRow = {
  id: string
  name: string
  mobile: string
  email: string
  role: 'admin' | 'mosque_manager' | 'app_user'
  status: 'active' | 'deactivated'
  activity: 'online' | 'recent' | 'inactive' | 'never'
  plan: UserPlan
  planExpiresAt: string | null
  platform: string
  appVersion: string
  loginCount: number
  lastSeenAt: string | null
  lastLoginAt: string | null
  createdAt: string | null
}

export type AppUserDetail = AppUserRow & {
  adminNote: string
  managedMosques: Array<{ id: string; name: string; city: string }>
  followedMosques: Array<{ id: string; name: string; city: string; since: string | null }>
  devices: Array<{ platform: string; lastSeenAt: string | null }>
  mosqueRequests: number
}

export type AppUserQuery = {
  search?: string
  role?: string
  status?: string
  plan?: string
  activity?: string
  sort?: 'newest' | 'seen' | 'name'
  limit?: number
  offset?: number
}

export async function fetchAppUserSummary(): Promise<AppUserSummary> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/app-users/summary`, { headers: await authHeaders(false) })
  if (!res.ok) await parseError(res, 'Failed to load user numbers')
  return (await res.json()) as AppUserSummary
}

export async function fetchAppUsers(query: AppUserQuery): Promise<{ total: number; users: AppUserRow[] }> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/app-users?${params.toString()}`, { headers: await authHeaders(false) })
  if (!res.ok) await parseError(res, 'Failed to load users')
  return (await res.json()) as { total: number; users: AppUserRow[] }
}

export async function fetchAppUser(id: string): Promise<AppUserDetail> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/app-users/${id}`, { headers: await authHeaders(false) })
  if (!res.ok) await parseError(res, 'Failed to load the user')
  return (await res.json()) as AppUserDetail
}

export async function updateAppUser(
  id: string,
  body: { isActive?: boolean; plan?: UserPlan; planExpiresAt?: string | null; adminNote?: string },
): Promise<void> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/app-users/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) await parseError(res, 'Failed to update the user')
}

/** Tells the server the signed-in user just opened the app (for the owner's activity numbers). */
export async function pingActivity(platform: string, appVersion: string): Promise<void> {
  await fetchWithTimeout(`${getApiBaseUrl()}/api/me/ping`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ platform, appVersion }),
  })
}

export type AzanUsageMosque = {
  mosqueId: string
  name: string
  city: string
  area: string
  sessions: number
  broadcastMinutes: number
  listenMinutes: number
  totalMinutes: number
  uniqueListeners: number
  lastAt: string | null
}

export type AzanUsagePerson = {
  userId: string | null
  name: string
  mobile: string
  role: string
  sessions: number
  listens: number
  broadcastMinutes: number
  listenMinutes: number
  totalMinutes: number
  mosques: string[]
  lastAt: string | null
}

export type AzanUsageReport = {
  days: number
  totals: {
    broadcastMinutes: number
    listenMinutes: number
    totalMinutes: number
    sessions: number
    listens: number
    uniqueListeners: number
  }
  agora: { monthMinutes: number; freeMinutes: number; estimatedMonthCostUsd: number; usdPer1000: number }
  daily: { day: string; broadcast: number; listen: number }[]
  mosques: AzanUsageMosque[]
  people: AzanUsagePerson[]
}

export async function fetchAzanUsage(days: number): Promise<AzanUsageReport> {
  const res = await fetchWithTimeout(`${getApiBaseUrl()}/api/admin/azan-usage?days=${days}`, {
    headers: await authHeaders(),
  })
  if (!res.ok) await parseError(res, 'Could not load azan usage')
  return (await res.json()) as AzanUsageReport
}
