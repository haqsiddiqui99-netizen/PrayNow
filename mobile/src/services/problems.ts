import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Updates from 'expo-updates'
import { Platform } from 'react-native'
import { getApiBaseUrl } from '@/src/config/api'
import { apiRequest } from '@/src/services/api'

const PHONE_KEY = 'praynow.problems.phone'
const WAITING_KEY = 'praynow.problems.waiting'
const MAX_WAITING = 5
const SEND_MS = 8000
/** A page that keeps breaking is told once in this time; the server counts phones, not times. */
const QUIET_MS = 60_000

type Report = {
  phone: string
  page: string
  message: string
  stack: string
  model: string
  os: string
  version: string
  builtAt?: string
  note?: string
}

let currentPage = 'app'
/** `segments` as the router gives them: "mosque", "[id]" and not which mosque it was. */
export const pageOf = (segments: readonly string[]) => segments.filter((part) => !part.startsWith('(')).join('/')
export const setCurrentPage = (page: string) => {
  currentPage = page
}

/** A random number for this phone, so one phone with a problem ten times counts once. Not tied to an account. */
async function phoneId(): Promise<string> {
  const stored = await AsyncStorage.getItem(PHONE_KEY)
  if (stored) return stored
  const made = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8).padEnd(6, '0')).join('')
  await AsyncStorage.setItem(PHONE_KEY, made)
  return made
}

async function makeReport(error: unknown, page: string, note?: string): Promise<Report> {
  const web = Platform.OS === 'web'
  const update = Updates.updateId ? ` ${Updates.updateId.slice(0, 7)}` : ''
  return {
    phone: await phoneId(),
    page,
    message: (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 900),
    stack: (error instanceof Error ? (error.stack ?? '') : '').slice(0, 5000),
    model: web ? 'Browser' : [Device.manufacturer, Device.modelName].filter(Boolean).join(' '),
    os: web ? 'Web' : `${Device.osName ?? Platform.OS} ${Device.osVersion ?? ''}`.trim(),
    version: `${Constants.expoConfig?.version ?? '1.0.0'}${update}`,
    builtAt: Updates.createdAt?.toISOString(),
    note,
  }
}

/** Goes without the sign-in, so a report does not say whose phone it was. */
async function post(report: Report): Promise<'sent' | 'refused' | 'offline'> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), SEND_MS)
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/app-problems`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
      signal: stop.signal,
    })
    if (res.ok) return 'sent'
    return res.status >= 500 || res.status === 429 ? 'offline' : 'refused'
  } catch {
    return 'offline'
  } finally {
    clearTimeout(timer)
  }
}

async function readWaiting(): Promise<Report[]> {
  try {
    const list: unknown = JSON.parse((await AsyncStorage.getItem(WAITING_KEY)) ?? '[]')
    return Array.isArray(list) ? (list as Report[]) : []
  } catch {
    return []
  }
}
const keep = async (report: Report) => AsyncStorage.setItem(WAITING_KEY, JSON.stringify([...(await readWaiting()), report].slice(-MAX_WAITING)))

let last = { key: '', at: 0, sent: false }

/** Tells the owner a page broke. Never throws. True when the server has it. */
export async function reportProblem(error: unknown, page = currentPage, note?: string): Promise<boolean> {
  try {
    const report = await makeReport(error, page, note)
    const key = `${page}|${report.message}`
    if (!note && last.key === key && Date.now() - last.at < QUIET_MS) return last.sent
    last = { key, at: Date.now(), sent: false }
    const result = await post(report)
    if (result === 'offline') await keep(report)
    last.sent = result === 'sent'
    return last.sent
  } catch {
    return false
  }
}

/** Reports that could not be sent earlier, for example without internet. */
async function sendWaiting() {
  const waiting = await readWaiting()
  if (!waiting.length) return
  await AsyncStorage.removeItem(WAITING_KEY)
  for (const report of waiting) if ((await post(report)) === 'offline') await keep(report)
}

type Handler = (error: unknown, isFatal?: boolean) => void
type ErrorUtilsLike = { getGlobalHandler: () => Handler; setGlobalHandler: (handler: Handler) => void }
let watching = false

/** Also catches errors outside a page's drawing, such as in a tap, which close the app on a phone. */
export function watchProblems() {
  if (watching) return
  watching = true
  void sendWaiting().catch(() => {})
  const utils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils
  if (Platform.OS === 'web' || __DEV__ || !utils) return
  const before = utils.getGlobalHandler()
  utils.setGlobalHandler((error, isFatal) => {
    if (!isFatal) return before(error, isFatal)
    // The app closes right after `before`, so the report is written down first and sent at the next start.
    const saved = makeReport(error, currentPage).then(keep).catch(() => {})
    const wait = new Promise<void>((resolve) => setTimeout(resolve, 1000))
    void Promise.race([saved, wait]).then(() => before(error, isFatal))
  })
}

/** One problem, for the app owner. */
export type AppProblem = {
  id: string
  page: string
  message: string
  stack: string
  phones: number
  models: string[]
  systems: string[]
  versions: string[]
  notes: string[]
  cameBack: boolean
  firstSeen: string
  lastSeen: string
  fixedAt: string | null
}

export const fetchProblems = async (fixed: boolean) =>
  (await apiRequest<{ problems: AppProblem[] }>('GET', `/admin/app-problems?fixed=${fixed}`)).problems
export const setProblemFixed = (id: string, fixed: boolean) => apiRequest<{ ok: boolean }>('PUT', `/admin/app-problems/${id}`, { fixed })
