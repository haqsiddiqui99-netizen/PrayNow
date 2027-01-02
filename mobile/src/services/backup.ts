import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSyncExternalStore } from 'react'
import { apiRequest, putRecords, type SavedRecords } from '@/src/services/api'
import { loadFasts, saveFasts } from '@/src/services/fastTracker'
import { loadLastCall, saveLastCall } from '@/src/services/lastCall'
import { loadQaza, loadTracker, saveQaza, saveTracker } from '@/src/services/prayerTracker'
import { loadQuran, saveQuran } from '@/src/services/quranTracker'
import { loadTasbih, saveTasbih } from '@/src/services/tasbih'
import { NO_PAUSE } from '@/src/utils/lastCall'
import { joinRecords, textOf, type Records } from '@/src/utils/records'

/** "Keep my records safe": the worship records of this phone, saved to the account of whoever turned it on. */

type State = {
  on: boolean
  /** The account the records on this phone were last saved to. */
  owner: string
  /** The saved version this phone knows, and its records. */
  version: string
  base: Partial<Records> | null
  savedAt: string | null
  /** Also the days without namaz. */
  withPause: boolean
  /** Accounts that were asked about their saved records, or had none when they signed in. */
  asked: string[]
  /** The offer to keep the records safe was shown. */
  offered: boolean
  /** When a guest chose to sign in for it. */
  wantedAt: number
}

const KEY = 'praynow.backup.v1'
const START: State = { on: false, owner: '', version: '', base: null, savedAt: null, withPause: false, asked: [], offered: false, wantedAt: 0 }
/** Signing in later than this is no longer about the offer. */
const WANTED_MS = 30 * 60_000

let state = START
let ready = false
let restored: Promise<void> | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((fn) => fn())

const restore = () =>
  (restored ??= AsyncStorage.getItem(KEY)
    .then((raw) => {
      state = { ...START, ...(raw ? (JSON.parse(raw) as Partial<State>) : {}) }
    })
    .catch(() => {})
    .then(() => {
      ready = true
      tell()
    }))

async function set(change: Partial<State>) {
  state = { ...state, ...change }
  tell()
  await AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {})
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  void restore()
  return () => void listeners.delete(fn)
}
const snapshot = () => (ready ? state : null)

/** Null until it was read. */
export const useBackup = () => useSyncExternalStore(subscribe, snapshot, snapshot)

export async function loadBackup() {
  await restore()
  return state
}

/** One at a time, so that two never save over each other. */
let queue: Promise<unknown> = Promise.resolve()
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(restore).then(job)
  queue = run.catch(() => {})
  return run
}

async function collect(withPause: boolean): Promise<Records> {
  const [tracker, qaza, fasts, quran, { current, counts, total }, { pause }] = await Promise.all([
    loadTracker(),
    loadQaza(),
    loadFasts(),
    loadQuran(),
    loadTasbih(),
    loadLastCall(),
  ])
  return { tracker, qaza, fasts, quran, tasbih: { current, counts, total }, ...(withPause ? { pause } : {}) }
}

/** Puts records on this phone. Only what differs is written, so that nothing else has to load again. */
async function apply(next: Records, now: Records) {
  const changed = (part: keyof Records) => textOf(next[part]) !== textOf(now[part])
  if (changed('tracker')) await saveTracker(next.tracker)
  if (changed('qaza')) await saveQaza(next.qaza)
  if (changed('fasts')) await saveFasts(next.fasts)
  if (changed('quran')) await saveQuran(next.quran)
  if (changed('tasbih')) saveTasbih({ ...(await loadTasbih()), ...next.tasbih })
  if (next.pause && changed('pause')) await saveLastCall({ pause: next.pause })
}

const read = () => apiRequest<SavedRecords<Partial<Records>>>('GET', '/me/records')

/** Joins what is saved with this phone's records. False when the backup was deleted, which turns it off here too. */
async function takeIn(saved: SavedRecords<Partial<Records>>): Promise<boolean> {
  if (!saved.version || !saved.records) {
    await set({ on: false, owner: '', version: '', base: null, savedAt: null })
    return false
  }
  // The choice about the days without namaz goes along to every phone.
  const withPause = saved.records.pause ? true : state.base?.pause ? false : state.withPause
  const now = await collect(withPause)
  await apply(joinRecords(now, saved.records, state.base), now)
  await set({ version: saved.version, base: saved.records, savedAt: saved.savedAt, withPause })
  return true
}

/** Saves this phone's records when they differ from the saved ones. */
async function push() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const mine = await collect(state.withPause)
    if (state.version && textOf(mine) === textOf(state.base)) return
    const result = await putRecords<Partial<Records>>(state.version, mine)
    if ('saved' in result) {
      await set({ version: result.saved.version, savedAt: result.saved.savedAt, base: mine })
      return
    }
    if (!(await takeIn(result.other))) return
  }
}

/** Keeps the two the same. `look` also asks the server for changes from another phone. */
export const syncBackup = (userId: string, look: boolean) =>
  inTurn(async () => {
    if (!state.on || state.owner !== userId) return
    if (look) {
      const saved = await read()
      if (saved.version !== state.version && !(await takeIn(saved))) return
    }
    await push()
  })

/** What the restore question shows. */
export type Found = { savedAt: string | null; records: Partial<Records> }

/** Once per account on this phone: the saved records it could bring back, if there are any. */
export const findBackup = (userId: string): Promise<Found | null> =>
  inTurn(async () => {
    if ((state.on && state.owner === userId) || state.asked.includes(userId)) return null
    const { savedAt, records } = await read()
    if (records) return { savedAt, records }
    await set({ asked: [...state.asked, userId] })
    return null
  })

export const wasAsked = (userId: string) => inTurn(() => set({ asked: [...state.asked.filter((id) => id !== userId), userId] }))

/** Whose records are on this phone: 'mine' may be joined with the account's, 'saved' are another account's and safe there. */
export const whoseRecords = (userId: string): Promise<'mine' | 'saved' | 'unsaved'> =>
  inTurn(async () => {
    if (!state.owner || state.owner === userId) return 'mine'
    return state.base && textOf(await collect(state.withPause)) === textOf(state.base) ? 'saved' : 'unsaved'
  })

const EMPTY: Records = {
  tracker: {},
  qaza: { added: {}, madeUp: {}, log: {}, plan: null },
  fasts: { days: {}, madeUp: 0 },
  quran: { page: 0, log: {}, khatams: 0, goal: null },
  tasbih: { current: 'subhanallah', counts: {}, total: 0 },
  pause: NO_PAUSE,
}

/** Turns it on, and joins what the account has saved. With `replace`, the records on this phone are another account's and make room. */
export const startBackup = (userId: string, replace = false) =>
  inTurn(async () => {
    const saved = await read()
    if (replace) await apply(EMPTY, await collect(true))
    const same = state.owner === userId
    await set({
      on: true,
      owner: userId,
      version: '',
      // What was the same then still tells which side changed.
      base: same && !replace ? state.base : null,
      withPause: same && state.withPause,
      savedAt: null,
      wantedAt: 0,
      offered: true,
      asked: [...state.asked.filter((id) => id !== userId), userId],
    })
    if (saved.version) await takeIn(saved)
    else await set({ base: null })
    // Without internet now, it is saved the next time.
    await push().catch(() => {})
  })

export const stopBackup = () => inTurn(() => set({ on: false }))

export const deleteBackup = () =>
  inTurn(async () => {
    await apiRequest('DELETE', '/me/records')
    await set({ on: false, owner: '', version: '', base: null, savedAt: null })
  })

/** The account is gone, and its backup with it. */
export const forgetBackup = () => inTurn(() => set({ on: false, owner: '', version: '', base: null, savedAt: null }))

export const keepPause = (userId: string, withPause: boolean) => inTurn(() => set({ withPause })).then(() => syncBackup(userId, false))

/** The one-time offer, and what a guest answered. */
export const offerShown = () => inTurn(() => set({ offered: true }))
export const wantBackup = () => inTurn(() => set({ wantedAt: Date.now() }))
export const isWanted = ({ wantedAt }: State) => Date.now() - wantedAt < WANTED_MS
